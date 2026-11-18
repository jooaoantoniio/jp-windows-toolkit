//! E — Impressoras: diagnóstico e correção de impressoras de rede e locais/USB.
//!
//! - Leitura (sem administrador): impressoras, porta/IP, status, fila, serviços e teste de rede.
//! - Ações e correções (exigem o app aberto como administrador, como o resto do app): Spooler, fila,
//!   modo offline, SNMP, página de teste, padrão, reinstalação, portas, drivers e correções de registro.
//!
//! A interface envia só ids de ação e valores validados aqui (nome de impressora/driver, IPv4). Os scripts
//! são fixos (ver `scripts.rs`) e recebem os valores por variáveis de ambiente. Tudo roda em thread de
//! bloqueio e com limite de tempo, para a janela nunca travar.

pub mod parse;
pub mod registry;
mod scripts;

use crate::drivers::OpError;
use crate::ps::run_powershell;
use parse::{ActionOutcome, DriverInfo, ScanReport, Step};
use serde::Serialize;
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const READ_TIMEOUT: Duration = Duration::from_secs(60);
const ACTION_TIMEOUT: Duration = Duration::from_secs(90);
/// Portas usadas por impressoras de rede: RAW/JetDirect, LPD e IPP.
pub const PRINTER_PORTS: [u16; 3] = [9100, 515, 631];
const TCP_TIMEOUT: Duration = Duration::from_millis(900);

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn is_elevated() -> bool {
    crate::system::identity::read_privileges().map(|p| p.is_elevated).unwrap_or(false)
}

fn require_admin() -> Result<(), OpError> {
    if is_elevated() {
        Ok(())
    } else {
        Err(op_error("ELEVATION_REQUIRED", "Esta ação precisa do app aberto como administrador.", false))
    }
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, OpError> + Send + 'static) -> Result<T, OpError> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| op_error("UNEXPECTED", format!("Falha ao executar: {e}"), false))?
}

fn run_action(script: &str, envs: &[(&str, &str)]) -> Result<ActionOutcome, OpError> {
    let out = run_powershell(script, ACTION_TIMEOUT, envs)?;
    parse::parse_outcome(&out).map_err(|m| op_error("INVALID_RESPONSE", m, false))
}

/// Lista impressoras, serviços e a pasta do spool (somente leitura).
#[tauri::command]
pub async fn printers_scan() -> Result<ScanReport, OpError> {
    blocking(|| {
        let out = run_powershell(scripts::SCAN, READ_TIMEOUT, &[])?;
        parse::parse_scan(&out, is_elevated(), now_ms()).map_err(|m| op_error("INVALID_RESPONSE", m, false))
    })
    .await
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortTest {
    pub port: u16,
    pub open: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetTest {
    pub ip: String,
    pub ping: bool,
    pub latency_ms: Option<u32>,
    pub ports: Vec<PortTest>,
}

fn test_ip(ip: Ipv4Addr) -> NetTest {
    let ping = crate::netdiag::win::ping(ip, 2, 800);
    let latency_ms = (!ping.times.is_empty()).then(|| ping.times.iter().sum::<u32>() / ping.times.len() as u32);
    let ports = std::thread::scope(|s| {
        let handles: Vec<_> = PRINTER_PORTS
            .iter()
            .map(|&port| s.spawn(move || PortTest { port, open: TcpStream::connect_timeout(&SocketAddr::from((ip, port)), TCP_TIMEOUT).is_ok() }))
            .collect();
        handles.into_iter().map(|h| h.join().unwrap_or(PortTest { port: 0, open: false })).collect()
    });
    NetTest { ip: ip.to_string(), ping: latency_ms.is_some(), latency_ms, ports }
}

/// Ping e teste das portas 9100, 515 e 631 de cada IP (em paralelo, com tempo curto).
#[tauri::command]
pub async fn printers_net_test(ips: Vec<String>) -> Result<Vec<NetTest>, OpError> {
    if ips.len() > 32 {
        return Err(op_error("INVALID_INPUT", "IPs demais para testar de uma vez (máximo 32).", false));
    }
    let mut parsed = Vec::new();
    for ip in &ips {
        let ip = parse::printer_ip(ip).map_err(|m| op_error("INVALID_INPUT", m, false))?;
        if !parsed.contains(&ip) {
            parsed.push(ip);
        }
    }
    blocking(move || {
        Ok(std::thread::scope(|s| {
            let handles: Vec<_> = parsed.iter().map(|&ip| s.spawn(move || test_ip(ip))).collect();
            handles.into_iter().filter_map(|h| h.join().ok()).collect()
        }))
    })
    .await
}

/// Ações rápidas. `printer` é exigido pelas ações que valem para a impressora selecionada.
#[tauri::command]
pub async fn printers_action(action: String, printer: Option<String>) -> Result<ActionOutcome, OpError> {
    let printer = match printer {
        Some(p) => Some(parse::printer_name(&p).map_err(|m| op_error("INVALID_INPUT", m, false))?),
        None => None,
    };
    let needs_printer = matches!(action.as_str(), "cancel-jobs" | "disable-snmp" | "test-page" | "set-default");
    if needs_printer && printer.is_none() {
        return Err(op_error("INVALID_INPUT", "Selecione uma impressora na tabela.", false));
    }
    // Página de teste e impressora padrão não mexem em serviço, registro nem pasta do sistema.
    if !matches!(action.as_str(), "test-page" | "set-default") {
        require_admin()?;
    }
    let script = match action.as_str() {
        "restart-spooler" => scripts::restart_spooler(),
        "ensure-spooler" => scripts::ensure_spooler(),
        "clear-queue" => scripts::clear_queue(),
        "cancel-jobs" => scripts::cancel_jobs(),
        // Sem impressora: tira TODAS do modo offline (correção automática).
        "set-online" => scripts::set_online(),
        "disable-snmp" => scripts::disable_snmp(),
        "test-page" => scripts::test_page(),
        "set-default" => scripts::set_default(),
        _ => return Err(op_error("INVALID_INPUT", "Ação desconhecida.", false)),
    };
    let name = printer.unwrap_or_default();
    blocking(move || run_action(&script, &[("JP_PRINTER", name.as_str())])).await
}

/// Drivers instalados e quantas impressoras usam cada um (somente leitura).
#[tauri::command]
pub async fn printers_list_drivers() -> Result<Vec<DriverInfo>, OpError> {
    blocking(|| {
        let out = run_powershell(scripts::LIST_DRIVERS, READ_TIMEOUT, &[])?;
        parse::parse_drivers(&out).map_err(|m| op_error("INVALID_RESPONSE", m, false))
    })
    .await
}

/// Correções avançadas (todas exigem administrador e confirmação na interface).
#[tauri::command]
pub async fn printers_advanced(
    action: String,
    printer: Option<String>,
    ip: Option<String>,
    driver: Option<String>,
    drivers: Option<Vec<String>>,
) -> Result<ActionOutcome, OpError> {
    require_admin()?;
    let bad = |m: String| op_error("INVALID_INPUT", m, false);
    let name = printer.as_deref().map(parse::printer_name).transpose().map_err(bad)?;
    let ip = ip.as_deref().map(parse::printer_ip).transpose().map_err(bad)?;
    let driver = driver.as_deref().map(parse::driver_name).transpose().map_err(bad)?;
    let need = |v: &Option<String>, what: &str| v.clone().ok_or_else(|| op_error("INVALID_INPUT", format!("Informe {what}."), false));
    let (script, envs): (String, Vec<(&'static str, String)>) = match action.as_str() {
        "reinstall" => (scripts::reinstall(), vec![("JP_PRINTER", need(&name, "a impressora")?)]),
        "recreate-port" => {
            let ip = ip.ok_or_else(|| op_error("INVALID_INPUT", "Informe o IP novo.", false))?;
            (scripts::recreate_port(), vec![("JP_PRINTER", need(&name, "a impressora")?), ("JP_IP", ip.to_string()), ("JP_PORT", parse::port_name_for(ip))])
        }
        "add-by-ip" => {
            let ip = ip.ok_or_else(|| op_error("INVALID_INPUT", "Informe o IP da impressora.", false))?;
            (
                scripts::add_by_ip(),
                vec![
                    ("JP_PRINTER", need(&name, "o nome da impressora")?),
                    ("JP_DRIVER", need(&driver, "o driver")?),
                    ("JP_IP", ip.to_string()),
                    ("JP_PORT", parse::port_name_for(ip)),
                ],
            )
        }
        "remove-orphan-drivers" => {
            let list = drivers.unwrap_or_default();
            if list.is_empty() || list.len() > 100 {
                return Err(op_error("INVALID_INPUT", "Escolha de 1 a 100 drivers.", false));
            }
            let mut names = Vec::new();
            for d in &list {
                let n = parse::driver_name(d).map_err(bad)?;
                if n.contains('|') {
                    return Err(op_error("INVALID_INPUT", "Nome de driver inválido.", false));
                }
                names.push(n);
            }
            (scripts::remove_orphan_drivers(), vec![("JP_DRIVERS", names.join("|"))])
        }
        "enable-discovery" => (scripts::enable_discovery(), vec![]),
        _ => return Err(op_error("INVALID_INPUT", "Ação desconhecida.", false)),
    };
    blocking(move || {
        let envs: Vec<(&str, &str)> = envs.iter().map(|(k, v)| (*k, v.as_str())).collect();
        run_action(&script, &envs)
    })
    .await
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryOutcome {
    pub ok: bool,
    pub steps: Vec<Step>,
    pub suggests_restart: bool,
}

/// Correção de registro (backup .reg + arquivo de reversão antes; depois reinicia o Spooler).
#[tauri::command]
pub async fn printers_registry_fix(fix: String) -> Result<RegistryOutcome, OpError> {
    require_admin()?;
    let fix = registry::find_fix(&fix).ok_or_else(|| op_error("INVALID_INPUT", "Correção desconhecida.", false))?;
    blocking(move || {
        let mut steps = vec![Step { level: "info", message: format!("Aplicando: {}.", fix.title) }];
        match registry::apply(fix, &mut steps) {
            Ok(_) => {}
            Err(m) => {
                steps.push(Step { level: "error", message: m });
                return Ok(RegistryOutcome { ok: false, steps, suggests_restart: false });
            }
        }
        let restart = run_action(&scripts::restart_spooler(), &[])?;
        let ok = restart.ok;
        steps.extend(restart.steps);
        Ok(RegistryOutcome { ok, steps, suggests_restart: fix.suggests_restart })
    })
    .await
}

/// Reverte a última correção de registro feita pelo app.
#[tauri::command]
pub async fn printers_registry_revert() -> Result<RegistryOutcome, OpError> {
    require_admin()?;
    blocking(|| {
        let mut steps = Vec::new();
        match registry::revert(&mut steps) {
            Ok(last) => steps.insert(0, Step { level: "info", message: format!("Revertendo: {} (aplicada em {}).", last.title, last.applied_at) }),
            Err(m) => {
                steps.push(Step { level: "error", message: m });
                return Ok(RegistryOutcome { ok: false, steps, suggests_restart: false });
            }
        }
        let restart = run_action(&scripts::restart_spooler(), &[])?;
        let ok = restart.ok;
        steps.extend(restart.steps);
        Ok(RegistryOutcome { ok, steps, suggests_restart: true })
    })
    .await
}

/// Última correção de registro aplicada (para mostrar o botão "Reverter"), ou `None`.
#[tauri::command]
pub fn printers_registry_last() -> Result<Option<registry::LastFix>, OpError> {
    registry::read_last().map_err(|m| op_error("READ_FAILED", m, false))
}

/// Abre um atalho do Windows. A interface envia só o id; os caminhos são fixos.
#[tauri::command]
pub fn printers_open(target: String) -> Result<String, OpError> {
    let win = crate::system_drive::read_system_drive()
        .map(|i| PathBuf::from(i.windows_dir))
        .map_err(|_| op_error("READ_FAILED", "Não foi possível localizar a pasta do Windows.", false))?;
    let sys = win.join("System32");
    let (exe, args, label): (PathBuf, Vec<String>, &str) = match target.as_str() {
        "devices" => (sys.join("control.exe"), vec!["printers".into()], "Dispositivos e Impressoras"),
        "services" => (sys.join("mmc.exe"), vec![sys.join("services.msc").to_string_lossy().into_owned()], "Serviços"),
        "printmanagement" => {
            let msc = sys.join("printmanagement.msc");
            if !msc.is_file() {
                return Err(op_error("NOT_FOUND", "O Gerenciamento de Impressão não existe nesta edição do Windows (ele vem no Pro, Enterprise e Education).", false));
            }
            (sys.join("mmc.exe"), vec![msc.to_string_lossy().into_owned()], "Gerenciamento de Impressão")
        }
        "spool" => (win.join("explorer.exe"), vec![sys.join("spool").join("PRINTERS").to_string_lossy().into_owned()], "Pasta do spool"),
        _ => return Err(op_error("INVALID_INPUT", "Atalho desconhecido.", false)),
    };
    std::process::Command::new(&exe)
        .args(&args)
        .spawn()
        .map_err(|e| op_error("OPEN_FAILED", format!("Não foi possível abrir {label}: {e}"), true))?;
    Ok(label.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acoes_que_mexem_no_sistema_exigem_admin() {
        let code = include_str!("mod.rs");
        let action = &code[code.find("pub async fn printers_action").unwrap()..code.find("pub async fn printers_list_drivers").unwrap()];
        assert!(action.contains("if !matches!(action.as_str(), \"test-page\" | \"set-default\")") && action.contains("require_admin()?"));
        for f in ["pub async fn printers_advanced", "pub async fn printers_registry_fix", "pub async fn printers_registry_revert"] {
            let start = code.find(f).unwrap();
            assert!(code[start..start + 400].contains("require_admin()?"), "{f} exige administrador");
        }
    }

    /// Conferência manual (somente leitura): `cargo test --lib imprime_impressoras -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_impressoras() {
        let out = run_powershell(scripts::SCAN, READ_TIMEOUT, &[]).unwrap();
        let scan = parse::parse_scan(&out, is_elevated(), now_ms()).unwrap();
        println!("{}", serde_json::to_string_pretty(&scan).unwrap());
        let d = run_powershell(scripts::LIST_DRIVERS, READ_TIMEOUT, &[]).unwrap();
        println!("{:?}", parse::parse_drivers(&d).unwrap());
        for p in scan.printers.iter().filter_map(|p| p.ip.as_deref()) {
            println!("{}", serde_json::to_string(&test_ip(p.parse().unwrap())).unwrap());
        }
    }

    #[test]
    fn portas_testadas() {
        assert_eq!(PRINTER_PORTS, [9100, 515, 631]);
    }
}
