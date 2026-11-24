//! E — funções puras (sem acesso ao sistema): validação do que vem da interface e interpretação do JSON dos scripts.

use serde::Serialize;
use serde_json::Value;
use std::net::Ipv4Addr;

/// Nome de impressora aceito: 1–200 caracteres, sem caracteres de controle. Ele só chega ao PowerShell por
/// variável de ambiente e é comparado por igualdade exata (nunca vira código nem curinga).
pub fn printer_name(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    if name.is_empty() || name.chars().count() > 200 || name.chars().any(char::is_control) {
        return Err("Nome de impressora inválido.".into());
    }
    Ok(name.to_string())
}

/// Nome de driver: mesmas regras do nome da impressora.
pub fn driver_name(raw: &str) -> Result<String, String> {
    printer_name(raw).map_err(|_| "Nome de driver inválido.".into())
}

/// IPv4 de impressora: quatro números de 0 a 255, sem zeros à esquerda, e não pode ser 0.0.0.0,
/// broadcast, loopback nem multicast.
pub fn printer_ip(raw: &str) -> Result<Ipv4Addr, String> {
    let s = raw.trim();
    let ip: Ipv4Addr = s.parse().map_err(|_| format!("\"{s}\" não é um endereço IP válido (ex.: 192.168.0.50)."))?;
    if s.split('.').any(|p| p.len() > 1 && p.starts_with('0')) {
        return Err("Escreva o IP sem zeros à esquerda (ex.: 192.168.0.5).".into());
    }
    if ip.is_unspecified() || ip.is_broadcast() || ip.is_loopback() || ip.is_multicast() {
        return Err(format!("{ip} não pode ser usado como IP de impressora."));
    }
    Ok(ip)
}

/// Nome da porta TCP/IP criada pelo app para um IP (o mesmo padrão do Windows: "IP_192.168.0.50").
pub fn port_name_for(ip: Ipv4Addr) -> String {
    format!("IP_{ip}")
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    /// "info" | "success" | "warning" | "error"
    pub level: &'static str,
    pub message: String,
}

fn level(v: &Value) -> &'static str {
    match v.as_str() {
        Some("success") => "success",
        Some("warning") => "warning",
        Some("error") => "error",
        _ => "info",
    }
}

fn text(v: &Value) -> Option<String> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(|s| s.chars().take(500).collect())
}

fn items(v: &Value) -> Vec<Value> {
    match v {
        Value::Array(a) => a.clone(),
        Value::Object(_) => vec![v.clone()],
        _ => Vec::new(),
    }
}

/// Resultado comum das ações: `ok`, passos para o registro de atividades e campos extras.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionOutcome {
    pub ok: bool,
    pub steps: Vec<Step>,
    /// Campos extras da ação (ex.: `removed` na limpeza da fila), já validados.
    pub data: Value,
}

pub fn parse_outcome(json: &str) -> Result<ActionOutcome, String> {
    let v: Value = serde_json::from_str(json.trim()).map_err(|_| "Resposta inválida do Windows.".to_string())?;
    let ok = v["ok"].as_bool().ok_or("Resposta inválida do Windows.")?;
    let steps = items(&v["steps"])
        .iter()
        .filter_map(|s| text(&s["message"]).map(|message| Step { level: level(&s["level"]), message }))
        .collect();
    let mut data = serde_json::Map::new();
    if let Some(n) = v["removed"].as_u64() {
        data.insert("removed".into(), n.into());
    }
    if let Some(n) = v["count"].as_u64() {
        data.insert("count".into(), n.into());
    }
    Ok(ActionOutcome { ok, steps, data: Value::Object(data) })
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JobCount {
    pub total: u32,
    /// Trabalhos com erro, bloqueados, offline, sem papel ou excluindo há muito tempo.
    pub problem: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PrinterInfo {
    pub name: String,
    pub driver: Option<String>,
    pub port: Option<String>,
    /// IP quando a porta é TCP/IP com endereço IPv4.
    pub ip: Option<String>,
    /// Endereço da porta quando não é um IPv4 (ex.: nome de host).
    pub host: Option<String>,
    pub shared: bool,
    /// Impressora de rede (conectada a um compartilhamento de outro computador).
    pub network: bool,
    pub is_default: bool,
    pub work_offline: bool,
    /// Texto do Windows para o status (ex.: "Normal", "Offline", "Error").
    pub status: Option<String>,
    /// Código PrinterStatus do Win32_Printer (3 = ociosa, 4 = imprimindo…).
    pub printer_status: Option<u32>,
    /// Código DetectedErrorState do Win32_Printer (0/2 = sem erro).
    pub error_state: Option<u32>,
    pub jobs: JobCount,
    /// SNMP ativado na porta TCP/IP (`None` = não é porta TCP/IP).
    pub snmp: Option<bool>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ServiceInfo {
    pub name: String,
    pub display_name: Option<String>,
    /// "Running" | "Stopped" | … | "NotFound"
    pub status: String,
    /// "Automatic" | "Manual" | "Disabled" | …
    pub start_type: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub elevated: bool,
    pub printers: Vec<PrinterInfo>,
    pub services: Vec<ServiceInfo>,
    /// Arquivos na pasta do spool (trabalhos presos), quando foi possível contar.
    pub spool_files: Option<u32>,
    pub read_at_ms: u64,
}

fn u32_of(v: &Value) -> Option<u32> {
    v.as_u64().and_then(|n| u32::try_from(n).ok())
}

pub fn parse_scan(json: &str, elevated: bool, read_at_ms: u64) -> Result<ScanReport, String> {
    let v: Value = serde_json::from_str(json.trim()).map_err(|_| "Resposta inválida do Windows ao listar as impressoras.".to_string())?;
    let printers = items(&v["printers"])
        .iter()
        .filter_map(|p| {
            let name = text(&p["name"])?;
            let address = text(&p["address"]);
            let ip = address.as_deref().and_then(|a| printer_ip(a).ok()).map(|ip| ip.to_string());
            let host = if ip.is_none() { address } else { None };
            Some(PrinterInfo {
                name,
                driver: text(&p["driver"]),
                port: text(&p["port"]),
                ip,
                host,
                shared: p["shared"].as_bool().unwrap_or(false),
                network: p["network"].as_bool().unwrap_or(false),
                is_default: p["isDefault"].as_bool().unwrap_or(false),
                work_offline: p["workOffline"].as_bool().unwrap_or(false),
                status: text(&p["status"]),
                printer_status: u32_of(&p["printerStatus"]),
                error_state: u32_of(&p["errorState"]),
                jobs: JobCount { total: u32_of(&p["jobs"]).unwrap_or(0), problem: u32_of(&p["problemJobs"]).unwrap_or(0) },
                snmp: p["snmp"].as_bool(),
            })
        })
        .collect();
    let services = items(&v["services"])
        .iter()
        .filter_map(|s| {
            Some(ServiceInfo {
                name: text(&s["name"])?,
                display_name: text(&s["displayName"]),
                status: text(&s["status"]).unwrap_or_else(|| "NotFound".into()),
                start_type: text(&s["startType"]),
            })
        })
        .collect();
    Ok(ScanReport { elevated, printers, services, spool_files: u32_of(&v["spoolFiles"]), read_at_ms })
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DriverInfo {
    pub name: String,
    /// Impressoras que usam este driver.
    pub used_by: u32,
    /// Driver do próprio Windows (fabricante Microsoft): nunca é oferecido para remoção.
    pub builtin: bool,
}

pub fn parse_drivers(json: &str) -> Result<Vec<DriverInfo>, String> {
    let v: Value = serde_json::from_str(json.trim()).map_err(|_| "Resposta inválida do Windows ao listar os drivers.".to_string())?;
    // O mesmo driver pode aparecer duas vezes (x64 e x86): fica um item por nome, somando o uso.
    let mut out: Vec<DriverInfo> = Vec::new();
    for d in items(&v["drivers"]) {
        let Some(name) = text(&d["name"]) else { continue };
        let used_by = u32_of(&d["usedBy"]).unwrap_or(0);
        let builtin = d["builtin"].as_bool().unwrap_or(false);
        match out.iter_mut().find(|x| x.name == name) {
            Some(x) => {
                x.used_by = x.used_by.max(used_by);
                x.builtin |= builtin;
            }
            None => out.push(DriverInfo { name, used_by, builtin }),
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ip_valido_e_invalido() {
        assert_eq!(printer_ip(" 192.168.0.50 ").unwrap().to_string(), "192.168.0.50");
        for bad in ["", "192.168.0", "192.168.0.256", "192.168.000.5", "0.0.0.0", "255.255.255.255", "127.0.0.1", "224.0.0.1", "1.2.3.4; rm", "abc"] {
            assert!(printer_ip(bad).is_err(), "deveria recusar {bad:?}");
        }
    }

    #[test]
    fn nome_de_impressora() {
        assert_eq!(printer_name("  HP LaserJet [Sala 2] ").unwrap(), "HP LaserJet [Sala 2]");
        assert!(printer_name("").is_err());
        assert!(printer_name("a\nb").is_err());
        assert!(printer_name(&"x".repeat(201)).is_err());
    }

    #[test]
    fn porta_por_ip() {
        assert_eq!(port_name_for("10.0.0.7".parse().unwrap()), "IP_10.0.0.7");
    }

    #[test]
    fn varredura_com_uma_impressora_vindo_como_objeto() {
        let json = r#"{"printers":{"name":"HP 1102","driver":"HP LaserJet","port":"IP_192.168.0.50","address":"192.168.0.50","shared":false,"network":false,"isDefault":true,"workOffline":true,"status":"Offline","printerStatus":7,"errorState":9,"jobs":3,"problemJobs":2,"snmp":true},
            "services":[{"name":"Spooler","displayName":"Spooler de Impressão","status":"Running","startType":"Automatic"},{"name":"SSDPSRV","status":"Stopped","startType":"Manual"}],"spoolFiles":4}"#;
        let r = parse_scan(json, true, 1).unwrap();
        assert_eq!(r.printers.len(), 1);
        let p = &r.printers[0];
        assert_eq!(p.ip.as_deref(), Some("192.168.0.50"));
        assert!(p.work_offline && p.is_default);
        assert_eq!(p.jobs, JobCount { total: 3, problem: 2 });
        assert_eq!(p.snmp, Some(true));
        assert_eq!(r.services[0].status, "Running");
        assert_eq!(r.spool_files, Some(4));
    }

    #[test]
    fn porta_com_nome_de_host_nao_vira_ip() {
        let json = r#"{"printers":[{"name":"X","address":"impressora.local"},{"name":"USB","port":"USB001"}],"services":[]}"#;
        let r = parse_scan(json, false, 1).unwrap();
        assert_eq!(r.printers[0].ip, None);
        assert_eq!(r.printers[0].host.as_deref(), Some("impressora.local"));
        assert_eq!(r.printers[1].port.as_deref(), Some("USB001"));
        assert_eq!(r.printers[1].snmp, None);
    }

    #[test]
    fn resultado_de_acao() {
        let o = parse_outcome(r#"{"ok":true,"steps":[{"level":"success","message":"Spooler parado."},{"level":"x","message":"Outro"}],"removed":5}"#).unwrap();
        assert!(o.ok);
        assert_eq!(o.steps.len(), 2);
        assert_eq!(o.steps[1].level, "info");
        assert_eq!(o.data["removed"], 5);
        assert!(parse_outcome("lixo").is_err());
        assert!(parse_outcome(r#"{"steps":[]}"#).is_err(), "sem ok não é aceito");
    }

    #[test]
    fn drivers() {
        let d = parse_drivers(r#"{"drivers":[{"name":"HP Universal","usedBy":0,"builtin":false},{"name":"Microsoft Print to PDF","usedBy":1,"builtin":true},{"name":"HP Universal","usedBy":0}]}"#).unwrap();
        assert_eq!(d.len(), 2, "x64 e x86 com o mesmo nome viram um item");
        assert_eq!(d[0].used_by, 0);
        assert!(!d[0].builtin && d[1].builtin);
    }
}
