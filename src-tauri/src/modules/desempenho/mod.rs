//! F — Desempenho (Professional Performance Optimizer): diagnóstico, otimização segura, inicialização,
//! serviços, rede, histórico com restauração e relatório.
//!
//! Regras de segurança do módulo (valem para todos os arquivos daqui):
//! - a interface envia só ids, nomes que o backend confere de novo numa leitura nova, e alvos validados;
//! - nada desativa Defender, Firewall, Windows Update, serviços essenciais, de rede, áudio, impressão ou domínio;
//! - toda alteração reversível é gravada no histórico (`history`) ANTES de ser aplicada, com o valor anterior;
//! - chaves de registro alteradas são exportadas para `.reg` antes da alteração;
//! - scripts do PowerShell são fixos e recebem dados só por variáveis de ambiente;
//! - tudo roda fora da thread da interface, com limite de tempo.

pub mod diag;
pub mod history;
pub mod live;
pub mod network;
pub mod optimize;
pub mod report;
pub mod score;
pub mod services;
pub mod startup;

use crate::drivers::OpError;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// `id` do cartão de cada tela, usado como `operation` nos logs.
pub const OP_DIAG: &str = "desempenho-diagnostico";
pub const OP_OPTIMIZE: &str = "desempenho-otimizacao";
pub const OP_STARTUP: &str = "desempenho-inicializacao";
pub const OP_SERVICES: &str = "desempenho-servicos";
pub const OP_NETWORK: &str = "desempenho-rede";
pub const OP_RESTORE: &str = "desempenho-restaurar";

pub(crate) fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

pub(crate) fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

pub(crate) fn is_elevated() -> bool {
    crate::system::identity::read_privileges().map(|p| p.is_elevated).unwrap_or(false)
}

pub(crate) fn require_admin(what: &str) -> Result<(), OpError> {
    if is_elevated() {
        Ok(())
    } else {
        Err(op_error("ELEVATION_REQUIRED", format!("{what} precisa do app aberto como administrador."), false))
    }
}

/// Roda uma função bloqueante fora da thread da interface.
pub(crate) async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, OpError> + Send + 'static) -> Result<T, OpError> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| op_error("UNEXPECTED", format!("Falha ao executar: {e}"), false))?
}

pub(crate) fn system32() -> Result<PathBuf, OpError> {
    crate::system_drive::read_system_drive()
        .map(|i| Path::new(&i.windows_dir).join("System32"))
        .map_err(|_| op_error("READ_FAILED", "Não foi possível localizar a pasta do Windows.", false))
}

/// `%ProgramData%\ToolkitTecnico\Desempenho` (criada se não existir): histórico e backups `.reg`.
pub(crate) fn data_dir() -> Result<PathBuf, String> {
    let base = std::env::var_os("ProgramData").map(PathBuf::from).ok_or("Pasta ProgramData não encontrada.")?;
    let dir = base.join("ToolkitTecnico").join("Desempenho");
    std::fs::create_dir_all(dir.join("Backups")).map_err(|e| format!("Não foi possível criar a pasta de dados ({}): {e}", dir.display()))?;
    Ok(dir)
}

/// Data e hora locais para nomes de arquivo e para o histórico: `AAAA-MM-DD_HHhMMmSS`.
pub(crate) fn stamp() -> String {
    let (y, mo, d, h, mi) = crate::drivers::win::local_time();
    let s = (now_ms() / 1000) % 60;
    format!("{y:04}-{mo:02}-{d:02}_{h:02}h{mi:02}m{s:02}s")
}

/// Saída de um programa do Windows executado pelo módulo.
pub(crate) struct ToolOutput {
    pub ok: bool,
    pub text: String,
    pub cancelled: bool,
    pub timed_out: bool,
}

/// Executa `System32\<exe>` com argumentos fixos, sem janela e sem shell. Para no limite de tempo ou quando
/// `cancel` é ligado (encerra o processo; só é usado em diagnósticos que não alteram nada).
pub(crate) fn run_exe(exe: &str, args: &[&str], timeout: Duration, cancel: Option<&AtomicBool>) -> Result<ToolOutput, OpError> {
    use std::io::Read;
    let mut cmd = Command::new(system32()?.join(exe));
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().map_err(|e| op_error("READ_FAILED", format!("Não foi possível iniciar {exe}: {e}"), true))?;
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
    let (mut cancelled, mut timed_out) = (false, false);
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break Some(s),
            Ok(None) => {
                if cancel.is_some_and(|c| c.load(Ordering::Relaxed)) {
                    cancelled = true;
                } else if started.elapsed() > timeout {
                    timed_out = true;
                }
                if cancelled || timed_out {
                    let _ = child.kill();
                    let _ = child.wait();
                    break None;
                }
                std::thread::sleep(Duration::from_millis(150));
            }
            Err(e) => return Err(op_error("READ_FAILED", format!("Falha ao aguardar {exe}: {e}"), true)),
        }
    };
    let mut text = crate::drivers::win::decode_console(&out_t.join().unwrap_or_default());
    let err_text = crate::drivers::win::decode_console(&err_t.join().unwrap_or_default());
    if !err_text.trim().is_empty() {
        text.push_str("\n");
        text.push_str(err_text.trim());
    }
    Ok(ToolOutput { ok: status.is_some_and(|s| s.success()), text: text.replace("\r\n", "\n"), cancelled, timed_out })
}

/// Lê um JSON devolvido por um script (tolerando BOM).
pub(crate) fn parse_json(out: &str) -> Result<serde_json::Value, OpError> {
    serde_json::from_str(out.trim().trim_start_matches('\u{feff}')).map_err(|_| op_error("INVALID_RESPONSE", "Resposta inesperada do Windows.", true))
}

pub(crate) fn text(v: &serde_json::Value) -> Option<String> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(|s| s.chars().take(400).collect())
}

pub(crate) fn items(v: &serde_json::Value) -> Vec<serde_json::Value> {
    match v {
        serde_json::Value::Array(a) => a.clone(),
        serde_json::Value::Object(_) => vec![v.clone()],
        _ => Vec::new(),
    }
}

pub(crate) fn num(v: &serde_json::Value) -> Option<f64> {
    v.as_f64().filter(|n| n.is_finite())
}

pub(crate) fn uint(v: &serde_json::Value) -> Option<u64> {
    v.as_u64().or_else(|| v.as_f64().filter(|n| n.is_finite() && *n >= 0.0).map(|n| n as u64))
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    fn scripts() -> Vec<(&'static str, String)> {
        vec![
            ("diag", super::diag::SCRIPT.to_string()),
            ("updates", super::diag::UPDATES.to_string()),
            ("restore-point", super::history::RESTORE_POINT.to_string()),
            ("list-points", super::history::LIST_POINTS.to_string()),
            ("temperatures", super::live::TEMP_SCRIPT.to_string()),
            ("testnet", super::network::TESTNET.to_string()),
            ("processes", super::optimize::PROCESSES.to_string()),
            ("volumes", super::optimize::VOLUMES.to_string()),
            ("services", super::services::SCAN.to_string()),
            ("startup-scan", format!("{}{}", super::startup::PRELUDE, super::startup::SCAN_BODY)),
            ("startup-set", format!("{}{}", super::startup::PRELUDE, super::startup::SET_BODY)),
        ]
    }

    /// Sintaxe de todos os scripts no parser do PowerShell: `cargo test --lib desempenho_scripts_sem_erro -- --ignored`
    #[test]
    #[ignore]
    fn desempenho_scripts_sem_erro() {
        for (n, s) in scripts() {
            let check = "$e = $null; [void][System.Management.Automation.Language.Parser]::ParseInput($env:JP_SCRIPT, [ref]$null, [ref]$e); if ($e.Count) { $e | ForEach-Object { $_.Message } } else { 'OK' }";
            let out = crate::ps::run_powershell(check, Duration::from_secs(60), &[("JP_SCRIPT", s.as_str())]).unwrap();
            assert_eq!(out.trim(), "OK", "{n}: {out}");
        }
    }

    #[test]
    fn nenhum_script_desliga_seguranca() {
        for (n, s) in scripts() {
            for proibido in ["Set-MpPreference", "Set-NetFirewallProfile", "Stop-Service", "Set-Service", "Invoke-Expression", "Remove-Item"] {
                assert!(!s.contains(proibido), "{n}: {proibido}");
            }
        }
    }

    /// Leituras reais desta máquina (somente leitura): `cargo test --lib desempenho_leituras_reais -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn desempenho_leituras_reais() {
        let st = super::live::LiveState::default();
        let _ = super::live::read_for_test(&st);
        std::thread::sleep(Duration::from_millis(1200));
        println!("PAINEL: {:?}", super::live::read_for_test(&st));
        let d = super::diag::run().unwrap();
        println!("DIAG: {} | {} | CPU {:?} | RAM {:?} | discos {:?} | sistema {:?}", d.computer, d.os, d.cpu_name, d.ram_total_bytes, d.disks.iter().map(|x| (&x.model, &x.kind)).collect::<Vec<_>>(), d.system_disk_kind);
        println!("DIAG: top CPU {:?}", d.top_cpu.iter().map(|p| (&p.name, p.cpu_percent)).collect::<Vec<_>>());
        println!("DIAG: segurança {:?} | energia {:?} {:?} alto={} bateria={}", d.security, d.power_plan, d.power_plan_guid, d.high_performance_available, d.has_battery);
        println!("DIAG: nota {} {} | {:#?}", d.assessment.score, d.assessment.label, d.assessment.findings);
        let s = super::startup::scan().unwrap();
        for e in &s {
            println!("INICIALIZAÇÃO: {} [{}] ligado={} existe={} impacto={} protegido={} {:?}", e.name, e.source, e.enabled, e.exists, e.impact, e.protected, e.path);
        }
        let svc = super::services::scan().unwrap();
        let mut cats = std::collections::BTreeMap::new();
        for x in &svc {
            *cats.entry(x.category).or_insert(0) += 1;
        }
        println!("SERVIÇOS: {} no total, por categoria {:?}; alteráveis: {:?}", svc.len(), cats, svc.iter().filter(|x| x.changeable).map(|x| &x.name).collect::<Vec<_>>());
        println!("ENERGIA ativa: {:?}", super::optimize::active_scheme());
    }
}
