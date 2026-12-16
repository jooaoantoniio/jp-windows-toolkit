//! Limpeza por categoria (usada pela C4 — Limpeza de Sistema, e pelos perfis C2/C3): remove o CONTEÚDO das categorias de limpeza escolhidas na interface.
//!
//! Segurança:
//! - a interface envia só `id`s; os caminhos vêm da lista fixa de `location` (nunca de texto livre);
//! - só o conteúdo é removido: a pasta da categoria em si é mantida;
//! - links simbólicos e junções nunca são seguidos nem removidos;
//! - arquivos em uso ou sem permissão são contados como "não removidos", nunca forçados;
//! - nada fora das pastas fixas é tocado (Documentos, Downloads etc. não estão na lista);
//! - em `logs-antigos` só saem arquivos com mais de 30 dias, e as pastas são mantidas;
//! - a Lixeira (`lixeira`) é esvaziada pela API do Windows, nunca apagando a pasta `$Recycle.Bin`.

use super::{is_reparse_point, location, min_age, old_enough, ALL_IDS};
use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

/// Comandos usados pela C4 (Limpeza de Sistema, Desempenho); a C10 executa só o script.
const OPERATION: &str = "desempenho-limpeza";
const SERVICE: &str = "wuauserv";
/// Quantos arquivos não removidos são detalhados por categoria (o total é sempre contado).
const MAX_SAMPLES: usize = 25;

fn failure_text(reason: &str) -> &'static str {
    match reason {
        "in-use" => "em uso por outro programa",
        "denied" => "sem permissão",
        _ => "erro do Windows",
    }
}

/// Motivo da falha ao remover: 32/33 = em uso por outro programa; 5 = acesso negado.
fn failure_reason(e: &std::io::Error) -> &'static str {
    match e.raw_os_error() {
        Some(32) | Some(33) => "in-use",
        Some(5) => "denied",
        _ if e.kind() == std::io::ErrorKind::PermissionDenied => "denied",
        _ => "other",
    }
}

/// Impede duas limpezas simultâneas e guarda o pedido de cancelamento.
#[derive(Default)]
pub struct CleanupState {
    pub(crate) running: AtomicBool,
    pub(crate) cancel: AtomicBool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryResult {
    pub id: &'static str,
    /// "ok" | "missing" | "admin-required" | "service-error" | "cancelled"
    pub status: &'static str,
    pub freed_bytes: u64,
    pub removed_files: u64,
    /// Arquivos que não puderam ser removidos (em uso ou sem permissão).
    pub failed_files: u64,
    /// Primeiros arquivos não removidos (no máximo `MAX_SAMPLES`), com o motivo.
    pub failed_samples: Vec<FailedFile>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FailedFile {
    /// Caminho relativo à pasta da categoria.
    pub path: String,
    /// "in-use" | "denied" | "other"
    pub reason: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupResult {
    pub finished_at_ms: u64,
    pub cancelled: bool,
    pub categories: Vec<CategoryResult>,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Removal {
    pub bytes: u64,
    pub files: u64,
    pub failed: u64,
    pub samples: Vec<FailedFile>,
    pub cancelled: bool,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Remove o conteúdo de `root`. Com `prefix`, remove só arquivos da própria pasta com esse início de nome.
/// Com `age`, só arquivos mais velhos que isso, e nenhuma pasta é removida.
pub(super) fn remove_contents(root: &Path, prefix: Option<&str>, age: Option<Duration>, cancel: &AtomicBool) -> Removal {
    let mut out = Removal::default();
    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            if cancel.load(Ordering::Relaxed) {
                out.cancelled = true;
                return out;
            }
            let path = entry.path();
            let Ok(md) = std::fs::symlink_metadata(&path) else { continue };
            if is_reparse_point(&md) {
                continue;
            }
            if md.is_dir() {
                if prefix.is_none() {
                    dirs.push(path.clone());
                    stack.push(path);
                }
            } else if md.is_file() {
                if let Some(p) = prefix {
                    if !entry.file_name().to_string_lossy().to_lowercase().starts_with(p) {
                        continue;
                    }
                }
                if !old_enough(&md, age) {
                    continue;
                }
                let mut perms = md.permissions();
                if perms.readonly() {
                    #[allow(clippy::permissions_set_readonly_false)]
                    perms.set_readonly(false);
                    let _ = std::fs::set_permissions(&path, perms);
                }
                match std::fs::remove_file(&path) {
                    Ok(()) => {
                        out.bytes += md.len();
                        out.files += 1;
                    }
                    Err(e) => {
                        out.failed += 1;
                        if out.samples.len() < MAX_SAMPLES {
                            let rel = path.strip_prefix(root).unwrap_or(&path).to_string_lossy().into_owned();
                            out.samples.push(FailedFile { path: rel, reason: failure_reason(&e) });
                        }
                    }
                }
            }
        }
    }
    // Pastas vazias, das mais profundas para as mais rasas (`remove_dir` recusa pasta com conteúdo).
    // Com filtro de idade (logs), as pastas ficam: serviços do Windows gravam nelas.
    for d in dirs.iter().rev().filter(|_| age.is_none()) {
        let _ = std::fs::remove_dir(d);
    }
    out
}

fn sc_path() -> Option<PathBuf> {
    let win = crate::system_drive::read_system_drive().ok()?.windows_dir;
    Some(Path::new(&win).join("System32").join("sc.exe"))
}

fn sc(args: &[&str]) -> Option<String> {
    let mut cmd = Command::new(sc_path()?);
    cmd.args(args).stdin(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().ok()?;
    Some(String::from_utf8_lossy(&out.stdout).to_uppercase())
}

/// Os estados do `sc` (RUNNING, STOPPED…) não são traduzidos, mesmo em Windows em português.
fn service_state(wanted: &str) -> bool {
    sc(&["query", SERVICE]).is_some_and(|o| o.contains(wanted))
}

fn wait_for(wanted: &str) -> bool {
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(30) {
        if service_state(wanted) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    false
}

pub(crate) fn clean_category(id: &'static str, cancel: &AtomicBool) -> CategoryResult {
    let mut r = CategoryResult { id, status: "ok", freed_bytes: 0, removed_files: 0, failed_files: 0, failed_samples: Vec::new() };
    if id == "lixeira" {
        let (bytes, files) = super::recycle::query().unwrap_or((0, 0));
        match super::recycle::empty() {
            Ok(()) => {
                r.freed_bytes = bytes;
                r.removed_files = files;
            }
            Err(m) => {
                r.status = "service-error";
                // Ao menos 1: a amostra abaixo (a mensagem do Windows) conta como falha.
                r.failed_files = files.max(1);
                r.failed_samples.push(FailedFile { path: m, reason: "other" });
            }
        }
        return r;
    }
    let needs_admin = id == "logs-antigos";
    if needs_admin && crate::system::identity::read_privileges().map(|p| !p.is_elevated).unwrap_or(false) {
        r.status = "admin-required";
        return r;
    }
    let Some((path, prefix)) = location(id) else {
        r.status = "missing";
        return r;
    };
    if !path.is_dir() {
        r.status = "missing";
        return r;
    }
    // O cache do Windows Update só pode ser limpo com o serviço parado (exige administrador).
    let mut restart = false;
    if id == "wu-cache" {
        if crate::system::identity::read_privileges().map(|p| !p.is_elevated).unwrap_or(false) {
            r.status = "admin-required";
            return r;
        }
        if service_state("RUNNING") {
            restart = true;
            let _ = sc(&["stop", SERVICE]);
            if !wait_for("STOPPED") {
                r.status = "service-error";
                return r;
            }
        }
    }
    let removed = remove_contents(&path, prefix, min_age(id), cancel);
    if restart {
        let _ = sc(&["start", SERVICE]);
    }
    r.freed_bytes = removed.bytes;
    r.removed_files = removed.files;
    r.failed_files = removed.failed;
    r.failed_samples = removed.samples;
    if removed.cancelled {
        r.status = "cancelled";
    }
    r
}

pub(crate) fn run(app: &AppHandle, ids: &[&'static str], cancel: &AtomicBool) -> CleanupResult {
    let mut categories = Vec::new();
    for &id in ids {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        let _ = emit_log(app, LogLevel::Info, format!("[C4] Limpando: {id}…"), Some(OPERATION));
        let r = clean_category(id, cancel);
        let level = if r.failed_files > 0 || r.status != "ok" { LogLevel::Warning } else { LogLevel::Success };
        let _ = emit_log(
            app,
            level,
            format!("[C4] {id}: {} ({} arquivo(s) removido(s), {} não removido(s), {} byte(s) liberados).", r.status, r.removed_files, r.failed_files, r.freed_bytes),
            Some(OPERATION),
        );
        for f in r.failed_samples.iter().take(5) {
            let _ = emit_log(app, LogLevel::Warning, format!("[C4] {id}: não removido ({}): {}", failure_text(f.reason), f.path), Some(OPERATION));
        }
        categories.push(r);
    }
    CleanupResult {
        finished_at_ms: SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
        cancelled: cancel.load(Ordering::Relaxed),
        categories,
    }
}

/// Mantém só ids da lista fixa, sem repetição e na ordem fixa. Qualquer id desconhecido recusa o pedido.
pub(crate) fn normalize_ids(requested: &[String]) -> Result<Vec<&'static str>, String> {
    if let Some(bad) = requested.iter().find(|r| !ALL_IDS.contains(&r.as_str())) {
        return Err(format!("Categoria de limpeza desconhecida: {bad}"));
    }
    let ids: Vec<&'static str> = ALL_IDS.iter().copied().filter(|id| requested.iter().any(|r| r == id)).collect();
    if ids.is_empty() {
        return Err("Nenhuma categoria foi selecionada.".into());
    }
    Ok(ids)
}

/// Limpa as categorias escolhidas, em uma thread de bloqueio. Uma limpeza por vez.
#[tauri::command]
pub async fn run_cleanup(app: AppHandle, state: tauri::State<'_, CleanupState>, ids: Vec<String>) -> Result<CleanupResult, OpError> {
    let ids = normalize_ids(&ids).map_err(|m| op_error("INVALID_REQUEST", m, false))?;
    if state.running.swap(true, Ordering::SeqCst) {
        return Err(op_error("BUSY", "Já existe uma limpeza em andamento.", true));
    }
    state.cancel.store(false, Ordering::SeqCst);
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = handle.state::<CleanupState>();
        run(&handle, &ids, &state.cancel)
    })
    .await;
    state.running.store(false, Ordering::SeqCst);
    result.map_err(|e| op_error("FAILED", format!("Falha ao executar a limpeza: {e}"), true))
}

/// Pede o cancelamento: a limpeza para entre um arquivo e outro.
#[tauri::command]
pub fn cancel_cleanup(state: tauri::State<'_, CleanupState>) {
    state.cancel.store(true, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tree(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("jp-clean-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(p.join("a").join("b")).unwrap();
        p
    }

    #[test]
    fn remove_o_conteudo_e_mantem_a_pasta() {
        let root = tree("conteudo");
        fs::write(root.join("x.tmp"), [0u8; 30]).unwrap();
        fs::write(root.join("a").join("b").join("y.tmp"), [0u8; 20]).unwrap();
        let r = remove_contents(&root, None, None, &AtomicBool::new(false));
        assert_eq!((r.bytes, r.files, r.failed, r.cancelled), (50, 2, 0, false));
        assert!(root.is_dir());
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0, "pastas vazias também são removidas");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn remove_arquivo_somente_leitura() {
        let root = tree("readonly");
        let f = root.join("ro.tmp");
        fs::write(&f, [0u8; 5]).unwrap();
        let mut p = fs::metadata(&f).unwrap().permissions();
        p.set_readonly(true);
        fs::set_permissions(&f, p).unwrap();
        let r = remove_contents(&root, None, None, &AtomicBool::new(false));
        assert_eq!((r.files, r.failed), (1, 0));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn prefixo_remove_so_os_arquivos_do_prefixo_na_propria_pasta() {
        let root = tree("prefixo");
        fs::write(root.join("thumbcache_32.db"), [0u8; 10]).unwrap();
        fs::write(root.join("iconcache_32.db"), [0u8; 10]).unwrap();
        fs::write(root.join("a").join("thumbcache_x.db"), [0u8; 10]).unwrap();
        let r = remove_contents(&root, Some("thumbcache_"), None, &AtomicBool::new(false));
        assert_eq!((r.bytes, r.files), (10, 1));
        assert!(root.join("iconcache_32.db").exists() && root.join("a").join("thumbcache_x.db").exists());
        let _ = fs::remove_dir_all(&root);
    }

    /// Arquivo aberto sem compartilhamento (como o Word faz com seus logs) não é removido e é detalhado.
    #[cfg(windows)]
    #[test]
    fn arquivo_em_uso_e_listado_com_o_motivo() {
        use std::os::windows::fs::OpenOptionsExt;
        let root = tree("em-uso");
        fs::write(root.join("livre.tmp"), [0u8; 4]).unwrap();
        let locked = root.join("a").join("preso.tmp");
        let _guard = fs::OpenOptions::new().write(true).create(true).share_mode(0).open(&locked).unwrap();
        let r = remove_contents(&root, None, None, &AtomicBool::new(false));
        assert_eq!((r.files, r.failed), (1, 1));
        assert_eq!(r.samples, vec![FailedFile { path: "a\\preso.tmp".into(), reason: "in-use" }]);
        assert!(!root.join("livre.tmp").exists() && locked.exists());
        drop(_guard);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn cancelamento_nao_remove_nada() {
        let root = tree("cancel");
        fs::write(root.join("x.tmp"), [0u8; 30]).unwrap();
        let r = remove_contents(&root, None, None, &AtomicBool::new(true));
        assert!(r.cancelled);
        assert!(root.join("x.tmp").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn nao_remove_o_que_esta_fora_da_pasta() {
        let outside = tree("fora");
        let root = outside.join("a");
        fs::write(outside.join("pessoal.docx"), [0u8; 9]).unwrap();
        remove_contents(&root, None, None, &AtomicBool::new(false));
        assert!(outside.join("pessoal.docx").exists());
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn ids_sao_validados_contra_a_lista_fixa() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert!(normalize_ids(&s(&["documentos"])).is_err());
        assert!(normalize_ids(&s(&["temp-usuario", "C:\\Users"])).is_err());
        assert!(normalize_ids(&[]).is_err());
        assert_eq!(normalize_ids(&s(&["miniaturas", "temp-usuario", "temp-usuario"])).unwrap(), vec!["temp-usuario", "miniaturas"]);
    }
}
