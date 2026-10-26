//! C3 — AnyDesk: baixa o instalador OFICIAL e confere a assinatura digital. Não instala nem executa nada.
//!
//! - O endereço é fixo (`download.anydesk.com`, HTTPS) e o destino é calculado aqui (pasta Downloads do
//!   usuário, subpasta "JP Windows Toolkit"); a interface não envia caminho, endereço nem opção.
//! - O download vai para um arquivo temporário. Só vira `AnyDesk.exe` se a assinatura Authenticode for
//!   válida e o assinante for exatamente "AnyDesk Software GmbH"; caso contrário o arquivo é apagado.
//! - O app nunca executa o instalador, nunca lê, define ou mostra senhas e nunca altera o AnyDesk.

use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager};

const DOWNLOAD_URL: &str = "https://download.anydesk.com/AnyDesk.exe";
const SIGNER: &str = "AnyDesk Software GmbH";
const FOLDER: &str = "JP Windows Toolkit";
const FINAL_NAME: &str = "AnyDesk.exe";
/// Nome temporário com extensão .exe: a verificação de assinatura reconhece o arquivo pelo formato.
const TEMP_NAME: &str = "AnyDesk.download.exe";
const TIMEOUT: Duration = Duration::from_secs(5 * 60);
/// Limites de sanidade do tamanho do instalador (o real tem cerca de 8 MB).
const MIN_BYTES: u64 = 1_000_000;
const MAX_BYTES: u64 = 100_000_000;

/// Script fixo. O destino chega pela variável de ambiente `JP_DEST` (nunca interpolado no texto).
const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$dest = $env:JP_DEST
Invoke-WebRequest -UseBasicParsing -Uri 'https://download.anydesk.com/AnyDesk.exe' -OutFile $dest -TimeoutSec 240
$sig = Get-AuthenticodeSignature -LiteralPath $dest
$subject = $null
if ($sig.SignerCertificate) { $subject = [string]$sig.SignerCertificate.Subject }
$hash = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash
ConvertTo-Json -InputObject ([pscustomobject]@{ status = [string]$sig.Status; subject = $subject; sha256 = $hash; bytes = (Get-Item -LiteralPath $dest).Length }) -Compress
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
"#;

/// Impede dois downloads simultâneos.
#[derive(Default)]
pub struct AnydeskState {
    running: AtomicBool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AnydeskDownload {
    pub path: String,
    pub bytes: u64,
    pub sha256: String,
    pub signer: &'static str,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

fn target_folder() -> Result<PathBuf, OpError> {
    let profile = std::env::var_os("USERPROFILE").filter(|v| !v.is_empty()).ok_or_else(|| op_error("READ_FAILED", "Não foi possível localizar a pasta do usuário.", false))?;
    Ok(PathBuf::from(profile).join("Downloads").join(FOLDER))
}

/// O assinante é aceito só se algum campo CN= ou O= do certificado for EXATAMENTE o nome esperado.
pub(crate) fn subject_has_signer(subject: &str) -> bool {
    subject.split(", ").any(|part| {
        let part = part.trim();
        ["CN=", "O="].iter().any(|key| part.strip_prefix(key).is_some_and(|v| v.trim_matches('"') == SIGNER))
    })
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Verdict {
    pub bytes: u64,
    pub sha256: String,
}

/// Interpreta a resposta do script. Só aceita assinatura "Valid" com o assinante esperado e tamanho plausível.
pub(crate) fn judge(json: &str) -> Result<Verdict, String> {
    let v: Value = serde_json::from_str(json.trim().trim_start_matches('\u{feff}')).map_err(|_| "Resposta inesperada do Windows.".to_string())?;
    let status = v["status"].as_str().unwrap_or("");
    if status != "Valid" {
        return Err(format!("A assinatura digital do arquivo baixado não é válida (situação: {status}). O arquivo foi descartado."));
    }
    if !v["subject"].as_str().is_some_and(subject_has_signer) {
        return Err(format!("O arquivo não foi assinado por \"{SIGNER}\". Ele foi descartado."));
    }
    let bytes = v["bytes"].as_u64().ok_or("Tamanho do arquivo não informado.")?;
    if !(MIN_BYTES..=MAX_BYTES).contains(&bytes) {
        return Err("O tamanho do arquivo baixado é incompatível com o instalador do AnyDesk. Ele foi descartado.".into());
    }
    let sha256 = v["sha256"].as_str().filter(|h| h.len() == 64 && h.chars().all(|c| c.is_ascii_hexdigit())).ok_or("SHA-256 inválido na resposta.")?.to_ascii_uppercase();
    Ok(Verdict { bytes, sha256 })
}

fn download() -> Result<AnydeskDownload, OpError> {
    let folder = target_folder()?;
    std::fs::create_dir_all(&folder).map_err(|e| op_error("WRITE_FAILED", format!("Não foi possível criar a pasta {}: {e}", folder.display()), true))?;
    let temp = folder.join(TEMP_NAME);
    let finalp = folder.join(FINAL_NAME);
    let _ = std::fs::remove_file(&temp);

    let dest = temp.to_string_lossy().into_owned();
    let result = crate::ps::run_powershell(SCRIPT, TIMEOUT, &[("JP_DEST", dest.as_str())]);
    let judged = result.and_then(|out| judge(&out).map_err(|m| op_error("VERIFICATION_FAILED", m, true)));
    match judged {
        Ok(v) => {
            // Substitui só o arquivo que este próprio recurso criou antes.
            let _ = std::fs::remove_file(&finalp);
            std::fs::rename(&temp, &finalp).map_err(|e| {
                let _ = std::fs::remove_file(&temp);
                op_error("WRITE_FAILED", format!("Não foi possível salvar o arquivo: {e}"), true)
            })?;
            Ok(AnydeskDownload { path: finalp.to_string_lossy().into_owned(), bytes: v.bytes, sha256: v.sha256, signer: SIGNER })
        }
        Err(e) => {
            let _ = std::fs::remove_file(&temp);
            Err(e)
        }
    }
}

/// Baixa o instalador oficial do AnyDesk e confere a assinatura. Um download por vez.
#[tauri::command]
pub async fn download_anydesk(app: AppHandle, state: tauri::State<'_, AnydeskState>) -> Result<AnydeskDownload, OpError> {
    if state.running.swap(true, Ordering::SeqCst) {
        return Err(op_error("BUSY", "Já existe um download do AnyDesk em andamento.", true));
    }
    let _ = emit_log(&app, LogLevel::Info, "[C3] Baixando o instalador oficial do AnyDesk (download.anydesk.com)…", Some("anydesk"));
    let result = tauri::async_runtime::spawn_blocking(download).await;
    app.state::<AnydeskState>().running.store(false, Ordering::SeqCst);
    let result = result.map_err(|e| op_error("FAILED", format!("Falha ao baixar o AnyDesk: {e}"), true))?;
    match &result {
        Ok(d) => {
            let _ = emit_log(&app, LogLevel::Success, format!("[C3] Download concluído e assinatura válida ({SIGNER}). Salvo em: {}", d.path), Some("anydesk"));
        }
        Err(e) => {
            let _ = emit_log(&app, LogLevel::Error, format!("[C3] {}", e.message), Some("anydesk"));
        }
    }
    result
}

/// Abre no Explorador a pasta do instalador (a pasta é fixa; a interface não envia caminho).
#[tauri::command]
pub fn open_anydesk_folder(app: AppHandle) -> Result<String, OpError> {
    use tauri_plugin_opener::OpenerExt;
    let folder = target_folder()?;
    if !folder.is_dir() {
        return Err(op_error("NOT_FOUND", "A pasta do instalador ainda não existe. Baixe o AnyDesk primeiro.", true));
    }
    let shown = folder.to_string_lossy().into_owned();
    app.opener().open_path(shown.clone(), None::<&str>).map_err(|e| op_error("OPEN_FAILED", format!("Não foi possível abrir a pasta: {e}"), true))?;
    Ok(shown)
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOOD_SUBJECT: &str = "CN=AnyDesk Software GmbH, O=AnyDesk Software GmbH, L=Stuttgart, S=Baden-Württemberg, C=DE";
    const HASH: &str = "ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789";

    fn json(status: &str, subject: Option<&str>, bytes: u64, hash: &str) -> String {
        serde_json::json!({ "status": status, "subject": subject, "sha256": hash, "bytes": bytes }).to_string()
    }

    #[test]
    fn aceita_assinatura_valida_do_assinante_certo() {
        let v = judge(&json("Valid", Some(GOOD_SUBJECT), 8_553_912, HASH)).unwrap();
        assert_eq!((v.bytes, v.sha256.as_str()), (8_553_912, HASH));
    }

    #[test]
    fn recusa_assinatura_invalida_ou_ausente() {
        for status in ["NotSigned", "HashMismatch", "UnknownError", "NotTrusted", ""] {
            assert!(judge(&json(status, Some(GOOD_SUBJECT), 8_553_912, HASH)).is_err(), "{status}");
        }
    }

    #[test]
    fn recusa_outro_assinante_mesmo_parecido() {
        for subject in [
            "CN=Outra Empresa Ltda, O=Outra Empresa Ltda",
            "CN=AnyDesk Software GmbH Evil, O=AnyDesk Software GmbH Evil",
            "CN=Fake AnyDesk Software GmbH",
            "CN=Evil, O=x AnyDesk Software GmbH",
            "OU=AnyDesk Software GmbH",
            "",
        ] {
            assert!(judge(&json("Valid", Some(subject), 8_553_912, HASH)).is_err(), "{subject}");
        }
        assert!(judge(&json("Valid", None, 8_553_912, HASH)).is_err());
    }

    #[test]
    fn recusa_tamanho_implausivel_e_hash_invalido() {
        assert!(judge(&json("Valid", Some(GOOD_SUBJECT), 10, HASH)).is_err());
        assert!(judge(&json("Valid", Some(GOOD_SUBJECT), 500_000_000, HASH)).is_err());
        assert!(judge(&json("Valid", Some(GOOD_SUBJECT), 8_553_912, "xyz")).is_err());
        assert!(judge("não é json").is_err());
    }

    #[test]
    fn endereco_e_script_sao_fixos() {
        assert!(DOWNLOAD_URL.starts_with("https://download.anydesk.com/"));
        assert!(SCRIPT.contains(DOWNLOAD_URL), "o script baixa do endereço fixo");
        assert_eq!(SCRIPT.matches("Invoke-WebRequest").count(), 1);
        assert!(SCRIPT.contains("$env:JP_DEST"));
        for bad in ["Start-Process", "Invoke-Expression", "iex ", "Out-File", "Remove-Item", "Set-", "New-Item", "& $"] {
            assert!(!SCRIPT.contains(bad), "script contém {bad}");
        }
    }

    #[test]
    fn o_codigo_nunca_executa_o_instalador() {
        let fonte = include_str!("mod.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        assert!(!codigo.contains("Command::new"), "o app não executa o instalador");
        assert!(!codigo.contains("spawn(") || codigo.contains("spawn_blocking"));
    }

    /// Download REAL (usa a internet e grava em Downloads\JP Windows Toolkit; apaga o arquivo no fim):
    /// `cargo test --lib download_real -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn download_real() {
        let d = download().expect("o download oficial deve funcionar e a assinatura deve ser válida");
        println!("{d:#?}");
        let path = std::path::PathBuf::from(&d.path);
        assert!(path.is_file() && path.metadata().unwrap().len() == d.bytes);
        assert!(!path.with_file_name(TEMP_NAME).exists(), "o temporário não pode sobrar");
        let _ = std::fs::remove_file(&path);
    }
}
