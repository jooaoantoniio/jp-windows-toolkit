//! B4 — Licença e Ativação (parte de ativação), SOMENTE pelos mecanismos oficiais da Microsoft.
//!
//! Três ações, todas com comando e argumentos FIXOS (nada vindo da interface entra neles):
//! - abrir Configurações > Sistema > Ativação (`ms-settings:activation`);
//! - pedir ao Windows a ativação online com a licença que já está no equipamento
//!   (`slmgr.vbs /ato`, o script oficial do Windows). Exige administrador;
//! - mudar a EDIÇÃO do Windows de Home para Pro (`changepk.exe /ProductKey`) com a chave GENÉRICA
//!   de troca de edição que a própria Microsoft publica. Essa chave NÃO é uma licença e NÃO ativa o
//!   Windows: a edição Pro resultante continua exigindo uma licença válida. Só roda em Home (Core).
//!   Exige administrador.
//!
//! O app NUNCA instala a chave do cliente (`/ipk`), nunca usa KMS (`/skms`), nunca baixa nem executa
//! scripts de terceiros e nunca lê ou mostra a chave de produto. O resultado é lido depois pelo B4 (licença).

use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::io::Read;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tauri::AppHandle;

const TIMEOUT: Duration = Duration::from_secs(120);
const MAX_OUTPUT: usize = 600;

/// Argumentos do script oficial de licenciamento: só a ativação online.
const SLMGR_ARGS: [&str; 3] = ["//Nologo", "slmgr.vbs", "/ato"];
/// Página oficial de ativação nas Configurações do Windows.
/// Chave GENÉRICA de troca de edição Home → Pro, publicada pela Microsoft. Não é licença: não ativa nada.
const PRO_EDITION_CHANGE_KEY: &str = "VK7JG-NPHTM-C97JM-9MPGT-3V66T";
const SETTINGS_URI: &str = "ms-settings:activation";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivationAttempt {
    /// Código de saída do script (0 = o script terminou sem erro; o estado real vem da leitura da licença).
    pub exit_code: Option<i32>,
    /// Mensagem curta do Windows (sem chaves), ou vazia.
    pub message: String,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

fn system32() -> Result<PathBuf, OpError> {
    let win = crate::system_drive::read_system_drive()
        .map(|i| i.windows_dir)
        .map_err(|_| op_error("READ_FAILED", "Não foi possível localizar a pasta do Windows.", false))?;
    Ok(PathBuf::from(win).join("System32"))
}

/// Mantém só texto legível: sem caracteres de controle, em uma linha por parágrafo, com limite de tamanho.
pub(crate) fn clean_message(raw: &str) -> String {
    let text: String = raw.chars().map(|c| if c.is_control() && c != '\n' { ' ' } else { c }).collect();
    let joined = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ");
    joined.chars().take(MAX_OUTPUT).collect()
}

/// Abre Configurações > Ativação. Sem argumentos vindos da interface.
#[tauri::command]
pub fn open_activation_settings(app: AppHandle) -> Result<(), OpError> {
    let explorer = PathBuf::from(
        crate::system_drive::read_system_drive()
            .map(|i| i.windows_dir)
            .map_err(|_| op_error("READ_FAILED", "Não foi possível localizar a pasta do Windows.", false))?,
    )
    .join("explorer.exe");
    std::process::Command::new(explorer)
        .arg(SETTINGS_URI)
        .spawn()
        .map_err(|e| op_error("OPEN_FAILED", format!("Não foi possível abrir as Configurações do Windows: {e}"), true))?;
    let _ = emit_log(&app, LogLevel::Info, "[B4] Configurações > Ativação aberta.", Some("ativacao"));
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditionChange {
    /// O assistente de troca de edição do Windows foi iniciado. O resultado só vale depois de reiniciar.
    pub started: bool,
}

/// Só o Windows Home (`Core`) pode ser mudado para Pro por aqui. Devolve (código, mensagem) da recusa.
pub(crate) fn check_upgradable(edition: Option<&str>) -> Result<(), (&'static str, &'static str)> {
    match edition {
        Some("Core") => Ok(()),
        Some("Professional") => Err(("ALREADY_PRO", "Este computador já está com o Windows Pro.")),
        Some(_) => Err(("NOT_SUPPORTED", "A mudança automática só está disponível para o Windows Home padrão. Esta edição (por exemplo, Home Single Language ou uma edição corporativa) deve ser alterada pelas Configurações do Windows.")),
        None => Err(("READ_FAILED", "Não foi possível identificar a edição atual do Windows.")),
    }
}

fn run_activation() -> Result<ActivationAttempt, OpError> {
    use std::process::{Command, Stdio};
    let sys = system32()?;
    let mut cmd = Command::new(sys.join("cscript.exe"));
    // O script é resolvido dentro de System32 (não na pasta atual), como o próprio Windows faz.
    cmd.current_dir(&sys).args(SLMGR_ARGS);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| op_error("RUN_FAILED", format!("Não foi possível iniciar o script de ativação do Windows: {e}"), false))?;
    let mut out = child.stdout.take();
    let mut err = child.stderr.take();
    let out_t = std::thread::spawn(move || {
        let mut b = Vec::new();
        if let Some(s) = out.as_mut() {
            let _ = s.read_to_end(&mut b);
        }
        b
    });
    let err_t = std::thread::spawn(move || {
        let mut b = Vec::new();
        if let Some(s) = err.as_mut() {
            let _ = s.read_to_end(&mut b);
        }
        b
    });
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) if started.elapsed() > TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(op_error("TIMEOUT", "O Windows demorou demais para responder à ativação.", true));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(op_error("RUN_FAILED", format!("Falha ao aguardar a ativação: {e}"), false)),
        }
    };
    let stdout = String::from_utf8_lossy(&out_t.join().unwrap_or_default()).into_owned();
    let stderr = String::from_utf8_lossy(&err_t.join().unwrap_or_default()).into_owned();
    let message = clean_message(&format!("{stdout}\n{stderr}"));
    Ok(ActivationAttempt { exit_code: status.code(), message })
}

/// Pede ao Windows a ativação online com a licença presente (exige administrador).
#[tauri::command]
pub async fn try_online_activation(app: AppHandle) -> Result<ActivationAttempt, OpError> {
    if crate::system::identity::read_privileges().map(|p| !p.is_elevated).unwrap_or(false) {
        return Err(op_error("ELEVATION_REQUIRED", "A ativação exige administrador. Abra o app como administrador e tente novamente.", false));
    }
    let _ = emit_log(&app, LogLevel::Info, "[B4] Pedido de ativação online enviado ao Windows (licença já presente no equipamento).", Some("ativacao"));
    let result = tauri::async_runtime::spawn_blocking(run_activation)
        .await
        .map_err(|e| op_error("RUN_FAILED", format!("Falha ao executar a ativação: {e}"), true))??;
    let _ = emit_log(&app, LogLevel::Info, format!("[B4] Resposta do Windows: {}", if result.message.is_empty() { "(sem mensagem)" } else { &result.message }), Some("ativacao"));
    Ok(result)
}

/// Inicia a troca de edição Home → Pro (exige administrador e Windows Home). Não ativa o Windows.
#[tauri::command]
pub async fn change_edition_to_pro(app: AppHandle) -> Result<EditionChange, OpError> {
    if crate::system::identity::read_privileges().map(|p| !p.is_elevated).unwrap_or(false) {
        return Err(op_error("ELEVATION_REQUIRED", "A troca de edição exige administrador. Abra o app como administrador e tente novamente.", false));
    }
    let edition = crate::system::windows_info::read_windows().ok().and_then(|w| w.edition);
    if let Err((code, message)) = check_upgradable(edition.as_deref()) {
        return Err(op_error(code, message, false));
    }
    let changepk = system32()?.join("changepk.exe");
    std::process::Command::new(changepk)
        .args(["/ProductKey", PRO_EDITION_CHANGE_KEY])
        .spawn()
        .map_err(|e| op_error("RUN_FAILED", format!("Não foi possível iniciar a troca de edição do Windows: {e}"), true))?;
    // A chave genérica não é registrada no console.
    let _ = emit_log(&app, LogLevel::Warning, "[B4] Troca de edição Home → Pro iniciada (chave genérica da Microsoft; NÃO ativa o Windows). O computador pode reiniciar.", Some("ativacao"));
    Ok(EditionChange { started: true })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A única ação do `slmgr` é a ativação online: nenhum argumento que instale chave, use KMS ou altere a licença.
    #[test]
    fn slmgr_so_ativa_online() {
        assert_eq!(SLMGR_ARGS, ["//Nologo", "slmgr.vbs", "/ato"]);
        let fonte = include_str!("mod.rs");
        let codigo = fonte.split("#[cfg(test)]").next().unwrap();
        for proibido in ["/ipk", "/skms", "/upk", "/cpky", "/rilc", "/dli", "/dlv", "/xpr", "/ckms", "powershell", "Invoke-", "DownloadString", "http"] {
            // O próprio texto de documentação cita alguns termos; só o código executável importa.
            let executavel: String = codigo.lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
            assert!(!executavel.contains(proibido), "código contém {proibido}");
        }
    }

    #[test]
    fn so_o_windows_home_pode_ser_mudado_para_pro() {
        assert!(check_upgradable(Some("Core")).is_ok());
        assert_eq!(check_upgradable(Some("Professional")).unwrap_err().0, "ALREADY_PRO");
        for e in ["CoreSingleLanguage", "Enterprise", "Education", "ProfessionalWorkstation", "core", ""] {
            assert_eq!(check_upgradable(Some(e)).unwrap_err().0, "NOT_SUPPORTED", "{e}");
        }
        assert_eq!(check_upgradable(None).unwrap_err().0, "READ_FAILED");
    }

    #[test]
    fn chave_de_troca_e_generica_e_unica() {
        let partes: Vec<&str> = PRO_EDITION_CHANGE_KEY.split('-').collect();
        assert!(partes.len() == 5 && partes.iter().all(|p| p.len() == 5));
        let fonte = include_str!("mod.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("
");
        assert_eq!(codigo.matches("\"changepk.exe\"").count(), 1, "só uma chamada ao changepk");
        assert!(!codigo.contains("\"/ProductKey\", &") && !codigo.contains("format!(\"/ProductKey"), "a chave não pode vir de dado variável");
    }

    #[test]
    fn pagina_de_configuracoes_e_fixa() {
        assert_eq!(SETTINGS_URI, "ms-settings:activation");
    }

    #[test]
    fn mensagem_e_limpa_e_limitada() {
        assert_eq!(clean_message("  Ativando...\r\n\r\nProduto ativado.\u{0}  "), "Ativando... Produto ativado.");
        assert_eq!(clean_message("x".repeat(5000).as_str()).chars().count(), MAX_OUTPUT);
        assert_eq!(clean_message(""), "");
    }
}
