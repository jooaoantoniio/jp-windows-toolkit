//! A1 — Backup do Usuário: CÓPIA das pastas pessoais (Área de Trabalho, Documentos, Downloads,
//! Imagens e Vídeos) e, opcionalmente, dos FAVORITOS dos navegadores (ver `browsers`) para uma pasta
//! nova dentro do destino escolhido. Um navegador com erro não interrompe o backup.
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

pub(crate) mod browsers;
pub(crate) mod parse;
mod win;

use browsers::{BrowserEnv, BrowserPlan, BrowserScan, FAVORITES_DIR};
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
pub struct ProfileResult {
    /// Pasta original do perfil (preservada no backup).
    pub dir: String,
    pub name: String,
    pub files: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserResult {
    pub id: String,
    pub label: String,
    /// `copied`, `partial` (algum arquivo falhou), `failed`, `no-bookmarks` ou `not-installed`.
    pub status: &'static str,
    pub profiles: Vec<ProfileResult>,
    pub files: u64,
    pub bytes: u64,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    /// Pasta criada para este backup.
    pub folder: String,
    pub folders: Vec<FolderResult>,
    /// Favoritos dos navegadores escolhidos (inclusive os não instalados ou sem favoritos, para informar).
    pub browsers: Vec<BrowserResult>,
    /// Totais: pastas + favoritos.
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

fn browser_env() -> BrowserEnv<'static> {
    BrowserEnv { base: &win::app_data, installed: &win::app_installed }
}

/// Navegadores, perfis e tamanho dos arquivos de favoritos (somente leitura).
#[tauri::command]
pub async fn scan_browser_bookmarks() -> Result<Vec<BrowserScan>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let env = browser_env();
        browsers::BROWSERS.iter().map(|b| browsers::scan(&browsers::plan_browser(b, &env))).collect()
    })
    .await
    .map_err(|e| format!("Falha na leitura dos navegadores: {e}"))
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
pub async fn export_user_backup(
    app: AppHandle,
    destination: String,
    folders: Vec<String>,
    browsers: Option<Vec<String>>,
    run_id: String,
) -> Result<BackupResult, OpError> {
    let ids = normalize_ids(&folders).map_err(|m| op_error("INVALID_FOLDERS", m, false))?;
    let browser_ids = browsers::normalize_browser_ids(&browsers.unwrap_or_default()).map_err(|m| op_error("INVALID_BROWSERS", m, false))?;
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
        let benv = browser_env();
        let env = Env { resolve: &win::known_folder, browsers: &benv, windows_dir: windows_dir(), computer, time: dwin::local_time() };
        let result = run_backup(&reporter, &env, &destination, &ids, &browser_ids, &state.cancel);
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
    browsers: &'a BrowserEnv<'a>,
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

fn run_backup(rep: &dyn Reporter, env: &Env, destination: &str, ids: &[String], browser_ids: &[String], cancel: &AtomicBool) -> Result<BackupResult, OpError> {
    let started = Instant::now();
    let cancelled = || op_error("CANCELLED", "Backup cancelado. O que já foi copiado permanece na pasta do backup; nada foi apagado dos originais.", true);
    progress(rep, None, "Verificando destino e pastas…");

    if ids.is_empty() && browser_ids.is_empty() {
        return Err(op_error("NO_FOLDERS", "Selecione ao menos uma pasta ou um navegador para copiar.", true));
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
    // 2b. Favoritos dos navegadores escolhidos (somente leitura; ausência não é erro, só é informada).
    let mut browser_plans: Vec<BrowserPlan> = Vec::new();
    for id in browser_ids {
        let Some(def) = browsers::browser_def(id) else { continue };
        progress(rep, None, format!("Procurando os favoritos do {}…", def.label));
        let bp = browsers::plan_browser(def, env.browsers);
        match bp.status() {
            "found" => {
                let empty = if bp.empty_profiles > 0 { format!("; {} perfil(is) sem favoritos", bp.empty_profiles) } else { String::new() };
                log(rep, LogLevel::Info, format!("{}: {} perfil(is) com favoritos, {} arquivo(s), {:.1} MiB{empty}.", def.label, bp.profiles.len(), bp.files(), mib(bp.bytes())));
            }
            "no-bookmarks" => log(rep, LogLevel::Warning, format!("{}: instalado, mas nenhum arquivo de favoritos foi encontrado.", def.label)),
            _ => log(rep, LogLevel::Warning, format!("{}: não está instalado para este usuário (nada a copiar).", def.label)),
        }
        browser_plans.push(bp);
    }
    if cancel.load(Ordering::SeqCst) {
        return Err(cancelled());
    }
    let fav_files: u64 = browser_plans.iter().map(|p| p.files()).sum();
    let fav_bytes: u64 = browser_plans.iter().map(|p| p.bytes()).sum();
    let total_files: u64 = plan.iter().map(|p| p.1.files).sum::<u64>() + fav_files;
    let total_bytes: u64 = plan.iter().map(|p| p.1.bytes).sum::<u64>() + fav_bytes;
    if total_files == 0 {
        return Err(op_error("NOTHING_TO_COPY", "Nenhum arquivo foi encontrado nas pastas e navegadores selecionados.", true));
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

    // 5. Favoritos dos navegadores: um navegador com falha não interrompe os demais (só o cancelamento).
    let mut browser_results: Vec<BrowserResult> = Vec::new();
    let mut readme: Vec<(&'static browsers::BrowserDef, Vec<(String, String)>)> = Vec::new();
    for bp in &browser_plans {
        match copy_browser(&mut copier, &root, bp) {
            Ok((r, profiles)) => {
                if !profiles.is_empty() {
                    readme.push((bp.def, profiles));
                }
                browser_results.push(r);
            }
            Err(Cancelled) => {
                log(rep, LogLevel::Warning, format!("Cancelado durante os favoritos do {}. Pasta parcial mantida em {root_s}.", bp.def.label));
                return Err(cancelled());
            }
        }
    }
    if !readme.is_empty() {
        if let Err(e) = write_new_text_file(&root.join(FAVORITES_DIR), "LEIA-ME.txt", &browsers::readme(&readme)) {
            log(rep, LogLevel::Warning, format!("Favoritos copiados, mas o LEIA-ME não pôde ser gravado: {e}"));
        }
    }
    progress(rep, Some(100.0), "Concluído.");

    let files: u64 = results.iter().map(|r| r.files).sum::<u64>() + browser_results.iter().map(|r| r.files).sum::<u64>();
    let bytes: u64 = results.iter().map(|r| r.bytes).sum::<u64>() + browser_results.iter().map(|r| r.bytes).sum::<u64>();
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
        browsers: browser_results,
        files,
        bytes,
        failed: copier.failed,
        failures: copier.failures,
        skipped_links: copier.links,
        missing,
        duration_ms: started.elapsed().as_millis() as u64,
    })
}

/// Copia os favoritos de um navegador para `Favoritos_Navegadores\<navegador>\<perfil>`, preservando o
/// nome da pasta de cada perfil. Falhas ficam no resultado (e no console); só o cancelamento interrompe.
/// Devolve também (pasta, nome) dos perfis copiados, para o LEIA-ME.
fn copy_browser(c: &mut Copier, root: &Path, plan: &BrowserPlan) -> Result<(BrowserResult, Vec<(String, String)>), Cancelled> {
    let def = plan.def;
    let empty = |status: &'static str, detail: &str| BrowserResult {
        id: def.id.to_string(),
        label: def.label.to_string(),
        status,
        profiles: Vec::new(),
        files: 0,
        bytes: 0,
        detail: Some(detail.to_string()),
    };
    match plan.status() {
        "not-installed" => return Ok((empty("not-installed", "Não está instalado para este usuário."), Vec::new())),
        "no-bookmarks" => return Ok((empty("no-bookmarks", "Instalado, mas sem arquivos de favoritos."), Vec::new())),
        _ => {}
    }
    let dir = root.join(FAVORITES_DIR).join(def.dir_name);
    c.stage = format!("Copiando favoritos do {}…", def.label);
    c.report(true);
    log(c.rep, LogLevel::Info, format!("Copiando favoritos do {} → {}", def.label, dir.display()));
    let failed_before = c.failed;
    let mut profiles: Vec<ProfileResult> = Vec::new();
    for p in &plan.profiles {
        c.folder_files = 0;
        c.folder_bytes = 0;
        let pdir = dir.join(&p.dir);
        for f in &p.files {
            if c.cancel.load(Ordering::SeqCst) {
                return Err(Cancelled);
            }
            let target = pdir.join(&f.rel);
            if let Some(parent) = target.parent() {
                if let Err(e) = std::fs::create_dir_all(parent) {
                    c.fail(&f.src, format!("não foi possível criar a pasta no destino: {e}"));
                    continue;
                }
            }
            // Tamanho lido agora: com o navegador aberto, o arquivo pode ter mudado desde a contagem.
            let expected = std::fs::metadata(&f.src).map(|m| m.len()).unwrap_or(f.bytes);
            c.copy_file(&f.src, &target, expected);
            c.report(false);
        }
        if c.folder_files > 0 {
            profiles.push(ProfileResult { dir: p.dir.clone(), name: p.name.clone(), files: c.folder_files, bytes: c.folder_bytes });
        }
    }
    let files: u64 = profiles.iter().map(|p| p.files).sum();
    let bytes: u64 = profiles.iter().map(|p| p.bytes).sum();
    let failed_here = c.failed - failed_before;
    // Conferência: o que existe na pasta do navegador deve ser exatamente o que foi copiado.
    let at_dest = if dir.is_dir() { dest_stats(&dir) } else { (0, 0) };
    let (status, detail) = if at_dest != (files, bytes) {
        ("failed", Some(format!("Conferência falhou: {files} arquivo(s) / {bytes} bytes copiados, mas {} / {} encontrados no destino.", at_dest.0, at_dest.1)))
    } else if files == 0 {
        ("failed", Some(format!("Nenhum arquivo de favoritos pôde ser copiado ({failed_here} falha(s)). Feche o navegador e tente de novo.")))
    } else if failed_here > 0 {
        ("partial", Some(format!("{failed_here} arquivo(s) não copiados (o navegador estava aberto?). Feche o navegador e faça outro backup.")))
    } else {
        ("copied", None)
    };
    match status {
        "copied" => log(c.rep, LogLevel::Success, format!("{}: favoritos de {} perfil(is) copiados e conferidos ({files} arquivo(s), {:.1} MiB).", def.label, profiles.len(), mib(bytes))),
        _ => log(c.rep, LogLevel::Warning, format!("{}: {}", def.label, detail.clone().unwrap_or_default())),
    }
    let names = profiles.iter().map(|p| (p.dir.clone(), p.name.clone())).collect();
    Ok((BrowserResult { id: def.id.to_string(), label: def.label.to_string(), status, profiles, files, bytes, detail }, names))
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

    fn no_base(_: browsers::Base) -> Option<PathBuf> {
        None
    }
    fn not_installed(_: &str) -> bool {
        false
    }
    /// Sem navegadores (testes das pastas do usuário).
    const NB: BrowserEnv<'static> = BrowserEnv { base: &no_base, installed: &not_installed };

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
        let env = Env { resolve: &resolve, browsers: &NB, windows_dir: None, computer: Some("PC-TESTE".into()), time: (2026, 10, 22, 9, 30) };
        let r = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &ids(&["documents", "desktop", "videos"]), &[], &AtomicBool::new(false)).expect("deveria concluir");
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
        let env = Env { resolve: &resolve, browsers: &NB, windows_dir: None, computer: None, time: (2026, 1, 1, 0, 0) };
        let a = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &ids(&["desktop"]), &[], &AtomicBool::new(false)).unwrap();
        let b = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &ids(&["desktop"]), &[], &AtomicBool::new(false)).unwrap();
        assert_ne!(a.folder, b.folder);
        assert!(b.folder.ends_with("_2"));
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
    }

    #[test]
    fn destino_dentro_da_origem_e_recusado_sem_criar_nada() {
        let (src, _dest) = fixture("dentro");
        let resolve = env_for(&src);
        let env = Env { resolve: &resolve, browsers: &NB, windows_dir: None, computer: None, time: (2026, 1, 1, 0, 0) };
        let inside = src.join("Documents").join("Sub");
        let err = run_backup(&Quiet::default(), &env, &inside.to_string_lossy(), &ids(&["documents"]), &[], &AtomicBool::new(false)).unwrap_err();
        assert_eq!(err.code, "INVALID_DESTINATION");
        assert_eq!(std::fs::read_dir(&inside).unwrap().count(), 2, "nada novo na pasta de origem");
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
    }

    #[test]
    fn destino_inexistente_sem_pastas_e_pasta_vazia() {
        let (src, dest) = fixture("erros");
        let resolve = env_for(&src);
        let env = Env { resolve: &resolve, browsers: &NB, windows_dir: None, computer: None, time: (2026, 1, 1, 0, 0) };
        let never = AtomicBool::new(false);
        let run = |d: &Path, i: &[&str]| run_backup(&Quiet::default(), &env, &d.to_string_lossy(), &ids(i), &[], &never).unwrap_err().code;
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
        let env = Env { resolve: &resolve, browsers: &NB, windows_dir: None, computer: None, time: (2026, 1, 1, 0, 0) };
        let err = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &ids(&["documents"]), &[], &AtomicBool::new(true)).unwrap_err();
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

    /// AppData falsa: Chrome com dois perfis (um sem favoritos), Firefox com um perfil; Edge só "instalado".
    fn fake_appdata(base: &Path) -> (PathBuf, PathBuf) {
        let (local, roaming) = (base.join("Local"), base.join("Roaming"));
        let ud = local.join(r"Google\Chrome\User Data");
        std::fs::create_dir_all(ud.join("Default")).unwrap();
        std::fs::create_dir_all(ud.join("Profile 1")).unwrap();
        std::fs::write(ud.join("Default").join("Bookmarks"), b"{\"roots\":{}}").unwrap();
        std::fs::write(ud.join("Default").join("Bookmarks.bak"), b"{}").unwrap();
        std::fs::write(ud.join("Default").join("History"), b"nao copiar").unwrap();
        std::fs::write(ud.join("Local State"), r#"{"profile":{"info_cache":{"Default":{"name":"Pessoa 1"}}}}"#).unwrap();
        let ff = roaming.join(r"Mozilla\Firefox");
        let p = ff.join(r"Profiles\abcd.default-release");
        std::fs::create_dir_all(p.join("bookmarkbackups")).unwrap();
        std::fs::write(p.join("places.sqlite"), vec![9u8; 2048]).unwrap();
        std::fs::write(p.join("bookmarkbackups").join("bookmarks-2026-12-15.jsonlz4"), b"lz4").unwrap();
        std::fs::write(p.join("cache2"), b"nao copiar").unwrap();
        std::fs::write(ff.join("profiles.ini"), "[Profile0]\nName=default-release\nIsRelative=1\nPath=Profiles/abcd.default-release\n").unwrap();
        (local, roaming)
    }

    #[test]
    fn favoritos_copiados_por_navegador_e_perfil_sem_interromper() {
        let (src, dest) = fixture("favoritos");
        let (local, roaming) = fake_appdata(src.parent().unwrap());
        let before = snapshot(&local);
        let base = |b: browsers::Base| Some(if b == browsers::Base::Local { local.clone() } else { roaming.clone() });
        let inst = |exe: &str| exe == "msedge.exe";
        let benv = BrowserEnv { base: &base, installed: &inst };
        let resolve = env_for(&src);
        let env = Env { resolve: &resolve, browsers: &benv, windows_dir: None, computer: Some("PC".into()), time: (2026, 12, 16, 10, 0) };
        let bids = ids(&["chrome", "edge", "firefox", "brave"]);
        let r = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &ids(&["desktop"]), &bids, &AtomicBool::new(false)).expect("deveria concluir");
        let st: Vec<_> = r.browsers.iter().map(|b| (b.id.as_str(), b.status)).collect();
        assert_eq!(st, vec![("chrome", "copied"), ("edge", "no-bookmarks"), ("firefox", "copied"), ("brave", "not-installed")]);
        let fav = PathBuf::from(&r.folder).join(FAVORITES_DIR);
        assert_eq!(std::fs::read(fav.join(r"Google_Chrome\Default\Bookmarks")).unwrap(), b"{\"roots\":{}}");
        assert!(fav.join(r"Google_Chrome\Default\Bookmarks.bak").is_file());
        assert!(!fav.join(r"Google_Chrome\Default\History").exists(), "só favoritos");
        assert!(!fav.join(r"Google_Chrome\Profile 1").exists(), "perfil sem favoritos não gera pasta");
        assert_eq!(std::fs::metadata(fav.join(r"Mozilla_Firefox\abcd.default-release\places.sqlite")).unwrap().len(), 2048);
        assert!(fav.join(r"Mozilla_Firefox\abcd.default-release\bookmarkbackups\bookmarks-2026-12-15.jsonlz4").is_file());
        assert!(!fav.join(r"Mozilla_Firefox\abcd.default-release\cache2").exists());
        let leia = std::fs::read_to_string(fav.join("LEIA-ME.txt")).unwrap();
        assert!(leia.contains("Default  (perfil \"Pessoa 1\")") && leia.contains("COMO RESTAURAR"));
        assert_eq!(r.browsers[0].profiles[0].name, "Pessoa 1");
        // Totais = pastas + favoritos; originais intactos.
        let fav_files: u64 = r.browsers.iter().map(|b| b.files).sum();
        assert_eq!((fav_files, r.files), (4, 1 + 4));
        assert_eq!(r.failed, 0);
        assert_eq!(snapshot(&local), before, "os dados do navegador não podem mudar");
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
    }

    #[test]
    fn so_favoritos_sem_pastas_e_nada_encontrado() {
        let (src, dest) = fixture("so-favoritos");
        let (local, roaming) = fake_appdata(src.parent().unwrap());
        let base = |b: browsers::Base| Some(if b == browsers::Base::Local { local.clone() } else { roaming.clone() });
        let benv = BrowserEnv { base: &base, installed: &not_installed };
        let resolve = env_for(&src);
        let env = Env { resolve: &resolve, browsers: &benv, windows_dir: None, computer: None, time: (2026, 1, 1, 0, 0) };
        let never = AtomicBool::new(false);
        let r = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &[], &ids(&["chrome"]), &never).unwrap();
        assert!(r.folders.is_empty() && r.files == 2 && r.browsers[0].status == "copied");
        // Só navegadores sem favoritos: nada a copiar, nenhuma pasta criada.
        let before = std::fs::read_dir(&dest).unwrap().count();
        let err = run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &[], &ids(&["brave", "vivaldi"]), &never).unwrap_err();
        assert_eq!(err.code, "NOTHING_TO_COPY");
        assert_eq!(std::fs::read_dir(&dest).unwrap().count(), before);
        assert_eq!(run_backup(&Quiet::default(), &env, &dest.to_string_lossy(), &[], &[], &never).unwrap_err().code, "NO_FOLDERS");
        std::fs::remove_dir_all(src.parent().unwrap()).unwrap();
    }

    #[test]
    fn falha_de_um_arquivo_de_favoritos_vira_parcial() {
        let base = temp_dir("fav-falha");
        let good = base.join("Bookmarks");
        std::fs::write(&good, b"{}").unwrap();
        let file = |src: PathBuf, rel: &str| browsers::BookmarkFile { src, rel: PathBuf::from(rel), bytes: 2 };
        let plan = |files: Vec<browsers::BookmarkFile>| BrowserPlan {
            def: browsers::browser_def("chrome").unwrap(),
            installed: true,
            data_path: Some(base.clone()),
            profiles: vec![browsers::ProfilePlan { dir: "Default".into(), name: "Default".into(), files }],
            empty_profiles: 0,
        };
        let rep = Quiet::default();
        let cancel = AtomicBool::new(false);
        let mut c = Copier { rep: &rep, cancel: &cancel, total_bytes: 4, done_bytes: 0, folder_files: 0, folder_bytes: 0, failed: 0, failures: vec![], links: 0, last_emit: Instant::now(), stage: String::new() };
        let root = base.join("bkp1");
        let (r, _) = copy_browser(&mut c, &root, &plan(vec![file(good.clone(), "Bookmarks"), file(base.join("sumiu"), "Bookmarks.bak")])).ok().unwrap();
        assert_eq!((r.status, r.files, c.failed), ("partial", 1, 1));
        let (r, names) = copy_browser(&mut c, &base.join("bkp2"), &plan(vec![file(base.join("sumiu"), "Bookmarks")])).ok().unwrap();
        assert_eq!((r.status, r.files, names.len()), ("failed", 0, 0));
        std::fs::remove_dir_all(&base).unwrap();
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
