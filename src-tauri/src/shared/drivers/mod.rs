//! A4 — Backup de Drivers: exportação dos drivers de TERCEIROS com o DISM.
//!
//! Executa apenas `dism.exe /Online /Export-Driver`, que COPIA os pacotes do repositório de drivers
//! para uma pasta nova dentro do destino escolhido. Nenhum driver é removido, alterado ou
//! desinstalado. O app NÃO solicita elevação: sem administrador, a exportação não é iniciada e a
//! interface explica como abrir o app com os privilégios necessários.
//!
//! O backup só é considerado concluído se o DISM terminar com código 0 E a pasta contiver os
//! pacotes exportados (pastas com arquivos .inf) na quantidade informada pelo próprio DISM.

pub(crate) mod parse;
pub(crate) mod win;

use crate::logging::{emit_log, LogLevel};
use parse::{backup_folder_name, check_destination_text, dism_exit_message, parse_progress, required_bytes};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

const OPERATION: &str = "backup-drivers";
/// Igual a `OP_PROGRESS_EVENT` em `src/operations/backendContract.ts`.
const OP_PROGRESS_EVENT: &str = "toolkit:op-progress";
const DISM_LOG_NAME: &str = "dism-export.log";

/// Estado do backend: impede duas exportações simultâneas e guarda a pasta do último backup
/// concluído (a única que "Abrir pasta" pode abrir: a interface não envia caminhos para abrir).
#[derive(Default)]
pub struct DriverBackupState {
    running: AtomicBool,
    last_backup: Mutex<Option<PathBuf>>,
}

/// Erro no formato de `OperationError` da interface (`src/operations/types.ts`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpError {
    pub code: &'static str,
    pub message: String,
    pub recoverable: bool,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

const ELEVATION_HELP: &str = "A exportação de drivers pelo DISM exige privilégios de administrador. Feche o JP Windows Toolkit, \
clique com o botão direito no atalho do app e escolha \"Executar como administrador\". Depois, volte a esta tela.";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DestinationCheck {
    /// "ok" | "invalid"
    pub status: &'static str,
    pub detail: Option<String>,
    pub free_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub on_system_drive: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriverEstimate {
    /// Pacotes de terceiros (oem*.inf) instalados.
    pub packages: u32,
    /// Tamanho somado das pastas desses pacotes no DriverStore.
    pub bytes: u64,
    /// Espaço exigido no destino para iniciar (estimativa com folga).
    pub required_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCheck {
    pub elevated: Option<bool>,
    /// `None` quando nenhum destino foi informado.
    pub destination: Option<DestinationCheck>,
    pub estimate: Option<DriverEstimate>,
    /// `None` quando não é possível comparar (sem destino válido ou sem estimativa).
    pub enough_space: Option<bool>,
    pub running: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    /// Pasta criada para este backup (onde os drivers foram salvos).
    pub folder: String,
    pub packages: u32,
    pub inf_files: u32,
    pub bytes: u64,
    /// Total de pacotes informado pelo DISM ("N de M"), quando informado.
    pub dism_total: Option<u32>,
    pub log_path: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent<'a> {
    run_id: &'a str,
    percent: Option<f64>,
    stage: String,
}

fn windows_dir() -> Option<String> {
    crate::system_drive::read_system_drive().ok().map(|i| i.windows_dir)
}

fn elevated() -> Option<bool> {
    crate::system::identity::read_privileges().ok().map(|p| p.is_elevated)
}

/// Tamanho de uma pasta (recursivo, sem seguir links). Só leitura.
pub(crate) fn dir_size(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else { return 0 };
    let mut total = 0u64;
    for e in entries.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        } else if ft.is_dir() {
            total = total.saturating_add(dir_size(&e.path()));
        } else if let Ok(m) = e.metadata() {
            total = total.saturating_add(m.len());
        }
    }
    total
}

fn count_infs(dir: &Path) -> u32 {
    let Ok(entries) = std::fs::read_dir(dir) else { return 0 };
    let mut n = 0;
    for e in entries.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() && !ft.is_symlink() {
            n += count_infs(&e.path());
        } else if ft.is_file() && e.file_name().to_string_lossy().to_lowercase().ends_with(".inf") {
            n += 1;
        }
    }
    n
}

/// Conferência do que foi exportado: (pacotes, arquivos .inf, bytes). Cada pacote exportado pelo
/// DISM fica em uma subpasta própria; só contam as subpastas que têm ao menos um .inf.
fn count_exported(folder: &Path) -> (u32, u32, u64) {
    let (mut packages, mut infs) = (0u32, 0u32);
    if let Ok(entries) = std::fs::read_dir(folder) {
        for e in entries.flatten() {
            if e.file_type().map(|t| t.is_dir() && !t.is_symlink()).unwrap_or(false) {
                let n = count_infs(&e.path());
                if n > 0 {
                    packages += 1;
                    infs += n;
                }
            }
        }
    }
    (packages, infs, dir_size(folder))
}

/// Valida o destino no disco: texto, existência, tipo e espaço livre. Só leitura.
pub(crate) fn check_destination(path: &str, windows_dir: Option<&str>) -> DestinationCheck {
    let invalid = |detail: String| DestinationCheck { status: "invalid", detail: Some(detail), free_bytes: None, total_bytes: None, on_system_drive: false };
    if let Err(e) = check_destination_text(path, windows_dir) {
        return invalid(e);
    }
    let p = path.trim();
    match std::fs::metadata(p) {
        Ok(m) if m.is_dir() => {}
        Ok(_) => return invalid("O caminho informado é um arquivo, não uma pasta.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return invalid("A pasta não existe. Escolha uma pasta existente (o app cria apenas a subpasta do backup).".into())
        }
        Err(e) => return invalid(format!("Não foi possível acessar a pasta: {e}")),
    }
    let space = win::free_space(p);
    let sys = windows_dir.and_then(crate::system_drive::drive_from_windows_dir);
    let on_system_drive = sys.is_some() && crate::system_drive::drive_from_windows_dir(p) == sys;
    DestinationCheck { status: "ok", detail: None, free_bytes: space.map(|s| s.0), total_bytes: space.map(|s| s.1), on_system_drive }
}

fn estimate(windows_dir: Option<&str>) -> Option<DriverEstimate> {
    let (packages, bytes) = win::estimate_third_party(windows_dir?)?;
    Some(DriverEstimate { packages, bytes, required_bytes: required_bytes(bytes) })
}

fn enough_space(dest: Option<&DestinationCheck>, est: Option<&DriverEstimate>) -> Option<bool> {
    let free = dest.filter(|d| d.status == "ok")?.free_bytes?;
    Some(free >= est?.required_bytes)
}

/// Verificação prévia (somente leitura): privilégios, destino, estimativa e espaço livre.
#[tauri::command]
pub async fn check_driver_backup(state: tauri::State<'_, DriverBackupState>, destination: Option<String>) -> Result<BackupCheck, String> {
    let running = state.running.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let win_dir = windows_dir();
        let dest = destination.filter(|d| !d.trim().is_empty()).map(|d| check_destination(&d, win_dir.as_deref()));
        let est = estimate(win_dir.as_deref());
        BackupCheck { elevated: elevated(), enough_space: enough_space(dest.as_ref(), est.as_ref()), destination: dest, estimate: est, running }
    })
    .await
    .map_err(|e| format!("Falha na verificação: {e}"))
}

/// Confere uma pasta de destino (texto, existência, tipo e espaço livre). Só leitura; usado por D6 e D8.
#[tauri::command]
pub async fn check_destination_folder(destination: String) -> Result<DestinationCheck, String> {
    tauri::async_runtime::spawn_blocking(move || check_destination(&destination, windows_dir().as_deref()))
        .await
        .map_err(|e| format!("Falha na verificação: {e}"))
}

/// Abre o seletor de pastas nativo. `Ok(None)` = cancelado.
#[tauri::command]
pub async fn pick_backup_folder(window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    #[cfg(windows)]
    let owner = window.hwnd().ok().map(|h| h.0 as isize);
    #[cfg(not(windows))]
    let owner = {
        let _ = &window;
        None
    };
    tauri::async_runtime::spawn_blocking(move || win::pick_folder(owner))
        .await
        .map_err(|e| format!("Falha ao abrir o seletor de pastas: {e}"))?
}

/// Abre no Explorador a pasta do último backup concluído nesta sessão.
#[tauri::command]
pub fn open_driver_backup_folder(app: AppHandle, state: tauri::State<'_, DriverBackupState>) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    let folder = state
        .last_backup
        .lock()
        .map_err(|_| "Estado interno indisponível.".to_string())?
        .clone()
        .ok_or("Nenhum backup de drivers foi concluído nesta sessão.")?;
    if !folder.is_dir() {
        return Err(format!("A pasta do backup não foi encontrada: {}", folder.display()));
    }
    let shown = folder.to_string_lossy().into_owned();
    app.opener()
        .open_path(shown.clone(), None::<&str>)
        .map_err(|e| format!("Não foi possível abrir a pasta: {e}"))?;
    Ok(shown)
}

/// Libera a trava de execução ao terminar (inclusive em caso de erro).
struct RunGuard<'a>(&'a AtomicBool);
impl Drop for RunGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Exporta os drivers de terceiros. Executa em uma thread de bloqueio: a interface não trava.
#[tauri::command]
pub async fn export_drivers(app: AppHandle, destination: String, run_id: String) -> Result<ExportResult, OpError> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri::Manager;
        let state = app.state::<DriverBackupState>();
        if state.running.swap(true, Ordering::SeqCst) {
            return Err(op_error("BUSY", "Já existe um backup de drivers em andamento. Acompanhe o resultado pelo console.", false));
        }
        let _guard = RunGuard(&state.running);
        let reporter = UiReporter { app: &app, run_id: &run_id };
        let result = run_export(&reporter, &destination);
        match &result {
            Ok(r) => {
                if let Ok(mut last) = state.last_backup.lock() {
                    *last = Some(PathBuf::from(&r.folder));
                }
            }
            Err(e) => log(&reporter, LogLevel::Error, format!("Backup de drivers não concluído ({}): {}", e.code, e.message)),
        }
        result
    })
    .await
    .map_err(|e| op_error("UNEXPECTED", format!("Falha ao executar a exportação: {e}"), false))?
}

/// Destino dos logs e do progresso: a interface (no app) ou o terminal (nos testes reais).
trait Reporter {
    fn log(&self, level: LogLevel, message: String);
    fn progress(&self, percent: Option<f64>, stage: String);
}

struct UiReporter<'a> {
    app: &'a AppHandle,
    run_id: &'a str,
}

impl Reporter for UiReporter<'_> {
    fn log(&self, level: LogLevel, message: String) {
        let _ = emit_log(self.app, level, format!("[A2] {message}"), Some(OPERATION));
    }
    fn progress(&self, percent: Option<f64>, stage: String) {
        let _ = self.app.emit(OP_PROGRESS_EVENT, ProgressEvent { run_id: self.run_id, percent, stage });
    }
}

fn log(r: &dyn Reporter, level: LogLevel, message: impl Into<String>) {
    r.log(level, message.into());
}

fn progress(r: &dyn Reporter, percent: Option<f64>, stage: impl Into<String>) {
    r.progress(percent, stage.into());
}

/// Cria uma subpasta NOVA (nunca reutiliza uma existente). Não cria a pasta escolhida.
pub(crate) fn create_backup_folder(parent: &Path, base: &str) -> Result<PathBuf, OpError> {
    for i in 1..=99 {
        let name = if i == 1 { base.to_string() } else { format!("{base}_{i}") };
        let dir = parent.join(name);
        match std::fs::create_dir(&dir) {
            Ok(()) => return Ok(dir),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
                return Err(op_error("ACCESS_DENIED", format!("Sem permissão para criar a pasta do backup em {}.", parent.display()), true))
            }
            Err(e) => return Err(op_error("DESTINATION_ERROR", format!("Não foi possível criar a pasta do backup: {e}"), true)),
        }
    }
    Err(op_error("DESTINATION_ERROR", "Já existem pastas de backup demais com o mesmo nome neste destino.", true))
}

fn run_export(app: &dyn Reporter, destination: &str) -> Result<ExportResult, OpError> {
    let started = std::time::Instant::now();
    progress(app, None, "Verificando privilégios e destino…");

    // 1. Privilégios: sem administrador, o DISM nem é iniciado (o app não pede elevação).
    if elevated() == Some(false) {
        return Err(op_error("ELEVATION_REQUIRED", ELEVATION_HELP, false));
    }

    // 2. Destino (revalidado aqui: a verificação da interface pode estar desatualizada).
    let win_dir = windows_dir();
    let dest = check_destination(destination, win_dir.as_deref());
    if dest.status != "ok" {
        return Err(op_error("INVALID_DESTINATION", dest.detail.unwrap_or_else(|| "Destino inválido.".into()), true));
    }
    let est = estimate(win_dir.as_deref());
    if let Some(e) = &est {
        log(app, LogLevel::Info, format!("Drivers de terceiros instalados: {} pacote(s), cerca de {:.1} MiB no DriverStore.", e.packages, e.bytes as f64 / 1048576.0));
    }
    if enough_space(Some(&dest), est.as_ref()) == Some(false) {
        let (free, need) = (dest.free_bytes.unwrap_or(0), est.as_ref().map(|e| e.required_bytes).unwrap_or(0));
        return Err(op_error(
            "INSUFFICIENT_SPACE",
            format!("Espaço insuficiente no destino: {:.1} MiB livres, cerca de {:.1} MiB necessários.", free as f64 / 1048576.0, need as f64 / 1048576.0),
            true,
        ));
    }
    let Some(win_dir) = win_dir else {
        return Err(op_error("UNEXPECTED", "Não foi possível localizar a pasta do Windows (necessária para executar o DISM).", false));
    };

    // 3. Pasta nova para este backup.
    let computer = crate::system::identity::read_computer_name().ok();
    let folder = create_backup_folder(Path::new(destination.trim()), &backup_folder_name(computer.as_deref(), win::local_time()))?;
    let folder_s = folder.to_string_lossy().into_owned();
    let log_path = folder.join(DISM_LOG_NAME).to_string_lossy().into_owned();
    log(app, LogLevel::Info, format!("Pasta do backup criada: {folder_s}"));

    // 4. DISM (caminho completo, sem depender do PATH). Somente exportação: nada é removido.
    let dism = Path::new(&win_dir).join("System32").join("Dism.exe");
    let args = format!("/English /Online /Export-Driver /Destination:\"{folder_s}\" /LogPath:\"{log_path}\"");
    log(app, LogLevel::Info, format!("Executando: dism.exe {args}"));
    progress(app, None, "Iniciando o DISM…");
    let (code, total, tail) = run_dism(app, &dism, &args)?;

    // 5. Código de saída: qualquer erro do DISM = backup NÃO concluído (a pasta é mantida com o log).
    if code != 0 {
        let (kind, msg) = dism_exit_message(code);
        let detail = tail.last().map(|l| format!(" Última mensagem do DISM: \"{l}\".")).unwrap_or_default();
        let message = if kind == "ELEVATION_REQUIRED" { ELEVATION_HELP.to_string() } else { format!("{msg}{detail} Log: {log_path}") };
        return Err(op_error(kind, message, kind != "ELEVATION_REQUIRED"));
    }

    // 6. Conferência dos arquivos exportados.
    progress(app, Some(100.0), "Conferindo os arquivos exportados…");
    let (packages, inf_files, bytes) = count_exported(&folder);
    let expected = total.or(est.as_ref().map(|e| e.packages));
    if packages == 0 && expected != Some(0) {
        return Err(op_error("NOTHING_EXPORTED", format!("O DISM terminou sem erro, mas nenhum pacote de driver foi encontrado em {folder_s}. Log: {log_path}"), true));
    }
    if let Some(t) = total {
        if packages < t {
            return Err(op_error(
                "INCOMPLETE",
                format!("Exportação incompleta: o DISM informou {t} pacote(s), mas só {packages} foram encontrados em {folder_s}. Log: {log_path}"),
                true,
            ));
        }
    }

    let duration_ms = started.elapsed().as_millis() as u64;
    if packages == 0 {
        log(app, LogLevel::Warning, "Nenhum driver de terceiros instalado: não há pacotes para exportar.");
    }
    log(
        app,
        LogLevel::Success,
        format!("Backup concluído: {packages} pacote(s), {inf_files} arquivo(s) .inf, {:.1} MiB em {folder_s}.", bytes as f64 / 1048576.0),
    );
    Ok(ExportResult { folder: folder_s, packages, inf_files, bytes, dism_total: total, log_path, duration_ms })
}

/// Executa o DISM sem janela de console, lendo a saída linha a linha para o progresso.
/// Retorna (código de saída, total "N de M", últimas linhas que não são progresso).
fn run_dism(app: &dyn Reporter, exe: &Path, args: &str) -> Result<(i32, Option<u32>, Vec<String>), OpError> {
    use std::io::Read;
    use std::process::{Command, Stdio};

    let mut cmd = Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        // `raw_arg`: o DISM espera /Destination:"caminho" exatamente assim (as aspas fazem parte do argumento).
        cmd.raw_arg(args).creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    cmd.args(args.split_whitespace());

    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| op_error("DISM_NOT_STARTED", format!("Não foi possível iniciar o DISM ({}): {e}", exe.display()), false))?;

    // stderr em outra thread, para o processo nunca travar com o buffer cheio.
    let mut stderr = child.stderr.take();
    let err_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(s) = stderr.as_mut() {
            let _ = s.read_to_end(&mut buf);
        }
        buf
    });

    let mut total = None;
    let mut tail: Vec<String> = Vec::new();
    let mut handle_line = |raw: &[u8]| {
        let line = win::decode_console(raw).trim().to_string();
        if line.is_empty() {
            return;
        }
        if let Some(p) = parse_progress(&line) {
            total = Some(p.total);
            let name = p.inf.clone().unwrap_or_else(|| "pacote".into());
            progress(app, Some(p.current as f64 * 100.0 / p.total as f64), format!("Exportando {} de {}: {name}", p.current, p.total));
            log(app, LogLevel::Info, format!("Exportado {} de {}: {name}", p.current, p.total));
        } else {
            tail.push(line);
            if tail.len() > 20 {
                tail.remove(0);
            }
        }
    };

    if let Some(mut out) = child.stdout.take() {
        let mut pending = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            let n = match out.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => n,
            };
            for &b in &chunk[..n] {
                if b == b'\n' || b == b'\r' {
                    handle_line(&pending);
                    pending.clear();
                } else {
                    pending.push(b);
                }
            }
        }
        handle_line(&pending);
    }

    let status = child.wait().map_err(|e| op_error("UNEXPECTED", format!("Falha ao aguardar o DISM: {e}"), false))?;
    let err_text = win::decode_console(&err_reader.join().unwrap_or_default());
    for l in err_text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        tail.push(l.to_string());
    }
    // Sem código (processo encerrado de forma anormal) conta como erro.
    let code = status.code().unwrap_or(-1);
    if code != 0 {
        for l in tail.iter().filter(|l| !l.starts_with("Deployment Image") && !l.starts_with("Version:")) {
            log(app, LogLevel::Warning, format!("DISM: {l}"));
        }
    }
    Ok((code, total, tail))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("jp-toolkit-a4-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn conferencia_conta_pacotes_com_inf() {
        let d = temp_dir("conta");
        for (pkg, files) in [("a.inf_amd64_1", vec!["a.inf", "a.sys"]), ("b.inf_amd64_2", vec!["b.inf", "b.cat"]), ("vazia", vec!["x.txt"])] {
            std::fs::create_dir(d.join(pkg)).unwrap();
            for f in files {
                std::fs::write(d.join(pkg).join(f), b"12345").unwrap();
            }
        }
        std::fs::write(d.join(DISM_LOG_NAME), b"log").unwrap();
        let (packages, infs, bytes) = count_exported(&d);
        assert_eq!((packages, infs), (2, 2), "a pasta sem .inf e o log não contam como pacote");
        assert_eq!(bytes, 5 * 5 + 3);
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn pasta_do_backup_e_sempre_nova() {
        let d = temp_dir("nova");
        let a = create_backup_folder(&d, "Drivers_PC_2026-01-01_0000").unwrap();
        let b = create_backup_folder(&d, "Drivers_PC_2026-01-01_0000").unwrap();
        assert_ne!(a, b);
        assert!(b.to_string_lossy().ends_with("_2"));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn destino_inexistente_ou_arquivo_e_recusado() {
        let d = temp_dir("destino");
        let file = d.join("arquivo.txt");
        std::fs::write(&file, b"x").unwrap();
        assert_eq!(check_destination(&d.join("nao-existe").to_string_lossy(), None).status, "invalid");
        assert_eq!(check_destination(&file.to_string_lossy(), None).status, "invalid");
        let ok = check_destination(&d.to_string_lossy(), None);
        assert_eq!(ok.status, "ok");
        #[cfg(windows)]
        assert!(ok.free_bytes.is_some());
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn espaco_so_e_comparado_com_dados_reais() {
        let dest = DestinationCheck { status: "ok", detail: None, free_bytes: Some(100 << 20), total_bytes: Some(1 << 30), on_system_drive: false };
        let small = DriverEstimate { packages: 1, bytes: 10 << 20, required_bytes: required_bytes(10 << 20) };
        let big = DriverEstimate { packages: 9, bytes: 1 << 30, required_bytes: required_bytes(1 << 30) };
        assert_eq!(enough_space(Some(&dest), Some(&small)), Some(true));
        assert_eq!(enough_space(Some(&dest), Some(&big)), Some(false));
        assert_eq!(enough_space(Some(&dest), None), None);
        assert_eq!(enough_space(None, Some(&small)), None);
        let unknown = DestinationCheck { free_bytes: None, ..dest };
        assert_eq!(enough_space(Some(&unknown), Some(&small)), None);
    }

    /// Imprime no terminal o que a interface receberia.
    #[derive(Default)]
    struct PrintReporter(Mutex<Vec<String>>);
    impl Reporter for PrintReporter {
        fn log(&self, level: LogLevel, message: String) {
            println!("[{level:?}] {message}");
            self.0.lock().unwrap().push(message);
        }
        fn progress(&self, percent: Option<f64>, stage: String) {
            println!("  progresso {percent:?}: {stage}");
        }
    }

    /// Pacotes de terceiros instalados (para conferir que nada foi alterado).
    fn installed_oem_infs() -> Vec<String> {
        let dir = Path::new(&windows_dir().unwrap()).join("INF");
        let mut v: Vec<String> = std::fs::read_dir(dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_lowercase())
            .filter(|n| n.starts_with("oem") && n.ends_with(".inf"))
            .collect();
        v.sort();
        v
    }

    /// Execução REAL sem administrador: o DISM não é iniciado e nenhuma pasta é criada.
    #[cfg(windows)]
    #[test]
    fn sem_administrador_nao_inicia_o_dism() {
        if elevated() != Some(false) {
            return; // terminal elevado: coberto por `exportacao_real`
        }
        let d = temp_dir("sem-admin");
        let r = PrintReporter::default();
        let err = run_export(&r, &d.to_string_lossy()).unwrap_err();
        assert_eq!(err.code, "ELEVATION_REQUIRED");
        assert!(err.message.contains("Executar como administrador"));
        assert_eq!(std::fs::read_dir(&d).unwrap().count(), 0, "nenhuma subpasta pode ser criada");
        assert!(!r.0.lock().unwrap().iter().any(|m| m.starts_with("Executando")), "o DISM não pode ser iniciado");
        std::fs::remove_dir_all(&d).unwrap();
    }

    /// Exportação REAL (exige terminal elevado). Copia os drivers para uma pasta temporária,
    /// confere o resultado e verifica que os drivers instalados não mudaram:
    /// `cargo test --lib exportacao_real -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn exportacao_real() {
        assert_eq!(elevated(), Some(true), "execute este teste em um terminal \"Executar como administrador\"");
        let before = installed_oem_infs();
        let d = temp_dir("real");
        let r = PrintReporter::default();
        let res = run_export(&r, &d.to_string_lossy()).expect("exportação deveria concluir");
        println!("{res:#?}");
        assert!(Path::new(&res.folder).starts_with(&d));
        assert!(Path::new(&res.log_path).is_file(), "log do DISM gravado na pasta do backup");
        assert_eq!(res.dism_total, Some(res.packages), "pacotes conferidos = total informado pelo DISM");
        assert_eq!(res.packages as usize, before.len(), "um pacote exportado por oem*.inf instalado");
        assert_eq!(installed_oem_infs(), before, "os drivers instalados não podem mudar");
        // Destino inválido continua recusado mesmo elevado.
        assert_eq!(run_export(&r, r"C:\Windows\Temp").unwrap_err().code, "INVALID_DESTINATION");
        std::fs::remove_dir_all(&d).unwrap(); // só a cópia temporária deste teste
    }

    /// Estimativa real (somente leitura): `cargo test --lib imprime_estimativa -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_estimativa() {
        println!("{:?}", estimate(windows_dir().as_deref()));
    }
}
