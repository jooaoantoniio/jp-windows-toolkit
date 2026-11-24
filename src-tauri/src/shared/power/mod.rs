//! Botão "Reiniciar PC": agenda o reinício do Windows com prazo e permite cancelar.
//!
//! - Usa o `shutdown.exe` do Windows (caminho completo em System32), com argumentos FIXOS: reiniciar (`/r`)
//!   em 30 segundos (`/t 30`) e uma mensagem fixa. Nada vindo da interface entra na linha de comando.
//! - Nunca usa `/f`: os programas abertos recebem o aviso do Windows e podem pedir para salvar o trabalho.
//! - Durante o prazo o técnico pode cancelar (`shutdown /a`). Só é possível desligar/reiniciar este
//!   computador (nenhum `/m` para máquinas remotas, nenhum `/s`, `/p` ou `/h`).

use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::path::PathBuf;
use std::time::Duration;
use tauri::AppHandle;

/// Prazo, em segundos, entre a confirmação e o reinício.
pub(crate) const DELAY_SECONDS: u32 = 30;
const COMMENT: &str = "JP Windows Toolkit: reinício solicitado pelo técnico. Salve o seu trabalho.";
/// `ERROR_SHUTDOWN_IS_SCHEDULED`: já existe um reinício agendado.
const ALREADY_SCHEDULED: i32 = 1190;
/// `ERROR_NO_SHUTDOWN_IN_PROGRESS`: não há reinício para cancelar.
const NOTHING_TO_CANCEL: i32 = 1116;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RestartScheduled {
    pub seconds: u32,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Argumentos fixos para agendar o reinício.
pub(crate) fn restart_args() -> Vec<String> {
    vec!["/r".into(), "/t".into(), DELAY_SECONDS.to_string(), "/c".into(), COMMENT.into()]
}

/// Argumentos fixos para cancelar o reinício agendado.
pub(crate) fn cancel_args() -> Vec<String> {
    vec!["/a".into()]
}

/// Executa o `shutdown.exe` e devolve o código de saída.
fn run_shutdown(args: &[String]) -> Result<i32, OpError> {
    use std::process::{Command, Stdio};
    let win_dir = crate::system_drive::read_system_drive()
        .map(|i| i.windows_dir)
        .map_err(|_| op_error("READ_FAILED", "Não foi possível localizar a pasta do Windows.", false))?;
    let exe = PathBuf::from(win_dir).join("System32").join("shutdown.exe");
    let mut cmd = Command::new(exe);
    cmd.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|e| op_error("RUN_FAILED", format!("Não foi possível iniciar o shutdown do Windows: {e}"), false))?;
    let started = std::time::Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(s)) => return Ok(s.code().unwrap_or(-1)),
            Ok(None) if started.elapsed() > Duration::from_secs(15) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(op_error("TIMEOUT", "O Windows demorou demais para responder.", true));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(op_error("RUN_FAILED", format!("Falha ao aguardar o shutdown: {e}"), false)),
        }
    }
}

/// Agenda o reinício do computador em 30 segundos (cancelável).
#[tauri::command]
pub async fn restart_pc(app: AppHandle) -> Result<RestartScheduled, OpError> {
    let code = tauri::async_runtime::spawn_blocking(|| run_shutdown(&restart_args())).await.map_err(|e| op_error("FAILED", format!("Falha ao agendar o reinício: {e}"), true))??;
    match code {
        0 => {
            let _ = emit_log(&app, LogLevel::Warning, format!("[Sistema] Reinício do computador agendado para daqui a {DELAY_SECONDS} segundos."), Some("reiniciar"));
            Ok(RestartScheduled { seconds: DELAY_SECONDS })
        }
        ALREADY_SCHEDULED => Err(op_error("ALREADY_SCHEDULED", "Já existe um reinício agendado. Cancele-o antes de agendar outro.", true)),
        5 => Err(op_error("ACCESS_DENIED", "O Windows negou o pedido de reinício (sem permissão).", false)),
        other => Err(op_error("FAILED", format!("O Windows não agendou o reinício (código {other})."), true)),
    }
}

/// Cancela o reinício agendado.
#[tauri::command]
pub async fn cancel_restart(app: AppHandle) -> Result<(), OpError> {
    let code = tauri::async_runtime::spawn_blocking(|| run_shutdown(&cancel_args())).await.map_err(|e| op_error("FAILED", format!("Falha ao cancelar o reinício: {e}"), true))??;
    match code {
        0 => {
            let _ = emit_log(&app, LogLevel::Info, "[Sistema] Reinício cancelado.", Some("reiniciar"));
            Ok(())
        }
        NOTHING_TO_CANCEL => Err(op_error("NOTHING_TO_CANCEL", "Não há nenhum reinício agendado para cancelar (ele pode já ter começado).", true)),
        other => Err(op_error("FAILED", format!("O Windows não cancelou o reinício (código {other})."), true)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reinicio_com_argumentos_fixos_sem_forcar_nada() {
        let a = restart_args();
        assert_eq!(a[..4], ["/r", "/t", "30", "/c"]);
        assert_eq!(a.len(), 5);
        for bad in ["/f", "/s", "/p", "/h", "/m", "/g", "/i", "/o", "/hybrid"] {
            assert!(!a.iter().any(|x| x.eq_ignore_ascii_case(bad)), "argumento proibido {bad}");
        }
        assert_eq!(cancel_args(), ["/a"]);
    }

    #[test]
    fn prazo_permite_cancelar() {
        assert!((10..=120).contains(&DELAY_SECONDS), "prazo curto demais não deixa cancelar; longo demais atrapalha");
    }

    #[test]
    fn so_o_shutdown_do_windows_e_nada_vem_da_interface() {
        let fonte = include_str!("mod.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        assert_eq!(codigo.matches("Command::new").count(), 1);
        assert!(codigo.contains("\"shutdown.exe\""));
        assert!(!/* sem shell */ codigo.contains("cmd.exe") && !codigo.contains("powershell"));
        assert!(codigo.contains("fn restart_pc(app: AppHandle)") && codigo.contains("fn cancel_restart(app: AppHandle)"), "os comandos não recebem dados da interface");
    }
}
