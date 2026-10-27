//! Execução de UM script fixo do PowerShell do Windows, sem janela e com limite de tempo.
//!
//! O script nunca recebe dados por interpolação: valores variáveis chegam por variáveis de ambiente
//! (`envs`), calculadas pelo próprio backend. O caminho do PowerShell é o completo, em System32.

use crate::bitlocker::parse::{clean_stderr, encode_command};
use crate::drivers::OpError;
use std::io::Read;
use std::time::{Duration, Instant};

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

fn read_all<R: Read + Send + 'static>(stream: Option<R>) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut s) = stream {
            let _ = s.read_to_end(&mut buf);
        }
        buf
    })
}

/// Executa `script` e devolve o que ele escreveu na saída padrão. Falha com `TIMEOUT` ao estourar o limite.
pub(crate) fn run_powershell(script: &str, timeout: Duration, envs: &[(&str, &str)]) -> Result<String, OpError> {
    use std::process::{Command, Stdio};
    let win_dir = crate::system_drive::read_system_drive()
        .map(|i| i.windows_dir)
        .map_err(|_| op_error("READ_FAILED", "Não foi possível localizar a pasta do Windows.", false))?;
    let powershell = std::path::Path::new(&win_dir).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe");
    let mut cmd = Command::new(&powershell);
    cmd.args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &encode_command(script)]);
    for (k, v) in envs {
        cmd.env(k, v);
    }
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
        .map_err(|e| op_error("READ_FAILED", format!("Não foi possível iniciar o PowerShell do Windows: {e}"), false))?;
    let out_t = read_all(child.stdout.take());
    let err_t = read_all(child.stderr.take());
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(op_error("TIMEOUT", "A operação demorou demais e foi interrompida.", true));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(op_error("READ_FAILED", format!("Falha ao aguardar o PowerShell: {e}"), false)),
        }
    };
    let stdout = String::from_utf8_lossy(&out_t.join().unwrap_or_default()).into_owned();
    let stderr = clean_stderr(&String::from_utf8_lossy(&err_t.join().unwrap_or_default()));
    if !status.success() {
        let detail: String = stderr.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(300).collect();
        return Err(op_error("DOWNLOAD_FAILED", format!("O Windows não conseguiu concluir a operação. {detail}"), true));
    }
    Ok(stdout)
}

/// O assinante é aceito só se algum campo CN= ou O= do certificado for EXATAMENTE o nome esperado
/// (evita nomes parecidos, como "Fake <nome>" ou "<nome> Evil").
pub(crate) fn subject_has_signer(subject: &str, signer: &str) -> bool {
    subject.split(", ").any(|part| {
        let part = part.trim();
        ["CN=", "O="].iter().any(|key| part.strip_prefix(key).is_some_and(|v| v.trim_matches('"') == signer))
    })
}

/// Script fixo que lê a assinatura digital e a versão de UM arquivo. O arquivo chega pela variável de
/// ambiente `JP_FILE` (nunca interpolado no texto). Somente leitura.
const SIGNATURE_SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
$f = $env:JP_FILE
$sig = Get-AuthenticodeSignature -LiteralPath $f
$subject = $null
if ($sig.SignerCertificate) { $subject = [string]$sig.SignerCertificate.Subject }
$ver = (Get-Item -LiteralPath $f).VersionInfo.FileVersion
ConvertTo-Json -InputObject ([pscustomobject]@{ status = [string]$sig.Status; subject = $subject; version = $ver }) -Compress
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
"#;

/// Resultado da conferência da assinatura de um arquivo.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct SignatureVerdict {
    pub trusted: bool,
    pub version: Option<String>,
    pub reason: Option<String>,
}

/// Interpreta a resposta do script: só "Valid" com UM dos assinantes esperados é confiável.
pub(crate) fn judge_signature(json: &str, signers: &[&str]) -> SignatureVerdict {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(json.trim().trim_start_matches('﻿')) else {
        return SignatureVerdict { trusted: false, version: None, reason: Some("Não foi possível conferir a assinatura do arquivo.".into()) };
    };
    let version = v["version"].as_str().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let status = v["status"].as_str().unwrap_or("");
    if status != "Valid" {
        return SignatureVerdict { trusted: false, version, reason: Some(format!("A assinatura digital do arquivo não é válida (situação: {status}).")) };
    }
    if !v["subject"].as_str().is_some_and(|s| signers.iter().any(|signer| subject_has_signer(s, signer))) {
        return SignatureVerdict { trusted: false, version, reason: Some(format!("O arquivo não foi assinado por \"{}\", o autor do programa.", signers.join("\" nem \""))) };
    }
    SignatureVerdict { trusted: true, version, reason: None }
}

/// Confere a assinatura digital de um arquivo (somente leitura), com limite de tempo.
pub(crate) fn verify_signature(path: &std::path::Path, signers: &[&str]) -> SignatureVerdict {
    let file = path.to_string_lossy().into_owned();
    match run_powershell(SIGNATURE_SCRIPT, Duration::from_secs(60), &[("JP_FILE", file.as_str())]) {
        Ok(out) => judge_signature(&out, signers),
        Err(e) => SignatureVerdict { trusted: false, version: None, reason: Some(e.message) },
    }
}

#[cfg(test)]
mod tests {
    use super::{judge_signature, subject_has_signer};

    #[test]
    fn assinante_exato_em_cn_ou_o() {
        assert!(subject_has_signer("CN=Akeo Consulting, O=Akeo Consulting, S=Donegal, C=IE", "Akeo Consulting"));
        assert!(subject_has_signer("C=IE, O=\"Akeo Consulting\"", "Akeo Consulting"));
        for bad in ["CN=Akeo Consulting Evil", "CN=Fake Akeo Consulting", "OU=Akeo Consulting", "CN=x, O=y Akeo Consulting", ""] {
            assert!(!subject_has_signer(bad, "Akeo Consulting"), "{bad}");
        }
    }

    #[test]
    fn aceita_qualquer_um_dos_assinantes_esperados() {
        let json = |s: &str| format!(r#"{{"status":"Valid","subject":"{s}","version":"1.0"}}"#);
        assert!(judge_signature(&json("CN=Gen Digital Inc., O=Gen Digital Inc."), &["Gen Digital Inc.", "Piriform Software Ltd"]).trusted);
        assert!(judge_signature(&json("CN=Piriform Software Ltd"), &["Gen Digital Inc.", "Piriform Software Ltd"]).trusted);
        assert!(!judge_signature(&json("CN=Outra Empresa"), &["Gen Digital Inc.", "Piriform Software Ltd"]).trusted);
        assert!(!judge_signature(r#"{"status":"NotSigned","subject":null,"version":null}"#, &["Gen Digital Inc."]).trusted);
        assert!(!judge_signature("não é json", &["Gen Digital Inc."]).trusted);
    }

    #[test]
    fn script_de_assinatura_e_fixo_e_so_le() {
        assert!(super::SIGNATURE_SCRIPT.contains("$env:JP_FILE"));
        for bad in ["Start-Process", "Invoke-Expression", "Invoke-WebRequest", "Remove-Item", "Set-", "New-Item", "Out-File", "& $"] {
            assert!(!super::SIGNATURE_SCRIPT.contains(bad), "script contém {bad}");
        }
    }
}
