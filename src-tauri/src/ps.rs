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

#[cfg(test)]
mod tests {
    use super::subject_has_signer;

    #[test]
    fn assinante_exato_em_cn_ou_o() {
        assert!(subject_has_signer("CN=Akeo Consulting, O=Akeo Consulting, S=Donegal, C=IE", "Akeo Consulting"));
        assert!(subject_has_signer("C=IE, O=\"Akeo Consulting\"", "Akeo Consulting"));
        for bad in ["CN=Akeo Consulting Evil", "CN=Fake Akeo Consulting", "OU=Akeo Consulting", "CN=x, O=y Akeo Consulting", ""] {
            assert!(!subject_has_signer(bad, "Akeo Consulting"), "{bad}");
        }
    }
}
