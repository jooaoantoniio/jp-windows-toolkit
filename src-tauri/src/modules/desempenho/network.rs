//! F7 — diagnóstico e manutenção de rede, uma ação por vez.
//!
//! Ferramentas do Windows com argumentos FIXOS (nenhuma passa por shell): ipconfig /all, ipconfig /flushdns,
//! ping, tracert, pathping, nslookup e Test-NetConnection. O alvo vem de uma lista fixa ou é um IPv4/nome de
//! host validado aqui. O teste de qualidade (latência, variação e perda) usa o ping nativo (ICMP).
//! Nada altera DNS, IP, gateway, proxy ou adaptadores: o único comando de manutenção é limpar o cache DNS.

use super::{blocking, op_error, run_exe, OP_NETWORK};
use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::net::{Ipv4Addr, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

/// Cancela a ferramenta de rede em execução (diagnósticos só leem: encerrar é seguro).
#[derive(Default)]
pub struct NetState {
    cancel: AtomicBool,
    running: AtomicBool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolResult {
    pub tool: String,
    pub target: Option<String>,
    pub ok: bool,
    pub cancelled: bool,
    pub output: String,
    pub duration_ms: u64,
}

/// IPv4 (sem zeros à esquerda) ou nome de host (letras, números, `-` e `.`; não começa com `-`).
pub fn valid_target(raw: &str) -> Result<String, String> {
    let t = raw.trim();
    // Só dígitos e pontos: tem de ser um IPv4 válido (nunca vira nome de host).
    if !t.is_empty() && t.chars().all(|c| c.is_ascii_digit() || c == '.') && t.parse::<Ipv4Addr>().is_err() {
        return Err(format!("\"{t}\" não é um endereço IP válido (ex.: 192.168.0.1, sem zeros à esquerda)."));
    }
    if t.parse::<Ipv4Addr>().is_ok() {
        if t.split('.').any(|p| p.len() > 1 && p.starts_with('0')) {
            return Err("Escreva o IP sem zeros à esquerda.".into());
        }
        return Ok(t.to_string());
    }
    let ok = !t.is_empty()
        && t.len() <= 253
        && !t.starts_with('-')
        && !t.starts_with('.')
        && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.')
        && t.split('.').all(|l| !l.is_empty() && l.len() <= 63 && !l.starts_with('-'));
    if ok {
        Ok(t.to_lowercase())
    } else {
        Err(format!("\"{t}\" não é um IP nem um nome de host válido (ex.: 8.8.8.8 ou www.microsoft.com)."))
    }
}

/// (programa, argumentos, limite de tempo) de cada ferramenta.
fn plan(tool: &str, target: Option<&str>) -> Result<(&'static str, Vec<String>, Duration), String> {
    let need = || target.map(str::to_owned).ok_or_else(|| "Informe o alvo (IP ou nome de host).".to_string());
    Ok(match tool {
        "ipconfig" => ("ipconfig.exe", vec!["/all".into()], Duration::from_secs(30)),
        "flushdns" => ("ipconfig.exe", vec!["/flushdns".into()], Duration::from_secs(30)),
        "ping" => ("PING.EXE", vec!["-n".into(), "10".into(), "-w".into(), "1000".into(), need()?], Duration::from_secs(40)),
        "tracert" => ("TRACERT.EXE", vec!["-d".into(), "-h".into(), "20".into(), "-w".into(), "800".into(), need()?], Duration::from_secs(120)),
        "pathping" => ("PATHPING.EXE", vec!["-n".into(), "-h".into(), "15".into(), "-q".into(), "20".into(), "-w".into(), "500".into(), need()?], Duration::from_secs(300)),
        "nslookup" => ("nslookup.exe", vec![need()?], Duration::from_secs(30)),
        "testnet" => ("", vec![need()?], Duration::from_secs(60)),
        _ => return Err("Ferramenta desconhecida.".into()),
    })
}

pub(crate) const TESTNET: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$r = Test-NetConnection -ComputerName $env:JP_TARGET -Port 443 -InformationLevel Detailed -WarningAction SilentlyContinue
$r | Format-List ComputerName, RemoteAddress, RemotePort, InterfaceAlias, SourceAddress, NameResolutionSucceeded, PingSucceeded, PingReplyDetails, TcpTestSucceeded | Out-String -Width 200
"#;

/// Executa UMA ferramenta de rede. `tool`: ipconfig | flushdns | ping | tracert | pathping | nslookup | testnet.
#[tauri::command]
pub async fn perf_net_tool(app: AppHandle, tool: String, target: Option<String>) -> Result<ToolResult, OpError> {
    let target = match target.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        Some(t) => Some(valid_target(t).map_err(|m| op_error("INVALID_INPUT", m, false))?),
        None => None,
    };
    let (exe, args, timeout) = plan(&tool, target.as_deref()).map_err(|m| op_error("INVALID_INPUT", m, false))?;
    let state = app.state::<NetState>();
    if state.running.swap(true, Ordering::SeqCst) {
        return Err(op_error("BUSY", "Já existe um teste de rede em andamento.", true));
    }
    state.cancel.store(false, Ordering::SeqCst);
    let _ = emit_log(&app, LogLevel::Info, format!("[F7] {tool}{} iniciado.", target.as_deref().map(|t| format!(" {t}")).unwrap_or_default()), Some(OP_NETWORK));
    let handle = app.clone();
    let tool2 = tool.clone();
    let target2 = target.clone();
    let result = blocking(move || {
        let st = handle.state::<NetState>();
        let started = Instant::now();
        let (ok, cancelled, output) = if tool2 == "testnet" {
            let t = target2.clone().unwrap_or_default();
            match crate::ps::run_powershell(TESTNET, timeout, &[("JP_TARGET", t.as_str())]) {
                Ok(o) => (true, false, o),
                Err(e) => (false, false, e.message),
            }
        } else {
            let a: Vec<&str> = args.iter().map(String::as_str).collect();
            let o = run_exe(exe, &a, timeout, Some(&st.cancel))?;
            let mut text = o.text;
            if o.timed_out {
                text.push_str("\n[Interrompido: o tempo limite foi atingido.]");
            }
            (o.ok, o.cancelled, text)
        };
        let output: String = output.trim().chars().take(64 * 1024).collect();
        Ok(ToolResult { tool: tool2, target: target2, ok, cancelled, output, duration_ms: started.elapsed().as_millis() as u64 })
    })
    .await;
    state.running.store(false, Ordering::SeqCst);
    let r = result?;
    let level = if r.cancelled { LogLevel::Warning } else if r.ok { LogLevel::Success } else { LogLevel::Warning };
    let msg = if r.cancelled { "cancelado" } else if r.ok { "concluído" } else { "terminou com aviso (veja a saída)" };
    let _ = emit_log(&app, level, format!("[F7] {tool}: {msg} em {:.1} s.", r.duration_ms as f64 / 1000.0), Some(OP_NETWORK));
    Ok(r)
}

#[tauri::command]
pub fn perf_net_cancel(app: AppHandle) {
    app.state::<NetState>().cancel.store(true, Ordering::SeqCst);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityResult {
    pub label: String,
    pub target: String,
    pub sent: u32,
    pub received: u32,
    pub loss_percent: f64,
    pub min_ms: Option<u32>,
    pub avg_ms: Option<u32>,
    pub max_ms: Option<u32>,
    /// Variação média entre respostas seguidas.
    pub jitter_ms: Option<u32>,
    /// "boa" | "regular" | "ruim" | "sem-resposta"
    pub verdict: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnsResult {
    pub name: String,
    pub ok: bool,
    pub ms: Option<u64>,
    pub addresses: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityReport {
    pub results: Vec<QualityResult>,
    pub dns: Vec<DnsResult>,
}

/// Estatísticas de um conjunto de pings (função pura).
pub fn stats(label: &str, target: &str, sent: u32, times: &[u32]) -> QualityResult {
    let received = times.len() as u32;
    let loss = if sent == 0 { 100.0 } else { ((sent - received.min(sent)) as f64 / sent as f64 * 1000.0).round() / 10.0 };
    let avg = (!times.is_empty()).then(|| times.iter().sum::<u32>() / received);
    let jitter = (times.len() > 1).then(|| times.windows(2).map(|w| w[0].abs_diff(w[1])).sum::<u32>() / (times.len() as u32 - 1));
    let verdict = match (avg, loss) {
        (None, _) => "sem-resposta",
        (Some(a), l) if l <= 1.0 && a <= 60 && jitter.unwrap_or(0) <= 20 => "boa",
        (Some(a), l) if l <= 5.0 && a <= 150 => "regular",
        _ => "ruim",
    };
    QualityResult {
        label: label.into(),
        target: target.into(),
        sent,
        received,
        loss_percent: loss,
        min_ms: times.iter().min().copied(),
        avg_ms: avg,
        max_ms: times.iter().max().copied(),
        jitter_ms: jitter,
        verdict,
    }
}

/// Latência, variação e perda (20 pings) até o gateway e dois servidores públicos; tempo de resolução DNS.
#[tauri::command]
pub async fn perf_net_quality(app: AppHandle) -> Result<QualityReport, OpError> {
    let _ = emit_log(&app, LogLevel::Info, "[F7] Teste de qualidade da conexão iniciado (20 pings por alvo).", Some(OP_NETWORK));
    blocking(|| {
        let mut targets: Vec<(String, Ipv4Addr)> = Vec::new();
        if let Ok(adapters) = crate::netdiag::win::read_adapters() {
            for a in adapters.iter().filter(|a| a.connected != Some(false)) {
                for g in &a.gateways {
                    if let Ok(ip) = g.parse::<Ipv4Addr>() {
                        if !targets.iter().any(|(_, t)| *t == ip) {
                            targets.push((format!("Gateway ({})", a.name), ip));
                        }
                    }
                }
            }
        }
        targets.push(("Internet (1.1.1.1)".into(), Ipv4Addr::new(1, 1, 1, 1)));
        targets.push(("Internet (8.8.8.8)".into(), Ipv4Addr::new(8, 8, 8, 8)));
        let results = std::thread::scope(|s| {
            let hs: Vec<_> = targets
                .iter()
                .map(|(label, ip)| {
                    s.spawn(move || {
                        let p = crate::netdiag::win::ping(*ip, 20, 1000);
                        stats(label, &ip.to_string(), p.sent, &p.times)
                    })
                })
                .collect();
            hs.into_iter().filter_map(|h| h.join().ok()).collect::<Vec<_>>()
        });
        let dns = ["www.microsoft.com", "www.google.com"]
            .iter()
            .map(|n| {
                let t = Instant::now();
                match (*n, 443).to_socket_addrs() {
                    Ok(a) => DnsResult { name: (*n).into(), ok: true, ms: Some(t.elapsed().as_millis() as u64), addresses: a.filter(|x| x.is_ipv4()).map(|x| x.ip().to_string()).take(3).collect() },
                    Err(_) => DnsResult { name: (*n).into(), ok: false, ms: None, addresses: vec![] },
                }
            })
            .collect();
        Ok(QualityReport { results, dns })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alvos_validos_e_invalidos() {
        assert_eq!(valid_target(" 8.8.8.8 ").unwrap(), "8.8.8.8");
        assert_eq!(valid_target("WWW.Microsoft.com").unwrap(), "www.microsoft.com");
        for bad in ["", "-n 100 x", "a b", "x;calc", "x&y", "192.168.001.1", "..", "a..b", "\"x\""] {
            assert!(valid_target(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn ferramentas_com_argumentos_fixos() {
        assert!(plan("ping", None).is_err(), "ping exige alvo");
        let (exe, args, _) = plan("tracert", Some("1.1.1.1")).unwrap();
        assert_eq!(exe, "TRACERT.EXE");
        assert_eq!(args.last().unwrap(), "1.1.1.1");
        assert_eq!(plan("flushdns", None).unwrap().1, vec!["/flushdns"]);
        assert!(plan("netsh", None).is_err(), "nada fora da lista");
    }

    #[test]
    fn estatisticas_de_ping() {
        let r = stats("x", "1.1.1.1", 4, &[10, 20, 10, 20]);
        assert_eq!((r.loss_percent, r.avg_ms, r.jitter_ms, r.verdict), (0.0, Some(15), Some(10), "boa"));
        assert_eq!(stats("x", "y", 20, &[]).verdict, "sem-resposta");
        assert_eq!(stats("x", "y", 10, &[200, 210, 220]).verdict, "ruim");
        assert_eq!(stats("x", "y", 20, &[30; 19]).loss_percent, 5.0);
    }

    #[test]
    fn nada_altera_a_configuracao_de_rede() {
        for t in ["ipconfig", "flushdns", "ping", "tracert", "pathping", "nslookup", "testnet"] {
            let (_, args, _) = plan(t, Some("1.1.1.1")).unwrap();
            for a in &args {
                assert!(!["/release", "/renew", "/registerdns"].contains(&a.as_str()), "{t}: {a}");
            }
        }
        for proibido in ["Set-Net", "Set-Dns", "netsh", "Disable-", "Restart-NetAdapter"] {
            assert!(!TESTNET.contains(proibido), "{proibido}");
        }
    }
}
