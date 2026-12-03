//! A5 — Backup do Usuário: CÓPIA das pastas pessoais (Área de Trabalho, Documentos, Downloads,
//! Imagens e Vídeos) para uma pasta nova dentro do destino escolhido.
//!
//! Os arquivos originais nunca são alterados, movidos ou apagados: não existe modo "mover".
//! A interface envia apenas ids de uma lista fixa; os caminhos de origem vêm do Windows (pastas
//! conhecidas). Links simbólicos e junções são ignorados (evita laços e cópias fora das pastas).
//! A única exclusão feita pelo código é a de uma cópia INCOMPLETA de arquivo, criada por ele mesmo
//! na pasta nova do backup, quando a cópia daquele arquivo falha.
//!
//! O backup só é considerado conferido se a quantidade e o tamanho dos arquivos encontrados na
//! pasta de destino forem iguais aos copiados. Arquivos que não puderam ser lidos (em uso, sem
//! permissão) são listados no resultado e no console, nunca omitidos.

pub(crate) mod parse;
mod win;

use crate::drivers::{win as dwin, DestinationCheck, OpError};
use crate::logging::{emit_log, LogLevel};
use parse::{backup_folder_name, folder_def, is_inside, normalize_ids, required_bytes};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const OPERATION: &str = "backup-usuario";
/// Igual a `OP_PROGRESS_EVENT` em `src/operations/backendContract.ts`.
const OP_PROGRESS_EVENT: &str = "toolkit:op-progress";
/// Falhas detalhadas devolvidas à interface (todas vão para o console).
const MAX_LISTED_FAILURES: usize = 30;

/// Impede dois backups simultâneos, guarda o pedido de cancelamento e a pasta do último backup
/// concluído (a única que "Abrir pasta" pode abrir: a interface não envia caminhos para abrir).
#[derive(Default)]
pub struct UserBackupState {
    running: AtomicBool,
    cancel: AtomicBool,
    last_backup: Mutex<Option<PathBuf>>,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderScan {
    pub id: &'static str,
    pub label: &'static str,
    pub path: Option<String>,
    pub exists: bool,
    pub files: u64,
    pub bytes: u64,
    /// Links simbólicos/junções encontrados (não são copiados).
    pub links: u64,
    /// Pastas que não puderam ser lidas durante a contagem.
    pub unreadable: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserBackupCheck {
    /// `None` quando nenhum destino foi informado.
    pub destination: Option<DestinationCheck>,
    pub running: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderResult {
    pub id: String,
    pub label: String,
    pub files: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    /// Pasta criada para este backup.
    pub folder: String,
    pub folders: Vec<FolderResult>,
    pub files: u64,
    pub bytes: u64,
    /// Arquivos que NÃO foram copiados (em uso, sem permissão, alterados durante a cópia).
    pub failed: u64,
    /// Primeiras falhas ("caminho: motivo"); a lista completa está no console.
    pub failures: Vec<String>,
    pub skipped_links: u64,
    /// Pastas escolhidas que não existem neste computador.
    pub missing: Vec<String>,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent<'a> {
    run_id: &'a str,
    percent: Option<f64>,
    stage: String,
}

// ---------------------------------------------------------------------------------------------
// Leitura (contagem) — somente leitura
// ---------------------------------------------------------------------------------------------

#[derive(Default, Debug, Clone, Copy)]
struct Stats {
    files: u64,
    bytes: u64,
    links: u64,
    unreadable: u64,
}

/// Conta arquivos e bytes (recursivo, sem seguir links). `Err(())` se o cancelamento foi pedido.
fn scan_dir(dir: &Path, st: &mut Stats, cancel: &AtomicBool) -> Result<(), ()> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        st.unreadable += 1;
        return Ok(());
    };
    for e in entries.flatten() {
        if cancel.load(Ordering::SeqCst) {
            return Err(());
        }
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() {
            st.links += 1;
        } else if ft.is_dir() {
            scan_dir(&e.path(), st, cancel)?;
        } else if ft.is_file() {
            match e.metadata() {
                Ok(m) => {
                    st.files += 1;
                    st.bytes = st.bytes.saturating_add(m.len());
                }
                Err(_) => st.unreadable += 1,
            }
        }
    }
    Ok(())
}

fn scan_folder(id: &'static str, resolve: &dyn Fn(&str) -> Option<PathBuf>, cancel: &AtomicBool) -> FolderScan {
    let label = folder_def(id).map(|d| d.0).unwrap_or("");
    let path = resolve(id);
    let exists = path.as_deref().map(Path::is_dir).unwrap_or(false);
    let mut st = Stats::default();
    if let (true, Some(p)) = (exists, path.as_deref()) {
        let _ = scan_dir(p, &mut st, cancel);
    }
    FolderScan {
        id,
        label,
        path: path.map(|p| p.to_string_lossy().into_owned()),
        exists,
        files: st.files,
        bytes: st.bytes,
        links: st.links,
        unreadable: st.unreadable,
    }
}

/// Valida o destino: texto, existência, tipo, espaço livre e se não está DENTRO de uma pasta copiada.
fn check_destination(path: &str, windows_dir: Option<&str>, sources: &[String]) -> DestinationCheck {
    let invalid = |detail: String| DestinationCheck { status: "invalid", detail: Some(detail), free_bytes: None, total_bytes: None, on_system_drive: false };
    if let Err(e) = crate::drivers::parse::check_destination_text(path, windows_dir) {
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
    if let Some(src) = sources.iter().find(|s| is_inside(p, s)) {
        return invalid(format!("O destino está dentro de uma pasta que será copiada ({src}). Escolha outro local."));
    }
    let space = dwin::free_space(p);
    let sys = windows_dir.and_then(crate::system_drive::drive_from_windows_dir);
    let on_system_drive = sys.is_some() && crate::system_drive::drive_from_windows_dir(p) == sys;
    DestinationCheck { status: "ok", detail: None, free_bytes: space.map(|s| s.0), total_bytes: space.map(|s| s.1), on_system_drive }
}

fn windows_dir() -> Option<String> {
    crate::system_drive::read_system_drive().ok().map(|i| i.windows_dir)
}

/// Caminhos de origem das pastas escolhidas (ids já validados), para recusar destinos dentro delas.
fn source_paths(ids: &[String], resolve: &dyn Fn(&str) -> Option<PathBuf>) -> Vec<String> {
    ids.iter().filter_map(|id| resolve(id)).map(|p| p.to_string_lossy().into_owned()).collect()
}

/// Tamanho de cada pasta do usuário (somente leitura).
#[tauri::command]
pub async fn scan_user_folders() -> Result<Vec<FolderScan>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let never = AtomicBool::new(false);
        parse::USER_FOLDERS.iter().map(|f| scan_folder(f.0, &win::known_folder, &never)).collect()
    })
    .await
    .map_err(|e| format!("Falha na leitura das pastas: {e}"))
}

/// Verificação do destino (somente leitura).
#[tauri::command]
pub async fn check_user_backup(
    state: tauri::State<'_, UserBackupState>,
    destination: Option<String>,
    folders: Vec<String>,
) -> Result<UserBackupCheck, String> {
    let running = state.running.load(Ordering::SeqCst);
    let ids = normalize_ids(&folders)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sources = source_paths(&ids, &win::known_folder);
        let win_dir = windows_dir();
        let destination = destination.filter(|d| !d.trim().is_empty()).map(|d| check_destination(&d, win_dir.as_deref(), &sources));
        UserBackupCheck { destination, running }
    })
    .await
    .map_err(|e| format!("Falha na verificação: {e}"))
}

/// Abre no Explorador a pasta do último backup concluído nesta sessão.
#[tauri::command]
pub fn open_user_backup_folder(app: AppHandle, state: tauri::State<'_, UserBackupState>) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    let folder = state
        .last_backup
        .lock()
        .map_err(|_| "Estado interno indisponível.".to_string())?
        .clone()
        .ok_or("Nenhum backup do usuário foi concluído nesta sessão.")?;
    if !folder.is_dir() {
        return Err(format!("A pasta do backup não foi encontrada: {}", folder.display()));
    }
    let shown = folder.to_string_lossy().into_owned();
    app.opener()
        .open_path(shown.clone(), None::<&str>)
        .map_err(|e| format!("Não foi possível abrir a pasta: {e}"))?;
    Ok(shown)
}

/// Limite do relatório do equipamento (a lista de programas de um PC real tem poucas dezenas de KB).
const MAX_EQUIPMENT_REPORT_BYTES: usize = 512 * 1024;

/// Cria um arquivo NOVO em `dir` (nunca substitui um existente: acrescenta _2, _3…) e grava o texto em
/// UTF-8 com BOM e quebras de linha do Windows.
fn write_new_text_file(dir: &Path, file_name: &str, content: &str) -> Result<PathBuf, String> {
    use std::io::Write;
    let (stem, ext) = file_name.rsplit_once('.').unwrap_or((file_name, "txt"));
    let mut bytes = vec![0xEF, 0xBB, 0xBF];
    bytes.extend_from_slice(content.replace("\r\n", "\n").replace('\n', "\r\n").as_bytes());
    for n in 1..=99u32 {
        let name = if n == 1 { format!("{stem}.{ext}") } else { format!("{stem}_{n}.{ext}") };
        let path = dir.join(name);
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                f.write_all(&bytes).map_err(|e| format!("Não foi possível gravar o relatório: {e}"))?;
                return Ok(path);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Não foi possível criar o relatório: {e}")),
        }
    }
    Err("Já existem muitos relatórios com este nome na pasta do backup.".into())
}

/// Grava o relatório do equipamento (texto montado pela interface) DENTRO da pasta do último backup do
/// usuário concluído nesta sessão. A interface não envia caminhos: só o texto e um nome sugerido
/// (sanitizado). Nunca substitui um arquivo existente.
#[tauri::command]
pub fn save_equipment_report(state: tauri::State<'_, UserBackupState>, content: String, suggested_name: String) -> Result<String, String> {
    if content.trim().is_empty() {
        return Err("O relatório está vazio.".into());
    }
    if content.len() > MAX_EQUIPMENT_REPORT_BYTES {
        return Err("O relatório é grande demais para ser salvo.".into());
    }
    let folder = state
        .last_backup
        .lock()
        .map_err(|_| "Estado interno indisponível.".to_string())?
        .clone()
        .ok_or("Nenhum backup do usuário foi concluído nesta sessão.")?;
    if !folder.is_dir() {
        return Err(format!("A pasta do backup não foi encontrada: {}", folder.display()));
    }
    let name = crate::system::report::suggested_file_name(&suggested_name);
    let path = write_new_text_file(&folder, &name, &content)?;
    Ok(path.to_string_lossy().into_owned())
}

/// Pede o cancelamento do backup em andamento (atendido no próximo arquivo).
#[tauri::command]
pub fn cancel_user_backup(state: tauri::State<'_, UserBackupState>) {
    if state.running.load(Ordering::SeqCst) {
        state.cancel.store(true, Ordering::SeqCst);
    }
}

/// Libera a trava de execução ao terminar (inclusive em caso de erro).
struct RunGuard<'a>(&'a AtomicBool);
impl Drop for RunGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Copia as pastas escolhidas. Executa em uma thread de bloqueio: a interface não trava.
#[tauri::command]
pub async fn export_user_backup(app: AppHandle, destination: String, folders: Vec<String>, run_id: String) -> Result<BackupResult, OpError> {
    let ids = normalize_ids(&folders).map_err(|m| op_error("INVALID_FOLDERS", m, false))?;
    tauri::async_runtime::spawn_blocking(move || {
        use tauri::Manager;
        let state = app.state::<UserBackupState>();
        if state.running.swap(true, Ordering::SeqCst) {
            return Err(op_error("BUSY", "Já existe um backup do usuário em andamento. Acompanhe o resultado pelo console.", false));
        }
        let _guard = RunGuard(&state.running);
        state.cancel.store(false, Ordering::SeqCst);
        let reporter = UiReporter { app: &app, run_id: &run_id };
        let computer = crate::system::identity::read_computer_name().ok();
        let env = Env { resolve: &win::known_folder, windows_dir: windows_dir(), computer, time: dwin::local_time() };
        let result = run_backup(&reporter, &env, &destination, &ids, &state.cancel);
        match &result {
            Ok(r) => {
                if let Ok(mut last) = state.last_backup.lock() {
                    *last = Some(PathBuf::from(&r.folder));
                }
            }
            Err(e) => log(&reporter, LogLevel::Error, format!("Backup do usuário não concluído ({}): {}", e.code, e.message)),
        }
        result
    })
    .await
    .map_err(|e| op_error("UNEXPECTED", format!("Falha ao executar o backup: {e}"), false))?
}

// ---------------------------------------------------------------------------------------------
// Relatório (interface ou terminal)
// ---------------------------------------------------------------------------------------------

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
        let _ = emit_log(self.app, level, format!("[A1] {message}"), Some(OPERATION));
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

// ---------------------------------------------------------------------------------------------
// Cópia
// ---------------------------------------------------------------------------------------------

/// Dados do ambiente (injetáveis nos testes).
struct Env<'a> {
    resolve: &'a dyn Fn(&str) -> Option<PathBuf>,
    windows_dir: Option<String>,
    computer: Option<String>,
    time: (u16, u16, u16, u16, u16),
}

/// Cancelamento pedido pelo técnico.
struct Cancelled;

struct Copier<'a> {
    rep: &'a dyn Reporter,
    cancel: &'a AtomicBool,
    total_bytes: u64,
    /// Totais gerais e da pasta atual (arquivos e bytes COPIADOS COM SUCESSO).
    done_bytes: u64,
    folder_files: u64,
    folder_bytes: u64,
    failed: u64,
    failures: Vec<String>,
    links: u64,
    last_emit: Instant,
    stage: String,
}

impl Copier<'_> {
    fn fail(&mut self, src: &Path, why: impl std::fmt::Display) {
        self.failed += 1;
        let line = format!("{}: {why}", src.display());
        log(self.rep, LogLevel::Warning, format!("Não copiado — {line}"));
        if self.failures.len() < MAX_LISTED_FAILURES {
            self.failures.push(line);
        }
    }

    fn report(&mut self, force: bool) {
        if !force && self.last_emit.elapsed() < Duration::from_millis(200) {
            return;
        }
        self.last_emit = Instant::now();
        let pct = if self.total_bytes == 0 { 0.0 } else { (self.done_bytes as f64 * 100.0 / self.total_bytes as f64).min(100.0) };
        progress(self.rep, Some(pct), self.stage.clone());
    }

    fn copy_file(&mut self, src: &Path, dst: &Path, expected: u64) {
        match std::fs::copy(src, dst) {
            Ok(n) if n == expected && std::fs::metadata(dst).map(|m| m.len()).ok() == Some(n) => {
                self.folder_files += 1;
                self.folder_bytes += n;
                self.done_bytes += n;
            }
            Ok(n) => {
                // Arquivo alterado durante a cópia (ex.: download em andamento): cópia incompleta/inconsistente.
                let _ = std::fs::remove_file(dst);
                self.fail(src, format!("o arquivo mudou durante a cópia ({expected} → {n} bytes)"));
            }
            Err(e) => {
                // Remove apenas a cópia parcial criada agora, na pasta nova do backup.
                if dst.exists() {
                    let _ = std::fs::remove_file(dst);
                }
                let why = match e.kind() {
                    std::io::ErrorKind::PermissionDenied => "acesso negado ou arquivo em uso".to_string(),
                    _ => e.to_string(),
                };
                self.fail(src, why);
            }
        }
    }

    fn copy_dir(&mut self, src: &Path, dst: &Path) -> Result<(), Cancelled> {
        if let Err(e) = std::fs::create_dir_all(dst) {
            self.fail(src, format!("não foi possível criar a pasta no destino: {e}"));
            return Ok(());
        }
        let entries = match std::fs::read_dir(src) {
            Ok(e) => e,
            Err(e) => {
                self.fail(src, format!("pasta ilegível: {e}"));
                return Ok(());
            }
        };
        for e in entries.flatten() {
            if self.cancel.load(Ordering::SeqCst) {
                return Err(Cancelled);
            }
            let Ok(ft) = e.file_type() else { continue };
            let path = e.path();
            let target = dst.join(e.file_name());
            if ft.is_symlink() {
                self.links += 1;
            } else if ft.is_dir() {
                self.copy_dir(&path, &target)?;
            } else if ft.is_file() {
                match e.metadata() {
                    Ok(m) => {
                        self.copy_file(&path, &target, m.len());
                        self.report(false);
                    }
                    Err(err) => self.fail(&path, err),
                }
            }
        }
        Ok(())
    }
}

/// Arquivos e bytes realmente presentes na pasta de destino (conferência).
fn dest_stats(dir: &Path) -> (u64, u64) {
    let mut st = Stats::default();
    let _ = scan_dir(dir, &mut st, &AtomicBool::new(false));
    (st.files, st.bytes)
}

fn mib(bytes: u64) -> f64 {
    bytes as f64 / 1_048_576.0
}

/// Cria uma subpasta NOVA (nunca reutiliza uma existente). Não cria a pasta escolhida.
fn create_backup_folder(parent: &Path, base: &str) -> Result<PathBuf, OpError> {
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

fn run_backup(rep: &dyn Reporter, env: &Env, destination: &str, ids: &[String], cancel: &AtomicBool) -> Result<BackupResult, OpError> {
    let started = Instant::now();
    let cancelled = || op_error("CANCELLED", "Backup cancelado. O que já foi copiado permanece na pasta do backup; nada foi apagado dos originais.", true);
    progress(rep, None, "Verificando destino e pastas…");

    if ids.is_empty() {
        return Err(op_error("NO_FOLDERS", "Selecione ao menos uma pasta para copiar.", true));
    }

    // 1. Destino (revalidado aqui: a verificação da interface pode estar desatualizada).
    let sources = source_paths(ids, env.resolve);
    let dest = check_destination(destination, env.windows_dir.as_deref(), &sources);
    if dest.status != "ok" {
        return Err(op_error("INVALID_DESTINATION", dest.detail.unwrap_or_else(|| "Destino inválido.".into()), true));
    }

    // 2. Contagem das pastas (somente leitura).
    let mut plan: Vec<(&'static str, FolderScan)> = Vec::new();
    let mut missing: Vec<String> = Vec::new();
    for id in ids {
        let (label, _) = folder_def(id).ok_or_else(|| op_error("INVALID_FOLDERS", format!("Pasta desconhecida: \"{id}\"."), false))?;
        let id_static = parse::USER_FOLDERS.iter().find(|f| f.0 == id).map(|f| f.0).unwrap_or("");
        progress(rep, None, format!("Contando arquivos de {label}…"));
        let scan = scan_folder(id_static, env.resolve, cancel);
        if cancel.load(Ordering::SeqCst) {
            return Err(cancelled());
        }
        if !scan.exists {
            log(rep, LogLevel::Warning, format!("{label}: a pasta não existe neste computador e foi ignorada."));
            missing.push(label.to_string());
            continue;
        }
        log(rep, LogLevel::Info, format!("{label}: {} arquivo(s), {:.1} MiB.", scan.files, mib(scan.bytes)));
        plan.push((id_static, scan));
    }
    let total_files: u64 = plan.iter().map(|p| p.1.files).sum();
    let total_bytes: u64 = plan.iter().map(|p| p.1.bytes).sum();
    if total_files == 0 {
        return Err(op_error("NOTHING_TO_COPY", "Nenhum arquivo foi encontrado nas pastas selecionadas.", true));
    }
    let need = required_bytes(total_bytes);
    if let Some(free) = dest.free_bytes {
        if free < need {
            return Err(op_error(
                "INSUFFICIENT_SPACE",
                format!("Espaço insuficiente no destino: {:.1} MiB livres, cerca de {:.1} MiB necessários.", mib(free), mib(need)),
                true,
            ));
        }
    }

    // 3. Pasta nova para este backup.
    let root = create_backup_folder(Path::new(destination.trim()), &backup_folder_name(env.computer.as_deref(), env.time))?;
    let root_s = root.to_string_lossy().into_owned();
    log(rep, LogLevel::Info, format!("Pasta do backup criada: {root_s} ({total_files} arquivo(s), {:.1} MiB a copiar).", mib(total_bytes)));

    // 4. Cópia (os originais só são lidos).
    let mut copier = Copier {
        rep,
        cancel,
        total_bytes,
        done_bytes: 0,
        folder_files: 0,
        folder_bytes: 0,
        failed: 0,
        failures: Vec::new(),
        links: 0,
        last_emit: Instant::now(),
        stage: String::new(),
    };
    let mut results: Vec<FolderResult> = Vec::new();
    for (id, scan) in &plan {
        let (label, dir_name) = folder_def(id).unwrap_or(("", ""));
        let src = PathBuf::from(scan.path.as_deref().unwrap_or(""));
        let dst = root.join(dir_name);
        copier.stage = format!("Copiando {label}…");
        copier.folder_files = 0;
        copier.folder_bytes = 0;
        copier.report(true);
        log(rep, LogLevel::Info, format!("Copiando {label}: {} → {}", src.display(), dst.display()));
        if copier.copy_dir(&src, &dst).is_err() {
            log(rep, LogLevel::Warning, format!("Cancelado durante {label}. Pasta parcial mantida em {root_s}."));
            return Err(cancelled());
        }
        // Conferência da pasta: o que existe no destino deve ser exatamente o que foi copiado.
        let (files_at_dest, bytes_at_dest) = dest_stats(&dst);
        if (files_at_dest, bytes_at_dest) != (copier.folder_files, copier.folder_bytes) {
            return Err(op_error(
                "INCOMPLETE",
                format!(
                    "Conferência falhou em {label}: {} arquivo(s) / {} bytes copiados, mas {files_at_dest} / {bytes_at_dest} encontrados em {}.",
                    copier.folder_files,
                    copier.folder_bytes,
                    dst.display()
                ),
                true,
            ));
        }
        log(rep, LogLevel::Success, format!("{label}: {} arquivo(s), {:.1} MiB copiados e conferidos.", copier.folder_files, mib(copier.folder_bytes)));
        results.push(FolderResult { id: id.to_string(), label: label.to_string(), files: copier.folder_files, bytes: copier.folder_bytes });
    }
    progress(rep, Some(100.0), "Concluído.");

    let files: u64 = results.iter().map(|r| r.files).sum();
    let bytes: u64 = results.iter().map(|r| r.bytes).sum();
    if files == 0 {
        return Err(op_error("NOTHING_COPIED", format!("Nenhum arquivo pôde ser copiado ({} falha(s)). Veja o console.", copier.failed), true));
    }
    if copier.links > 0 {
        log(rep, LogLevel::Info, format!("{} link(s)/junção(ões) foram ignorados (não são copiados).", copier.links));
    }
    if copier.failed > 0 {
        log(rep, LogLevel::Warning, format!("Backup concluído COM FALHAS: {files} arquivo(s) copiados, {} NÃO copiados.", copier.failed));
    } else {
        log(rep, LogLevel::Success, format!("Backup concluído: {files} arquivo(s), {:.1} MiB em {root_s}.", mib(bytes)));
    }
    Ok(BackupResult {
        folder: root_s,
        folders: results,
        files,
        bytes,
        failed: copier.failed,
        failures: copier.failures,
        skipped_links: copier.links,
        missing,
        duration_ms: started.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("jp-toolkit-a5-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn relatorio_nunca_substitui_arquivo_existente() {
        let d = temp_dir("relatorio");
        let a = write_new_text_file(&d, "Equipamento.txt", "um").unwrap();
        let b = write_new_text_file(&d, "Equipamento.txt", "dois").unwrap();
        assert_ne!(a, b);
        assert!(b.to_string_lossy().ends_with("Equipamento_2.txt"));
        let bytes = std::fs::read(&a).unwrap();
        assert_eq!(&bytes[..3], &[0xEF, 0xBB, 0xBF]);
        assert_eq!(&bytes[3..], b"um");
        assert_eq!(std::fs::read(&b).unwrap()[3..], *b"dois");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[derive(Default)]
    struct Quiet(Mutex<Vec<String>>);
    impl Reporter for Quiet {
        fn log(&self, _level: LogLevel, message: String) {
            self.0.lock().unwrap().push(message);
        }
        fn progress(&self, _percent: Option<f64>, _stage: String) {}
    }

    /// Origens falsas: documents e desktop existem; os demais não.
    fn fixture(name: &str) -> (PathBuf, PathBuf) {
        let base = temp_dir(name);
        let src = base.join("perfil");
        let docs = src.join("Documents");
        std::fs::create_dir_all(docs.join("Sub").join("Fundo")).unwrap();
        std::fs::write(docs.join("a.txt"), b"12345").unwrap();
        std::fs::write(docs.join("Sub").join("b.bin"), vec![7u8; 1000]).unwrap();
        std::fs::write(docs.join("Sub").join("Fundo").join("c.txt"), b"abc").unwrap();
        std::fs::create_dir_all(src.join("Desktop")).unwrap();
        std::fs::write(src.join("Desktop").join("d.txt"), b"desk").unwrap();
        let dest = base.join("destino");
        std::fs::create_dir_all(&dest).unwrap();
        (src, dest)
    }

    fn env_for<'a>(src: &'a Path) -> impl Fn(&str) -> Option<PathBuf> + 'a {
        move |id: &str| folder_def(id).map(|d| src.join(d.1))
    }

    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    fn snapshot(dir: &Path) -> Vec<(String, u64)> {
        fn walk(d: &Path, root: &Path, out: &mut Vec<(String, u64)>) {
            for e in std::fs::read_dir(d).unwrap().flatten() {
                let p = e.path();
                if p.is_dir() {
                    walk(&p, root, out);
                } else {
                    out.push((p.strip_prefix(root).unwrap().to_string_lossy().into_owned(), p.metadata().unwrap().len()));
                }
            }
        }
        let mut v = Vec::new();
        walk(dir, dir, &mut v);
        v.sort();
        v
    }

    #[test]
    fn copia_conferida_e_originais_intactos() {
        let (src, dest) = fixture("copia");
        let before = snapshot(&src);
        let resolve = env_for(&src);
        let env = Env { resolve: &resolve, windows_dir: None, computer: Some("PC-TESTE".into()), time: (2026, 10, 22, 9, 30) };
        let r = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &ids(&["documents", "desktop", "videos"]), &AtomicBool::new(false)).expect("deveria concluir");
        assert_eq!((r.files, r.bytes, r.failed), (4, 5 + 1000 + 3 + 4, 0));
        assert_eq!(r.missing, vec!["Vídeos".to_string()]);
        assert!(r.folder.ends_with("Usuario_PC-TESTE_2026-10-22_0930"));
        let root = PathBuf::from(&r.folder);
        assert_eq!(std::fs::read(root.join("Documents").join("Sub").join("b.bin")).unwrap(), vec![7u8; 1000]);
        assert_eq!(std::fs::read(root.join("Desktop").join("d.txt")).unwrap(), b"desk");
        assert_eq!(snapshot(&src), before, "os originais não podem mudar");
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
    }

    #[test]
    fn cada_backup_usa_uma_pasta_nova() {
        let (src, dest) = fixture("nova");
        let resolve = env_for(&src);
        let env = Env { resolve: &resolve, windows_dir: None, computer: None, time: (2026, 1, 1, 0, 0) };
        let a = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &ids(&["desktop"]), &AtomicBool::new(false)).unwrap();
        let b = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &ids(&["desktop"]), &AtomicBool::new(false)).unwrap();
        assert_ne!(a.folder, b.folder);
        assert!(b.folder.ends_with("_2"));
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
    }

    #[test]
    fn destino_dentro_da_origem_e_recusado_sem_criar_nada() {
        let (src, _dest) = fixture("dentro");
        let resolve = env_for(&src);
        let env = Env { resolve: &resolve, windows_dir: None, computer: None, time: (2026, 1, 1, 0, 0) };
        let inside = src.join("Documents").join("Sub");
        let err = run_backup(&Quiet::default(), &env, &inside.to_string_lossy(), &ids(&["documents"]), &AtomicBool::new(false)).unwrap_err();
        assert_eq!(err.code, "INVALID_DESTINATION");
        assert_eq!(std::fs::read_dir(&inside).unwrap().count(), 2, "nada novo na pasta de origem");
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
    }

    #[test]
    fn destino_inexistente_sem_pastas_e_pasta_vazia() {
        let (src, dest) = fixture("erros");
        let resolve = env_for(&src);
        let env = Env { resolve: &resolve, windows_dir: None, computer: None, time: (2026, 1, 1, 0, 0) };
        let never = AtomicBool::new(false);
        let run = |d: &Path, i: &[&str]| run_backup(&Quiet::default(), &env, &d.to_string_lossy(), &ids(i), &never).unwrap_err().code;
        assert_eq!(run(&dest.join("nao-existe"), &["documents"]), "INVALID_DESTINATION");
        assert_eq!(run(&dest, &[]), "NO_FOLDERS");
        assert_eq!(run(&dest, &["pictures"]), "NOTHING_TO_COPY", "pasta inexistente");
        assert_eq!(std::fs::read_dir(&dest).unwrap().count(), 0, "nenhuma subpasta criada nos erros");
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
    }

    #[test]
    fn cancelamento_mantem_originais_e_informa() {
        let (src, dest) = fixture("cancela");
        let before = snapshot(&src);
        let resolve = env_for(&src);
        let env = Env { resolve: &resolve, windows_dir: None, computer: None, time: (2026, 1, 1, 0, 0) };
        let err = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &ids(&["documents"]), &AtomicBool::new(true)).unwrap_err();
        assert_eq!(err.code, "CANCELLED");
        assert_eq!(snapshot(&src), before);
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
    }

    #[test]
    fn arquivo_que_nao_pode_ser_lido_e_listado_como_falha() {
        // Um "arquivo" cujo destino já é uma pasta força a falha de cópia sem depender de permissões.
        let (src, dest) = fixture("falha");
        let base = temp_dir("falha-dst");
        let rep = Quiet::default();
        let mut c = Copier {
            rep: &rep,
            cancel: &AtomicBool::new(false),
            total_bytes: 5,
            done_bytes: 0,
            folder_files: 0,
            folder_bytes: 0,
            failed: 0,
            failures: vec![],
            links: 0,
            last_emit: Instant::now(),
            stage: String::new(),
        };
        std::fs::create_dir(base.join("a.txt")).unwrap();
        c.copy_file(&src.join("Documents").join("a.txt"), &base.join("a.txt"), 5);
        assert_eq!((c.failed, c.folder_files), (1, 0));
        assert!(c.failures[0].contains("a.txt"));
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
        std::fs::remove_dir_all(&base).unwrap();
        drop(dest);
    }

    #[test]
    fn contagem_ignora_links_e_conta_arquivos() {
        let (src, _dest) = fixture("contagem");
        let resolve = env_for(&src);
        let s = scan_folder("documents", &resolve, &AtomicBool::new(false));
        assert_eq!((s.exists, s.files, s.bytes), (true, 3, 5 + 1000 + 3));
        let none = scan_folder("videos", &resolve, &AtomicBool::new(false));
        assert!(!none.exists && none.files == 0);
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
    }

    /// Contagem REAL das pastas do usuário (somente leitura): `cargo test --lib imprime_pastas -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_pastas() {
        for f in parse::USER_FOLDERS {
            println!("{:?}", scan_folder(f.0, &win::known_folder, &AtomicBool::new(false)));
        }
    }
}
