//! Download de instaladores OFICIAIS com conferência de assinatura digital (comum ao AnyDesk, B10, e ao CCleaner, A7).
//!
//! - O endereço, o assinante esperado e o destino vêm de uma `Spec` fixa no backend; a interface não envia
//!   endereço, caminho nem opção.
//! - O download vai para um arquivo temporário. Só vira o arquivo final se a assinatura Authenticode for válida
//!   e o assinante for EXATAMENTE um dos esperados; caso contrário o arquivo é apagado.
//! - Este módulo nunca executa o arquivo baixado.

use crate::drivers::OpError;
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

/// Pasta (dentro de Downloads) onde os instaladores baixados pelo app ficam.
const FOLDER: &str = "JP Windows Toolkit";

/// Script fixo. Endereço e destino chegam por variáveis de ambiente (`JP_URL`, `JP_DEST`), nunca interpolados no texto.
const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$dest = $env:JP_DEST
Invoke-WebRequest -UseBasicParsing -Uri $env:JP_URL -OutFile $dest -TimeoutSec 600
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

/// O que baixar, de onde e de quem esperar a assinatura.
pub(crate) struct Spec {
    pub url: &'static str,
    /// Assinantes aceitos (nome exato do certificado).
    pub signers: &'static [&'static str],
    pub final_name: &'static str,
    /// Nome temporário com extensão .exe: a verificação de assinatura reconhece o arquivo pelo formato.
    pub temp_name: &'static str,
    /// Limites de sanidade do tamanho do instalador.
    pub min_bytes: u64,
    pub max_bytes: u64,
    pub timeout: Duration,
}

/// Impede dois downloads simultâneos (compartilhado por todos os instaladores).
#[derive(Default)]
pub struct DownloadState {
    pub(crate) running: AtomicBool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Downloaded {
    pub path: String,
    pub bytes: u64,
    /// SHA-256 em maiúsculas.
    pub sha256: String,
    /// Assinante digital confirmado.
    pub signer: &'static str,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Pasta fixa dos instaladores: `<perfil>\Downloads\JP Windows Toolkit`.
pub(crate) fn target_folder() -> Result<PathBuf, OpError> {
    let profile = std::env::var_os("USERPROFILE").filter(|v| !v.is_empty()).ok_or_else(|| op_error("READ_FAILED", "Não foi possível localizar a pasta do usuário.", false))?;
    Ok(PathBuf::from(profile).join("Downloads").join(FOLDER))
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Verdict {
    pub bytes: u64,
    pub sha256: String,
    pub signer: &'static str,
}

/// Interpreta a resposta do script. Só aceita assinatura "Valid" de um assinante esperado e tamanho plausível.
pub(crate) fn judge(json: &str, spec: &Spec) -> Result<Verdict, String> {
    let v: Value = serde_json::from_str(json.trim().trim_start_matches('\u{feff}')).map_err(|_| "Resposta inesperada do Windows.".to_string())?;
    let status = v["status"].as_str().unwrap_or("");
    if status != "Valid" {
        return Err(format!("A assinatura digital do arquivo baixado não é válida (situação: {status}). O arquivo foi descartado."));
    }
    let subject = v["subject"].as_str().unwrap_or("");
    let Some(signer) = spec.signers.iter().copied().find(|s| crate::ps::subject_has_signer(subject, s)) else {
        return Err(format!("O arquivo não foi assinado por \"{}\". Ele foi descartado.", spec.signers.join("\" nem \"")));
    };
    let bytes = v["bytes"].as_u64().ok_or("Tamanho do arquivo não informado.")?;
    if !(spec.min_bytes..=spec.max_bytes).contains(&bytes) {
        return Err("O tamanho do arquivo baixado é incompatível com o instalador esperado. Ele foi descartado.".into());
    }
    let sha256 = v["sha256"].as_str().filter(|h| h.len() == 64 && h.chars().all(|c| c.is_ascii_hexdigit())).ok_or("SHA-256 inválido na resposta.")?.to_ascii_uppercase();
    Ok(Verdict { bytes, sha256, signer })
}

/// Baixa, confere a assinatura e só então guarda o arquivo final. Qualquer falha apaga o temporário.
pub(crate) fn download(spec: &Spec) -> Result<Downloaded, OpError> {
    let folder = target_folder()?;
    std::fs::create_dir_all(&folder).map_err(|e| op_error("WRITE_FAILED", format!("Não foi possível criar a pasta {}: {e}", folder.display()), true))?;
    let temp = folder.join(spec.temp_name);
    let finalp = folder.join(spec.final_name);
    let _ = std::fs::remove_file(&temp);

    let dest = temp.to_string_lossy().into_owned();
    let result = crate::ps::run_powershell(SCRIPT, spec.timeout, &[("JP_URL", spec.url), ("JP_DEST", dest.as_str())]);
    let judged = result.and_then(|out| judge(&out, spec).map_err(|m| op_error("VERIFICATION_FAILED", m, true)));
    match judged {
        Ok(v) => {
            // Substitui só o arquivo que este próprio recurso criou antes.
            let _ = std::fs::remove_file(&finalp);
            std::fs::rename(&temp, &finalp).map_err(|e| {
                let _ = std::fs::remove_file(&temp);
                op_error("WRITE_FAILED", format!("Não foi possível salvar o arquivo: {e}"), true)
            })?;
            Ok(Downloaded { path: finalp.to_string_lossy().into_owned(), bytes: v.bytes, sha256: v.sha256, signer: v.signer })
        }
        Err(e) => {
            let _ = std::fs::remove_file(&temp);
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPEC: Spec = Spec {
        url: "https://exemplo.com/instalador.exe",
        signers: &["AnyDesk Software GmbH", "Outro Fabricante"],
        final_name: "x.exe",
        temp_name: "x.download.exe",
        min_bytes: 1_000_000,
        max_bytes: 100_000_000,
        timeout: Duration::from_secs(1),
    };
    const GOOD_SUBJECT: &str = "CN=AnyDesk Software GmbH, O=AnyDesk Software GmbH, L=Stuttgart, S=Baden-Württemberg, C=DE";
    const HASH: &str = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";

    fn json(status: &str, subject: Option<&str>, bytes: u64, hash: &str) -> String {
        serde_json::json!({ "status": status, "subject": subject, "sha256": hash, "bytes": bytes }).to_string()
    }

    #[test]
    fn aceita_assinatura_valida_de_um_assinante_esperado() {
        let v = judge(&json("Valid", Some(GOOD_SUBJECT), 8_553_912, HASH), &SPEC).unwrap();
        assert_eq!((v.bytes, v.signer, v.sha256.as_str()), (8_553_912, "AnyDesk Software GmbH", HASH.to_ascii_uppercase().as_str()));
        assert_eq!(judge(&json("Valid", Some("CN=Outro Fabricante"), 8_553_912, HASH), &SPEC).unwrap().signer, "Outro Fabricante");
    }

    #[test]
    fn recusa_assinatura_invalida_ou_ausente() {
        for status in ["NotSigned", "HashMismatch", "UnknownError", "NotTrusted", ""] {
            assert!(judge(&json(status, Some(GOOD_SUBJECT), 8_553_912, HASH), &SPEC).is_err(), "{status}");
        }
    }

    #[test]
    fn recusa_outro_assinante_mesmo_parecido() {
        for subject in ["CN=Outra Empresa Ltda", "CN=AnyDesk Software GmbH Evil", "CN=Fake AnyDesk Software GmbH", "CN=Evil, O=x AnyDesk Software GmbH", "OU=AnyDesk Software GmbH", ""] {
            assert!(judge(&json("Valid", Some(subject), 8_553_912, HASH), &SPEC).is_err(), "{subject}");
        }
        assert!(judge(&json("Valid", None, 8_553_912, HASH), &SPEC).is_err());
    }

    #[test]
    fn recusa_tamanho_implausivel_e_hash_invalido() {
        assert!(judge(&json("Valid", Some(GOOD_SUBJECT), 10, HASH), &SPEC).is_err());
        assert!(judge(&json("Valid", Some(GOOD_SUBJECT), 500_000_000, HASH), &SPEC).is_err());
        assert!(judge(&json("Valid", Some(GOOD_SUBJECT), 8_553_912, "xyz"), &SPEC).is_err());
        assert!(judge("não é json", &SPEC).is_err());
    }

    #[test]
    fn o_script_e_fixo_e_nunca_executa_o_arquivo() {
        assert_eq!(SCRIPT.matches("Invoke-WebRequest").count(), 1);
        assert!(SCRIPT.contains("$env:JP_URL") && SCRIPT.contains("$env:JP_DEST"));
        assert!(!SCRIPT.contains("http"), "o endereço nunca fica no texto do script");
        for bad in ["Start-Process", "Invoke-Expression", "iex ", "Out-File", "Remove-Item", "Set-", "New-Item", "& $"] {
            assert!(!SCRIPT.contains(bad), "script contém {bad}");
        }
    }

    #[test]
    fn o_modulo_nunca_executa_o_instalador() {
        let fonte = include_str!("installer_download.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        assert!(!codigo.contains("Command::new"), "o app não executa o instalador");
    }
}
