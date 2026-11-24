//! B5 — Rede: adaptadores (IP, máscara, gateway, DNS, DHCP) e teste de conectividade.
//!
//! A leitura dos adaptadores é SOMENTE LEITURA, sem administrador e sem programas externos; o
//! endereço MAC não é lido. O teste de conectividade só roda quando o técnico pede e envia poucos
//! pacotes ICMP (ping), uma conexão TCP e consultas de DNS, SEMPRE para alvos escolhidos pelo
//! backend: o gateway e os servidores DNS configurados, dois resolvedores públicos fixos
//! (1.1.1.1 e 8.8.8.8) e dois nomes conhecidos. A interface não informa endereços, então o teste
//! não pode ser usado para varrer a rede. Nenhuma configuração de rede é alterada.

mod parse;
pub(crate) mod win;

use parse::{average_ms, pick_targets, DNS_NAMES, PUBLIC_PING, PUBLIC_TCP};
use serde::Serialize;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::mpsc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const PING_COUNT: u32 = 3;
const PING_TIMEOUT_MS: u32 = 1000;
const TCP_TIMEOUT: Duration = Duration::from_secs(3);
const DNS_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ipv4Entry {
    pub address: String,
    pub mask: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdapterDetail {
    pub name: String,
    pub description: Option<String>,
    /// "ethernet" | "wifi" | "virtual" | "outro"
    pub kind: &'static str,
    pub connected: Option<bool>,
    pub ipv4: Vec<Ipv4Entry>,
    /// IPv6 sem endereços link-local.
    pub ipv6: Vec<String>,
    pub gateways: Vec<String>,
    pub dns: Vec<String>,
    pub dhcp: Option<bool>,
    pub dhcp_server: Option<String>,
    pub link_speed_bps: Option<u64>,
    pub dns_suffix: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdapterReport {
    pub read_at_ms: u64,
    pub computer: Option<String>,
    pub adapters: Vec<AdapterDetail>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    /// "gateway" | "dns-server" | "internet" | "name"
    pub group: &'static str,
    pub label: String,
    /// "ping" | "tcp" | "dns"
    pub method: &'static str,
    pub target: String,
    pub ok: bool,
    /// Tempo médio de resposta, quando houve resposta.
    pub latency_ms: Option<u32>,
    pub sent: u32,
    pub received: u32,
    /// Motivo da falha ou informação extra (ex.: endereço resolvido).
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectivityReport {
    pub started_at_ms: u64,
    pub duration_ms: u64,
    pub results: Vec<TestResult>,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Lista os adaptadores (somente leitura), em uma thread de bloqueio.
#[tauri::command]
pub async fn list_network_adapters() -> Result<AdapterReport, String> {
    tauri::async_runtime::spawn_blocking(|| {
        win::read_adapters().map(|adapters| AdapterReport {
            read_at_ms: now_ms(),
            computer: crate::system::identity::read_computer_name().ok(),
            adapters,
        })
    })
    .await
    .map_err(|e| format!("Falha ao ler os adaptadores de rede: {e}"))?
}

fn ping_result(group: &'static str, label: String, ip: Ipv4Addr) -> TestResult {
    let o = win::ping(ip, PING_COUNT, PING_TIMEOUT_MS);
    TestResult {
        group,
        label,
        method: "ping",
        target: ip.to_string(),
        ok: !o.times.is_empty(),
        latency_ms: average_ms(&o.times),
        sent: o.sent,
        received: o.times.len() as u32,
        detail: if o.times.is_empty() { o.error } else if (o.times.len() as u32) < o.sent { Some("Perda parcial de pacotes.".into()) } else { None },
    }
}

fn tcp_result(label: String, ip: &str, port: u16) -> TestResult {
    let target = format!("{ip}:{port}");
    let started = Instant::now();
    let outcome = target
        .parse::<SocketAddr>()
        .map_err(|e| e.to_string())
        .and_then(|addr| TcpStream::connect_timeout(&addr, TCP_TIMEOUT).map(drop).map_err(|e| e.to_string()));
    let ok = outcome.is_ok();
    TestResult {
        group: "internet",
        label,
        method: "tcp",
        target,
        ok,
        latency_ms: ok.then(|| started.elapsed().as_millis() as u32),
        sent: 1,
        received: ok as u32,
        detail: outcome.err().map(|e| format!("Conexão recusada ou sem resposta ({e}).")),
    }
}

/// Resolve o nome com o resolvedor do Windows, com limite de tempo (a chamada em si não tem).
fn dns_result(host: &'static str) -> TestResult {
    let started = Instant::now();
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send((host, 443u16).to_socket_addrs().map(|it| it.map(|a| a.ip()).collect::<Vec<IpAddr>>()));
    });
    let outcome = match rx.recv_timeout(DNS_TIMEOUT) {
        Ok(Ok(ips)) if !ips.is_empty() => Ok(ips[0].to_string()),
        Ok(Ok(_)) => Err("O DNS não retornou nenhum endereço.".to_string()),
        Ok(Err(e)) => Err(format!("Não foi possível resolver o nome ({e}).")),
        Err(_) => Err("O DNS não respondeu a tempo.".to_string()),
    };
    TestResult {
        group: "name",
        label: format!("Resolver {host}"),
        method: "dns",
        target: host.to_string(),
        ok: outcome.is_ok(),
        latency_ms: outcome.is_ok().then(|| started.elapsed().as_millis() as u32),
        sent: 1,
        received: outcome.is_ok() as u32,
        detail: Some(match &outcome {
            Ok(ip) => format!("Resolvido para {ip}."),
            Err(e) => e.clone(),
        }),
    }
}

fn run_tests() -> ConnectivityReport {
    let started = Instant::now();
    let started_at_ms = now_ms();
    let adapters = win::read_adapters().unwrap_or_default();
    let parsed: Vec<(bool, Vec<IpAddr>, Vec<IpAddr>)> = adapters
        .iter()
        .map(|a| {
            let ips = |v: &[String]| v.iter().filter_map(|s| s.parse::<IpAddr>().ok()).collect::<Vec<_>>();
            (a.connected == Some(true) && a.kind != "virtual", ips(&a.gateways), ips(&a.dns))
        })
        .collect();
    let targets = pick_targets(&parsed);

    // Todos os testes em paralelo: o tempo total é o do mais lento, não a soma.
    let mut results: Vec<TestResult> = std::thread::scope(|s| {
        let mut jobs: Vec<std::thread::ScopedJoinHandle<TestResult>> = Vec::new();
        for g in &targets.gateways {
            let g = *g;
            jobs.push(s.spawn(move || ping_result("gateway", "Roteador (gateway)".into(), g)));
        }
        for d in &targets.dns {
            let d = *d;
            jobs.push(s.spawn(move || ping_result("dns-server", "Servidor DNS configurado".into(), d)));
        }
        for (ip, who) in PUBLIC_PING {
            let ip: Ipv4Addr = ip.parse().expect("alvo público fixo");
            jobs.push(s.spawn(move || ping_result("internet", format!("Internet — {who}"), ip)));
        }
        jobs.push(s.spawn(|| tcp_result(format!("Internet — {}", PUBLIC_TCP.2), PUBLIC_TCP.0, PUBLIC_TCP.1)));
        for name in DNS_NAMES {
            jobs.push(s.spawn(move || dns_result(name)));
        }
        jobs.into_iter().filter_map(|j| j.join().ok()).collect()
    });
    // Ordem estável de exibição.
    let rank = |g: &str| ["gateway", "dns-server", "internet", "name"].iter().position(|x| *x == g).unwrap_or(9);
    results.sort_by_key(|r| rank(r.group));
    ConnectivityReport { started_at_ms, duration_ms: started.elapsed().as_millis() as u64, results }
}

/// Executa o teste de conectividade (só quando o técnico pede), em uma thread de bloqueio.
#[tauri::command]
pub async fn run_connectivity_test() -> Result<ConnectivityReport, String> {
    tauri::async_runtime::spawn_blocking(run_tests)
        .await
        .map_err(|e| format!("Falha ao executar o teste de conectividade: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn leitura_real_dos_adaptadores_sem_mac() {
        let adapters = win::read_adapters().expect("o Windows deve listar os adaptadores");
        let json = serde_json::to_string(&adapters).unwrap().to_lowercase();
        for proibido in ["physicaladdress", "macaddress", "\"mac\""] {
            assert!(!json.contains(proibido), "campo proibido: {proibido}");
        }
        for a in &adapters {
            assert!(!a.name.is_empty());
            assert!(a.ipv4.iter().all(|i| i.address.parse::<Ipv4Addr>().is_ok()));
        }
    }

    /// Ping REAL para o próprio computador (não depende de internet).
    #[cfg(windows)]
    #[test]
    fn ping_no_proprio_computador_responde() {
        let r = ping_result("gateway", "teste".into(), Ipv4Addr::LOCALHOST);
        assert!(r.ok && r.received == PING_COUNT, "{r:?}");
        assert!(r.latency_ms.is_some());
    }

    #[test]
    fn tcp_em_porta_fechada_local_falha_com_motivo() {
        // Porta reservada e sem serviço no loopback.
        let r = tcp_result("teste".into(), "127.0.0.1", 9);
        assert!(!r.ok && r.latency_ms.is_none() && r.detail.is_some(), "{r:?}");
    }

    #[test]
    fn alvos_publicos_sao_enderecos_validos() {
        for (ip, _) in PUBLIC_PING {
            assert!(ip.parse::<Ipv4Addr>().is_ok());
        }
        assert!(PUBLIC_TCP.0.parse::<Ipv4Addr>().is_ok());
    }

    /// Teste REAL com internet: `cargo test --lib imprime_teste_de_rede -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_teste_de_rede() {
        let r = run_tests();
        println!("{} ms", r.duration_ms);
        for t in r.results {
            println!("{:<10} {:<34} {:<5} {:<22} ok={} lat={:?} {}/{} {:?}", t.group, t.label, t.method, t.target, t.ok, t.latency_ms, t.received, t.sent, t.detail);
        }
    }

    #[test]
    #[ignore]
    fn imprime_adaptadores() {
        for a in win::read_adapters().unwrap() {
            println!("{a:#?}");
        }
    }
}
