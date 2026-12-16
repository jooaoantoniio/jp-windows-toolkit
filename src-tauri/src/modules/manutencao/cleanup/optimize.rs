//! Otimização das unidades (C4 — Limpeza de Sistema, e perfis C2/C3): TRIM em SSD e desfragmentação em HD, pelo `Optimize-Volume` do Windows.
//!
//! O tipo de cada unidade é identificado pelo próprio script (Get-PhysicalDisk) e é ele que decide a
//! ação: SSD recebe apenas TRIM (nunca desfragmentação); HD recebe desfragmentação; tipo não
//! identificado, mais de um disco físico ou sistema de arquivos diferente de NTFS = nenhuma ação.
//! A interface envia só letras de unidades; o script é fixo e só recebe letras `A–Z` validadas.

use super::clean::CleanupState;
use crate::bitlocker::parse::{clean_stderr, encode_command};
use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use serde_json::Value;
use std::io::Read;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const ANALYZE_TIMEOUT: Duration = Duration::from_secs(60);
const RUN_TIMEOUT: Duration = Duration::from_secs(3 * 60 * 60);

/// Script fixo. `__LETTERS__` é substituído por letras A–Z validadas (vazio = somente análise).
const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
$wanted = @(__LETTERS__)
$run = $wanted.Count -gt 0
$rows = @()
foreach ($v in @(Get-Volume | Where-Object { $_.DriveType -eq 'Fixed' -and $_.DriveLetter })) {
  $l = [string]$v.DriveLetter
  if ($run -and ($wanted -notcontains $l)) { continue }
  $type = 'unknown'
  try {
    $pd = @(Get-Partition -DriveLetter $l | Get-Disk | Get-PhysicalDisk)
    if ($pd.Count -eq 1) { $type = [string]$pd[0].MediaType }
  } catch {}
  $fs = [string]$v.FileSystem
  $action = 'none'
  if ($fs -eq 'NTFS') {
    if ($type -eq 'SSD') { $action = 'trim' } elseif ($type -eq 'HDD') { $action = 'defrag' }
  }
  $ok = $null
  $msg = $null
  if ($run -and $action -ne 'none') {
    try {
      if ($action -eq 'trim') { Optimize-Volume -DriveLetter $l -ReTrim -ErrorAction Stop | Out-Null }
      else { Optimize-Volume -DriveLetter $l -Defrag -ErrorAction Stop | Out-Null }
      $ok = $true
    } catch { $ok = $false; $msg = $_.Exception.Message }
  }
  $rows += [pscustomobject]@{ drive = $l; type = $type; fs = $fs; action = $action; done = $ok; error = $msg }
}
ConvertTo-Json -InputObject @($rows) -Compress -Depth 3
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
"#;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DriveOptimization {
    /// "C:"
    pub drive: String,
    /// "ssd" | "hdd" | "unknown"
    pub media: &'static str,
    pub file_system: Option<String>,
    /// "trim" | "defrag" | "none"
    pub action: &'static str,
    /// `None` na análise; `Some(true/false)` depois da execução.
    pub done: Option<bool>,
    pub error: Option<String>,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Letras `A–Z` (aceita "C" ou "C:"), sem repetição. Qualquer outra coisa recusa o pedido.
pub(super) fn normalize_letters(requested: &[String]) -> Result<Vec<char>, String> {
    let mut out: Vec<char> = Vec::new();
    for r in requested {
        let t = r.trim().trim_end_matches(':');
        let mut it = t.chars();
        match (it.next(), it.next()) {
            (Some(c), None) if c.is_ascii_uppercase() => {
                if !out.contains(&c) {
                    out.push(c);
                }
            }
            _ => return Err(format!("Unidade inválida: {r}")),
        }
    }
    if out.is_empty() {
        return Err("Nenhuma unidade foi selecionada.".into());
    }
    Ok(out)
}

pub(crate) fn script_for(letters: &[char]) -> String {
    let list = letters.iter().map(|c| format!("'{c}'")).collect::<Vec<_>>().join(",");
    SCRIPT.replace("__LETTERS__", &list)
}

/// Interpreta o JSON do script. Ação incoerente com o tipo (ex.: defrag em SSD) descarta a leitura.
pub(crate) fn parse_rows(json: &str) -> Result<Vec<DriveOptimization>, String> {
    let v: Value = serde_json::from_str(json.trim().trim_start_matches('\u{feff}')).map_err(|_| "Resposta inesperada do Windows.".to_string())?;
    let arr = v.as_array().ok_or("Resposta inesperada do Windows.")?;
    let mut rows = Vec::new();
    for r in arr {
        let letter = r["drive"].as_str().filter(|s| s.len() == 1 && s.chars().all(|c| c.is_ascii_uppercase())).ok_or("Unidade inválida na resposta.")?;
        let media = match r["type"].as_str() {
            Some("SSD") => "ssd",
            Some("HDD") => "hdd",
            _ => "unknown",
        };
        let action = match r["action"].as_str() {
            Some("trim") => "trim",
            Some("defrag") => "defrag",
            Some("none") => "none",
            _ => return Err("Ação inválida na resposta.".into()),
        };
        if (action == "trim" && media != "ssd") || (action == "defrag" && media != "hdd") {
            return Err("Ação incompatível com o tipo da unidade.".into());
        }
        rows.push(DriveOptimization {
            drive: format!("{letter}:"),
            media,
            file_system: r["fs"].as_str().filter(|s| !s.is_empty()).map(str::to_owned),
            action,
            done: r["done"].as_bool(),
            error: r["error"].as_str().map(|s| s.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect()),
        });
    }
    Ok(rows)
}

pub(crate) fn run_script(script: &str, timeout: Duration) -> Result<String, OpError> {
    use std::process::{Command, Stdio};
    let win_dir = crate::system_drive::read_system_drive()
        .map(|i| i.windows_dir)
        .map_err(|_| op_error("READ_FAILED", "Não foi possível localizar a pasta do Windows.", false))?;
    let powershell = std::path::Path::new(&win_dir).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe");
    let mut cmd = Command::new(&powershell);
    cmd.args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &encode_command(script)]);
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
            Ok(None) if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(op_error("TIMEOUT", "O Windows demorou demais para responder.", true));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(op_error("READ_FAILED", format!("Falha ao aguardar o PowerShell: {e}"), false)),
        }
    };
    let stdout = String::from_utf8_lossy(&out_t.join().unwrap_or_default()).into_owned();
    let stderr = clean_stderr(&String::from_utf8_lossy(&err_t.join().unwrap_or_default()));
    if !status.success() {
        let detail: String = stderr.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(300).collect();
        return Err(op_error("READ_FAILED", format!("O Windows não conseguiu concluir a operação. {detail}"), true));
    }
    Ok(stdout)
}

/// Identifica o tipo de cada unidade fixa e a ação prevista (somente leitura).
#[tauri::command]
pub async fn list_optimization() -> Result<Vec<DriveOptimization>, OpError> {
    tauri::async_runtime::spawn_blocking(|| {
        let out = run_script(&script_for(&[]), ANALYZE_TIMEOUT)?;
        parse_rows(&out).map_err(|m| op_error("READ_FAILED", m, true))
    })
    .await
    .map_err(|e| op_error("READ_FAILED", format!("Falha na leitura das unidades: {e}"), false))?
}

/// Otimiza as unidades escolhidas (exige administrador). Uma operação de limpeza/otimização por vez.
#[tauri::command]
pub async fn run_optimization(app: AppHandle, state: tauri::State<'_, CleanupState>, drives: Vec<String>) -> Result<Vec<DriveOptimization>, OpError> {
    let letters = normalize_letters(&drives).map_err(|m| op_error("INVALID_REQUEST", m, false))?;
    if crate::system::identity::read_privileges().map(|p| !p.is_elevated).unwrap_or(false) {
        return Err(op_error("ELEVATION_REQUIRED", "A otimização exige administrador. Abra o app como administrador e tente novamente.", false));
    }
    if state.running.swap(true, Ordering::SeqCst) {
        return Err(op_error("BUSY", "Já existe uma limpeza ou otimização em andamento.", true));
    }
    let _ = emit_log(&app, LogLevel::Info, format!("[C4] Otimizando unidades: {}…", letters.iter().map(|c| format!("{c}:")).collect::<Vec<_>>().join(", ")), Some("desempenho-limpeza"));
    let result = tauri::async_runtime::spawn_blocking(move || {
        let out = run_script(&script_for(&letters), RUN_TIMEOUT)?;
        parse_rows(&out).map_err(|m| op_error("READ_FAILED", m, true))
    })
    .await;
    app.state::<CleanupState>().running.store(false, Ordering::SeqCst);
    let rows = result.map_err(|e| op_error("FAILED", format!("Falha ao otimizar: {e}"), true))??;
    for r in &rows {
        let (level, msg) = match (r.action, r.done) {
            ("none", _) => (LogLevel::Warning, "nenhuma ação (tipo não identificado ou sistema de arquivos não suportado)".to_string()),
            (a, Some(true)) => (LogLevel::Success, format!("{} concluído", if a == "trim" { "TRIM" } else { "desfragmentação" })),
            (_, _) => (LogLevel::Error, format!("falhou: {}", r.error.clone().unwrap_or_default())),
        };
        let _ = emit_log(&app, level, format!("[C4] {}: {msg}.", r.drive), Some("desempenho-limpeza"));
    }
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letras_validas_e_sem_repeticao() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(normalize_letters(&s(&["C:", "D", "C"])).unwrap(), vec!['C', 'D']);
        for bad in [vec!["c"], vec!["CD"], vec!["C:\\"], vec!["C'; calc"], vec![""], vec![]] {
            assert!(normalize_letters(&s(&bad)).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn script_recebe_so_letras() {
        let s = script_for(&['C', 'D']);
        assert!(s.contains("@('C','D')") && !s.contains("__LETTERS__"));
        assert!(script_for(&[]).contains("@()"));
    }

    #[test]
    fn script_tem_trim_so_para_ssd_e_nao_tem_comandos_perigosos() {
        assert!(SCRIPT.contains("$type -eq 'SSD') { $action = 'trim' }"));
        assert!(SCRIPT.contains("$type -eq 'HDD') { $action = 'defrag' }"));
        assert_eq!(SCRIPT.matches("Optimize-Volume").count(), 2);
        for bad in ["Format-Volume", "Remove-", "Clear-Disk", "Invoke-Expression", "DownloadString", "Start-Process", "Out-File"] {
            assert!(!SCRIPT.contains(bad), "script contém {bad}");
        }
    }

    #[test]
    fn interpreta_a_resposta() {
        let json = r#"[{"drive":"C","type":"SSD","fs":"NTFS","action":"trim","done":null,"error":null},
                       {"drive":"D","type":"HDD","fs":"NTFS","action":"defrag","done":false,"error":"falhou  aqui"},
                       {"drive":"E","type":"Unspecified","fs":"exFAT","action":"none","done":null,"error":null}]"#;
        let r = parse_rows(json).unwrap();
        assert_eq!((r[0].drive.as_str(), r[0].media, r[0].action), ("C:", "ssd", "trim"));
        assert_eq!((r[1].media, r[1].action, r[1].done, r[1].error.as_deref()), ("hdd", "defrag", Some(false), Some("falhou aqui")));
        assert_eq!((r[2].media, r[2].action), ("unknown", "none"));
    }

    #[test]
    fn recusa_defrag_em_ssd_e_trim_em_tipo_desconhecido() {
        assert!(parse_rows(r#"[{"drive":"C","type":"SSD","fs":"NTFS","action":"defrag"}]"#).is_err());
        assert!(parse_rows(r#"[{"drive":"C","type":"Unspecified","fs":"NTFS","action":"trim"}]"#).is_err());
        assert!(parse_rows(r#"[{"drive":"C:\\","type":"SSD","action":"none"}]"#).is_err());
        assert!(parse_rows("não é json").is_err());
        assert_eq!(parse_rows("[]").unwrap().len(), 0);
    }
}
