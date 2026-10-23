//! C2 — BitLocker Check: consulta do estado da criptografia, SOMENTE LEITURA.
//!
//! O Windows só informa o estado do BitLocker (WMI `Win32_EncryptableVolume`) a administradores. Por
//! isso, sem administrador a consulta nem é iniciada e a interface explica como abrir o app com os
//! privilégios necessários (o app NÃO solicita elevação).
//!
//! A consulta executa UM script fixo do PowerShell do Windows (caminho completo em System32, sem
//! interpolar nenhum dado externo), que chama apenas métodos de LEITURA: estado de proteção, de
//! conversão, de bloqueio, método de criptografia e os TIPOS dos protetores. Nunca chama métodos que
//! revelam senhas ou chaves de recuperação, nem suspende, ativa, desativa ou altera o BitLocker.

pub(crate) mod parse;

use crate::drivers::OpError;
use parse::{classify_error, clean_stderr, encode_command, parse_output};
use serde::Serialize;
use std::io::Read;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const TIMEOUT: Duration = Duration::from_secs(45);

/// Script fixo. Somente métodos de leitura; nada vindo da interface entra aqui.
const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
$ns = 'root/CIMV2/Security/MicrosoftVolumeEncryption'
$vols = @(Get-CimInstance -Namespace $ns -ClassName Win32_EncryptableVolume)
$rows = @()
foreach ($v in $vols) {
  $drive = [string]$v.DriveLetter
  try {
    $types = @()
    $ids = (Invoke-CimMethod -InputObject $v -MethodName GetKeyProtectors -Arguments @{ KeyProtectorType = 0 }).VolumeKeyProtectorID
    foreach ($id in @($ids)) {
      if ($id) {
        $types += [int](Invoke-CimMethod -InputObject $v -MethodName GetKeyProtectorType -Arguments @{ VolumeKeyProtectorID = $id }).KeyProtectorType
      }
    }
    $prot = Invoke-CimMethod -InputObject $v -MethodName GetProtectionStatus
    $conv = Invoke-CimMethod -InputObject $v -MethodName GetConversionStatus -Arguments @{ PrecisionFactor = 0 }
    $lock = Invoke-CimMethod -InputObject $v -MethodName GetLockStatus
    $enc = Invoke-CimMethod -InputObject $v -MethodName GetEncryptionMethod
    $rows += [pscustomobject]@{
      drive = $drive
      protection = [int]$prot.ProtectionStatus
      conversion = [int]$conv.ConversionStatus
      percent = [int]$conv.EncryptionPercentage
      method = [int]$enc.EncryptionMethod
      lock = [int]$lock.LockStatus
      protectors = $types
    }
  } catch {
    $rows += [pscustomobject]@{ drive = $drive; failed = $true }
  }
}
ConvertTo-Json -InputObject $rows -Compress -Depth 4
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
"#;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BitlockerVolume {
    /// "C:"
    pub drive: String,
    /// "on" | "off" | "unknown"
    pub protection: &'static str,
    /// "decrypted" | "encrypted" | "encrypting" | "decrypting" | "encrypting-paused" | "decrypting-paused" | "unknown"
    pub conversion: &'static str,
    /// Percentual criptografado (0–100), quando informado.
    pub percent: Option<u8>,
    pub method: Option<&'static str>,
    /// "unlocked" | "locked"
    pub lock: Option<&'static str>,
    /// Somente os TIPOS dos protetores (ex.: "tpm", "recovery-password"), nunca os valores.
    pub protectors: Vec<&'static str>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BitlockerReport {
    pub read_at_ms: u64,
    pub computer: Option<String>,
    pub volumes: Vec<BitlockerVolume>,
    /// Unidades que o Windows listou, mas cujo estado não pôde ser lido.
    pub failed: u32,
}

const ELEVATION_HELP: &str = "O Windows só informa o estado do BitLocker a administradores. Feche o JP Windows Toolkit, clique com o botão \
direito no atalho do app e escolha \"Executar como administrador\". Depois, volte a esta tela.";

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Executa o script fixo, sem janela, com limite de tempo. Devolve (stdout, stderr, sucesso).
fn run_script(powershell: &std::path::Path) -> Result<(String, String, bool), OpError> {
    use std::process::{Command, Stdio};
    let mut cmd = Command::new(powershell);
    cmd.args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &encode_command(SCRIPT)]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| op_error("READ_FAILED", format!("Não foi possível iniciar o PowerShell do Windows ({}): {e}", powershell.display()), false))?;

    // Leitura das saídas em threads: o processo nunca trava com o buffer cheio.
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
                return Err(op_error("TIMEOUT", "O Windows demorou demais para responder à consulta do BitLocker.", true));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(op_error("READ_FAILED", format!("Falha ao aguardar o PowerShell: {e}"), false)),
        }
    };
    let stdout = String::from_utf8_lossy(&out_t.join().unwrap_or_default()).into_owned();
    let stderr = clean_stderr(&String::from_utf8_lossy(&err_t.join().unwrap_or_default()));
    Ok((stdout, stderr, status.success()))
}

fn collect() -> Result<BitlockerReport, OpError> {
    // Sem administrador, o Windows nega o acesso: nem inicia a consulta (o app não pede elevação).
    if crate::system::identity::read_privileges().map(|p| !p.is_elevated).unwrap_or(false) {
        return Err(op_error("ELEVATION_REQUIRED", ELEVATION_HELP, false));
    }
    let win_dir = crate::system_drive::read_system_drive()
        .map(|i| i.windows_dir)
        .map_err(|_| op_error("READ_FAILED", "Não foi possível localizar a pasta do Windows (necessária para executar a consulta).", false))?;
    let powershell = std::path::Path::new(&win_dir).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe");

    let (stdout, stderr, ok) = run_script(&powershell)?;
    if !ok {
        let detail: String = stderr.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(300).collect();
        return Err(match classify_error(&stderr) {
            "ELEVATION_REQUIRED" => op_error("ELEVATION_REQUIRED", ELEVATION_HELP, false),
            "NOT_SUPPORTED" => op_error(
                "NOT_SUPPORTED",
                "Este Windows não tem o BitLocker (por exemplo, a edição Home). Algumas máquinas usam \"Criptografia de dispositivo\" nas Configurações.",
                false,
            ),
            _ => op_error("READ_FAILED", format!("A consulta do BitLocker falhou. {detail}"), true),
        });
    }
    let (raw, failed) = parse_output(&stdout).map_err(|m| op_error("READ_FAILED", m, true))?;
    let volumes = raw
        .into_iter()
        .map(|v| BitlockerVolume {
            drive: v.drive,
            protection: v.protection,
            conversion: v.conversion,
            percent: v.percent,
            method: v.method,
            lock: v.lock,
            protectors: v.protectors,
        })
        .collect();
    Ok(BitlockerReport {
        read_at_ms: SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
        computer: crate::system::identity::read_computer_name().ok(),
        volumes,
        failed,
    })
}

/// Consulta o BitLocker (somente leitura), em uma thread de bloqueio.
#[tauri::command]
pub async fn read_bitlocker() -> Result<BitlockerReport, OpError> {
    tauri::async_runtime::spawn_blocking(collect)
        .await
        .map_err(|e| op_error("READ_FAILED", format!("Falha ao consultar o BitLocker: {e}"), false))?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Todos os métodos WMI chamados pelo script têm de estar nesta lista de LEITURA.
    #[test]
    fn script_so_chama_metodos_de_leitura() {
        const PERMITIDOS: [&str; 6] = ["GetKeyProtectors", "GetKeyProtectorType", "GetProtectionStatus", "GetConversionStatus", "GetLockStatus", "GetEncryptionMethod"];
        let chamados: Vec<&str> = SCRIPT.split("-MethodName ").skip(1).map(|t| t.split(|c: char| !c.is_ascii_alphanumeric()).next().unwrap_or("")).collect();
        assert_eq!(chamados.len(), PERMITIDOS.len(), "{chamados:?}");
        for m in &chamados {
            assert!(PERMITIDOS.contains(m), "método não permitido: {m}");
        }
        // Só estes cmdlets; nada que grave, execute ou baixe.
        let cmdlets: Vec<&str> = SCRIPT.split_whitespace().filter(|w| w.contains('-') && w.chars().next().is_some_and(|c| c.is_ascii_uppercase()) && !w.starts_with('-')).collect();
        for c in cmdlets {
            let nome = c.trim_matches(|ch: char| !ch.is_ascii_alphanumeric() && ch != '-');
            if nome.contains('-') && nome.split('-').next().is_some_and(|v| ["Get", "Set", "Add", "Remove", "Invoke", "Start", "Out", "Export", "ConvertTo", "New"].contains(&v)) {
                assert!(["Get-CimInstance", "Invoke-CimMethod", "ConvertTo-Json"].contains(&nome), "cmdlet não permitido: {nome}");
            }
        }
        for bad in ["NumericalPassword", "ExternalKey", "Invoke-Expression", "DownloadString", "Start-Process", "Out-File"] {
            assert!(!SCRIPT.contains(bad), "script contém {bad}");
        }
    }

    /// Sem administrador (o normal nos testes), a consulta é recusada ANTES de iniciar o PowerShell.
    #[cfg(windows)]
    #[test]
    fn sem_administrador_nao_inicia_a_consulta() {
        if crate::system::identity::read_privileges().map(|p| p.is_elevated).unwrap_or(false) {
            return; // terminal elevado: coberto por `leitura_real_como_administrador`
        }
        let e = collect().unwrap_err();
        assert_eq!(e.code, "ELEVATION_REQUIRED");
        assert!(e.message.contains("Executar como administrador"));
    }

    /// Executa o script de verdade SEM administrador: o PowerShell deve rodar (script válido) e o Windows
    /// deve negar o acesso, que é traduzido em ELEVATION_REQUIRED. `cargo test --lib script_real_sem_admin -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn script_real_sem_admin() {
        let win_dir = crate::system_drive::read_system_drive().unwrap().windows_dir;
        let ps = std::path::Path::new(&win_dir).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe");
        let (out, err, ok) = run_script(&ps).unwrap();
        println!("ok={ok}\nstdout={out:?}\nstderr={}", err.chars().take(1500).collect::<String>());
        if crate::system::identity::read_privileges().map(|p| p.is_elevated).unwrap_or(false) {
            assert!(ok);
        } else {
            assert!(!ok);
            assert_eq!(classify_error(&err), "ELEVATION_REQUIRED", "{err}");
        }
    }

    /// Leitura REAL (exige terminal elevado): `cargo test --lib leitura_real_como_administrador -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn leitura_real_como_administrador() {
        let r = collect().expect("a consulta deve funcionar como administrador");
        println!("{r:#?}");
        let json = serde_json::to_string(&r).unwrap().to_lowercase();
        for proibido in ["password", "recoverykey", "numericalpassword"] {
            assert!(!json.contains(proibido), "campo proibido: {proibido}");
        }
    }
}
