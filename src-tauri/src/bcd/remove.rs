//! A3 — Remoção de UMA entrada do BCD, com todas as proteções e cópia de segurança obrigatória.
//!
//! Fluxo (qualquer falha interrompe antes de apagar):
//! 1. a interface envia só o identificador (GUID) da entrada; o backend o valida pelo formato;
//! 2. exige administrador e RELÊ o BCD agora: a entrada tem de existir e continuar "removível" pelas
//!    proteções de `protect.rs` (a decisão nunca vem da interface);
//! 3. faz a cópia de segurança do BCD inteiro com `bcdedit /export` e só continua se o arquivo existir e
//!    não estiver vazio;
//! 4. remove só essa entrada com `bcdedit /delete {id}` (sem `/f`: entradas padrão do Windows não
//!    seriam removidas de qualquer forma);
//! 5. relê o BCD e confere que a entrada sumiu e que nenhuma outra foi afetada.
//!
//! O app usa o `bcdedit.exe` do Windows (caminho completo em System32), com argumentos separados.
//! Para desfazer: `bcdedit /import "<arquivo da cópia>"` em um prompt de administrador.

use super::parse::normalize_guid;
use super::{read_all, BcdReport};
use crate::drivers::parse::stamped_name;
use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const TIMEOUT: Duration = Duration::from_secs(60);

/// Impede duas remoções simultâneas.
#[derive(Default)]
pub struct BcdState {
    running: AtomicBool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoveResult {
    pub removed_id: String,
    pub description: String,
    /// Cópia de segurança do BCD feita antes da remoção.
    pub backup_path: String,
    /// Quantas entradas restam no BCD.
    pub remaining_entries: u32,
    /// Aviso quando a conferência final achou algo inesperado.
    pub warning: Option<String>,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Entrada escolhida para remoção, já aprovada pelas proteções.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Approved {
    pub id: String,
    pub description: String,
}

/// Decide, SÓ com o BCD relido, se a entrada pode ser removida. Devolve (código, mensagem) da recusa.
pub(crate) fn approve(report: &BcdReport, id: &str) -> Result<Approved, (&'static str, String)> {
    let id = normalize_guid(id).ok_or(("INVALID_REQUEST", "Identificador de entrada inválido.".to_string()))?;
    match report.status {
        "ok" => {}
        "needsAdmin" => return Err(("ELEVATION_REQUIRED", "A remoção exige administrador. Abra o app como administrador e tente novamente.".into())),
        _ => return Err(("READ_FAILED", report.detail.clone().unwrap_or_else(|| "Não foi possível ler o BCD para conferir a entrada.".into()))),
    }
    let entry = report.entries.iter().find(|e| e.id == id).ok_or(("NOT_FOUND", "A entrada não existe mais no BCD. Recarregue a lista.".to_string()))?;
    if !entry.removable {
        let why = if entry.protections.is_empty() { "motivo não informado".to_string() } else { entry.protections.join(" ") };
        return Err(("PROTECTED", format!("Esta entrada é protegida e não pode ser removida: {why}")));
    }
    let description = entry.description.clone().ok_or(("PROTECTED", "Sem descrição: a entrada não pode ser identificada com segurança.".to_string()))?;
    Ok(Approved { id, description })
}

/// Conferência final: a entrada removida sumiu e todas as outras continuam. Devolve o aviso, se houver.
pub(crate) fn verify_after(before: &BcdReport, after: &BcdReport, removed: &str) -> Option<String> {
    if after.status != "ok" {
        return Some("Não foi possível reler o BCD para confirmar a remoção.".into());
    }
    let ids = |r: &BcdReport| r.entries.iter().map(|e| e.id.clone()).collect::<BTreeSet<_>>();
    let (b, a) = (ids(before), ids(after));
    if a.contains(removed) {
        return Some("A entrada ainda aparece no BCD depois do comando de remoção.".into());
    }
    let expected: BTreeSet<String> = b.into_iter().filter(|i| i != removed).collect();
    if a != expected {
        return Some("A lista de entradas mudou além da entrada removida. Use a cópia de segurança do BCD se algo estiver errado.".into());
    }
    None
}

fn bcdedit_path() -> Result<PathBuf, OpError> {
    let win = crate::system_drive::read_system_drive()
        .map(|i| i.windows_dir)
        .map_err(|_| op_error("READ_FAILED", "Não foi possível localizar a pasta do Windows.", false))?;
    Ok(PathBuf::from(win).join("System32").join("bcdedit.exe"))
}

/// Executa o `bcdedit.exe` e devolve o código de saída.
fn run_bcdedit(args: &[std::ffi::OsString]) -> Result<i32, OpError> {
    use std::process::{Command, Stdio};
    let mut cmd = Command::new(bcdedit_path()?);
    cmd.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|e| op_error("RUN_FAILED", format!("Não foi possível iniciar o bcdedit do Windows: {e}"), false))?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(s)) => return Ok(s.code().unwrap_or(-1)),
            Ok(None) if started.elapsed() > TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(op_error("TIMEOUT", "O bcdedit demorou demais e foi interrompido.", true));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(op_error("RUN_FAILED", format!("Falha ao aguardar o bcdedit: {e}"), false)),
        }
    }
}

/// Argumentos fixos da cópia de segurança: `/export <arquivo>`.
pub(crate) fn export_args(file: &std::path::Path) -> Vec<std::ffi::OsString> {
    vec!["/export".into(), file.as_os_str().to_owned()]
}

/// Argumentos fixos da remoção: `/delete {id}` (o id já foi validado como GUID).
pub(crate) fn delete_args(id: &str) -> Vec<std::ffi::OsString> {
    vec!["/delete".into(), id.into()]
}

fn backup_file() -> Result<PathBuf, OpError> {
    let dir = crate::installer_download::target_folder()?.join("Backup BCD");
    std::fs::create_dir_all(&dir).map_err(|e| op_error("BACKUP_FAILED", format!("Não foi possível criar a pasta da cópia de segurança ({}): {e}", dir.display()), true))?;
    let computer = crate::system::identity::read_computer_name().ok();
    Ok(dir.join(format!("{}.bcd", stamped_name("BCD", computer.as_deref(), crate::drivers::win::local_time()))))
}

fn remove(id: &str) -> Result<RemoveResult, OpError> {
    if crate::system::identity::read_privileges().map(|p| !p.is_elevated).unwrap_or(false) {
        return Err(op_error("ELEVATION_REQUIRED", "A remoção exige administrador. Abra o app como administrador e tente novamente.", false));
    }
    // 1. Releitura e proteções: a decisão é sempre do backend.
    let before = read_all();
    let approved = approve(&before, id).map_err(|(code, msg)| op_error(code, msg, code != "INVALID_REQUEST"))?;

    // 2. Cópia de segurança obrigatória: sem ela, nada é apagado.
    let backup = backup_file()?;
    match run_bcdedit(&export_args(&backup))? {
        0 => {}
        code => return Err(op_error("BACKUP_FAILED", format!("O bcdedit não conseguiu fazer a cópia de segurança do BCD (código {code}). Nada foi removido."), true)),
    }
    if !std::fs::metadata(&backup).map(|m| m.is_file() && m.len() > 0).unwrap_or(false) {
        return Err(op_error("BACKUP_FAILED", "A cópia de segurança do BCD não foi criada. Nada foi removido.", true));
    }

    // 3. Remoção da única entrada aprovada.
    match run_bcdedit(&delete_args(&approved.id))? {
        0 => {}
        code => {
            return Err(op_error("DELETE_FAILED", format!("O bcdedit não removeu a entrada (código {code}). A cópia de segurança está em {}.", backup.display()), true));
        }
    }

    // 4. Conferência final.
    let after = read_all();
    let warning = verify_after(&before, &after, &approved.id);
    Ok(RemoveResult {
        removed_id: approved.id,
        description: approved.description,
        backup_path: backup.to_string_lossy().into_owned(),
        remaining_entries: after.entries.len() as u32,
        warning,
    })
}

/// Remove UMA entrada do BCD (exige administrador, proteções reaplicadas e cópia de segurança prévia).
#[tauri::command]
pub async fn remove_boot_entry(app: AppHandle, state: tauri::State<'_, BcdState>, id: String) -> Result<RemoveResult, OpError> {
    if state.running.swap(true, Ordering::SeqCst) {
        return Err(op_error("BUSY", "Já existe uma remoção em andamento.", true));
    }
    let _ = emit_log(&app, LogLevel::Warning, format!("[A3] Remoção da entrada {id} do BCD iniciada (com cópia de segurança prévia)."), Some("remover-boot"));
    let result = tauri::async_runtime::spawn_blocking(move || remove(&id)).await;
    app.state::<BcdState>().running.store(false, Ordering::SeqCst);
    let result = result.map_err(|e| op_error("FAILED", format!("Falha ao remover a entrada: {e}"), true))?;
    match &result {
        Ok(r) => {
            let level = if r.warning.is_some() { LogLevel::Warning } else { LogLevel::Success };
            let _ = emit_log(&app, level, format!("[A3] Entrada \"{}\" ({}) removida. Cópia de segurança do BCD: {}{}", r.description, r.removed_id, r.backup_path, r.warning.as_ref().map(|w| format!(" Aviso: {w}")).unwrap_or_default()), Some("remover-boot"));
        }
        Err(e) => {
            let _ = emit_log(&app, LogLevel::Error, format!("[A3] {}", e.message), Some("remover-boot"));
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::super::parse::BootEntry;
    use super::*;

    const ID: &str = "{11111111-2222-4333-8444-555555555555}";
    const OTHER: &str = "{99999999-2222-4333-8444-555555555555}";

    fn entry(id: &str, removable: bool, protections: &[&str], description: Option<&str>) -> BootEntry {
        BootEntry {
            id: id.to_string(),
            alias: None,
            description: description.map(str::to_string),
            kind: "osloader",
            kind_label: "Carregador do Windows".into(),
            object_type: Some(0x1020_0003),
            path: None,
            system_root: None,
            is_default: false,
            menu_position: None,
            firmware_position: None,
            in_tools_menu: false,
            is_current: false,
            removable,
            protections: protections.iter().map(|s| s.to_string()).collect(),
            role: None,
        }
    }

    fn report(status: &'static str, entries: Vec<BootEntry>) -> BcdReport {
        BcdReport { read_at_ms: 0, status, detail: None, error_code: None, elevated: Some(true), firmware: Some("UEFI"), current_id: None, current_found: true, default_id: None, timeout_seconds: None, entries, hidden_objects: 0 }
    }

    #[test]
    fn so_remove_entrada_aprovada_pelas_protecoes() {
        let r = report("ok", vec![entry(ID, true, &[], Some("Teste JP")), entry(OTHER, false, &["É a entrada do Windows em execução."], Some("Windows 11"))]);
        assert_eq!(approve(&r, ID).unwrap(), Approved { id: ID.into(), description: "Teste JP".into() });
        let e = approve(&r, OTHER).unwrap_err();
        assert_eq!(e.0, "PROTECTED");
        assert!(e.1.contains("em execução"), "o motivo da proteção aparece na mensagem");
    }

    #[test]
    fn id_maiusculo_e_normalizado_e_id_invalido_e_recusado() {
        let r = report("ok", vec![entry(ID, true, &[], Some("Teste"))]);
        assert!(approve(&r, &ID.to_ascii_uppercase().replace("{", "{").to_string()).is_ok());
        for bad in ["", "{bootmgr}", "11111111-2222-4333-8444-555555555555", "{1111}", "{11111111-2222-4333-8444-55555555555g}", "{11111111-2222-4333-8444-555555555555} /f", "../x"] {
            assert_eq!(approve(&r, bad).unwrap_err().0, "INVALID_REQUEST", "{bad}");
        }
    }

    #[test]
    fn entrada_inexistente_ou_leitura_ruim_recusa() {
        let r = report("ok", vec![entry(ID, true, &[], Some("Teste"))]);
        assert_eq!(approve(&r, OTHER).unwrap_err().0, "NOT_FOUND");
        assert_eq!(approve(&report("needsAdmin", vec![]), ID).unwrap_err().0, "ELEVATION_REQUIRED");
        assert_eq!(approve(&report("error", vec![]), ID).unwrap_err().0, "READ_FAILED");
        assert_eq!(approve(&report("unsupported", vec![]), ID).unwrap_err().0, "READ_FAILED");
    }

    #[test]
    fn entrada_sem_descricao_nunca_e_removida() {
        let r = report("ok", vec![entry(ID, true, &[], None)]);
        assert_eq!(approve(&r, ID).unwrap_err().0, "PROTECTED");
    }

    #[test]
    fn conferencia_final_detecta_o_que_sobrou_ou_mudou() {
        let before = report("ok", vec![entry(ID, true, &[], Some("a")), entry(OTHER, false, &["x"], Some("b"))]);
        let good = report("ok", vec![entry(OTHER, false, &["x"], Some("b"))]);
        assert_eq!(verify_after(&before, &good, ID), None);
        assert!(verify_after(&before, &before, ID).unwrap().contains("ainda aparece"));
        assert!(verify_after(&before, &report("ok", vec![]), ID).unwrap().contains("mudou além"));
        assert!(verify_after(&before, &report("error", vec![]), ID).unwrap().contains("reler"));
    }

    #[test]
    fn argumentos_do_bcdedit_sao_fixos_e_sem_forcar() {
        let d: Vec<String> = delete_args(ID).iter().map(|s| s.to_string_lossy().into_owned()).collect();
        assert_eq!(d, ["/delete", ID]);
        let e: Vec<String> = export_args(std::path::Path::new("C:\\x\\b.bcd")).iter().map(|s| s.to_string_lossy().into_owned()).collect();
        assert_eq!(e, ["/export", "C:\\x\\b.bcd"]);
    }

    #[test]
    fn o_codigo_so_apaga_com_backup_e_nunca_forca() {
        let fonte = include_str!("remove.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        assert_eq!(codigo.matches("Command::new").count(), 1, "só o bcdedit");
        assert!(codigo.contains("\"bcdedit.exe\""));
        for bad in ["\"/f\"", "/cleanup", "/deletevalue", "/set", "/default", "/bootsequence", "/displayorder", "/import", "powershell", "cmd.exe", "remove_dir", "remove_file"] {
            assert!(!codigo.contains(bad), "código contém {bad}");
        }
        // Ordem: aprovar → backup → apagar → conferir.
        let (a, b, c, d) = (codigo.find("approve(&before"), codigo.find("run_bcdedit(&export_args"), codigo.find("run_bcdedit(&delete_args"), codigo.find("verify_after(&before"));
        assert!(a < b && b < c && c < d && a.is_some() && d.is_some(), "a ordem do fluxo foi alterada");
        assert!(codigo.contains("ELEVATION_REQUIRED") && codigo.contains("BACKUP_FAILED"));
    }
}
