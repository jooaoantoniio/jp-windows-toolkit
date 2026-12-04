//! F6 — análise dos serviços do Windows.
//!
//! Cada serviço recebe uma categoria por um catálogo FIXO (essenciais, segurança, rede, corporativos,
//! opcionais e outros). Só os da categoria "opcionais" podem ter o tipo de inicialização alterado, um por
//! vez, com confirmação na interface; nada é desativado automaticamente. O tipo anterior vai para o
//! histórico antes da alteração (restauração pela tela F9). Serviços de terceiros (fora da pasta do
//! Windows) ficam em "corporativos": podem ser ERP, VPN, impressão ou suporte remoto e não são alterados.

use super::history::{self, Change};
use super::{blocking, items, op_error, parse_json, require_admin, text, OP_SERVICES};
use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::time::Duration;
use tauri::AppHandle;

pub(crate) const SCAN: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$rows = foreach ($s in @(Get-CimInstance -ClassName Win32_Service)) {
  $mode = [string]$s.StartMode
  if ($mode -eq 'Auto' -and $s.DelayedAutoStart) { $mode = 'Delayed' }
  [pscustomobject]@{ name = [string]$s.Name; display = [string]$s.DisplayName; state = [string]$s.State; mode = $mode; description = [string]$s.Description; path = [string]$s.PathName }
}
ConvertTo-Json -InputObject @($rows) -Compress -Depth 2
"#;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ServiceInfo {
    pub name: String,
    pub display_name: String,
    /// "Running" | "Stopped" | ...
    pub state: String,
    /// "auto" | "delayed-auto" | "demand" | "disabled" | "unknown"
    pub start: &'static str,
    pub description: Option<String>,
    /// "essenciais" | "seguranca" | "rede" | "corporativos" | "opcionais" | "outros"
    pub category: &'static str,
    /// Só os opcionais podem ser alterados pelo app.
    pub changeable: bool,
    pub impact: &'static str,
    pub recommendation: String,
}

const ESSENTIAL: &[&str] = &[
    "RpcSs", "RpcEptMapper", "DcomLaunch", "LSM", "Winmgmt", "EventLog", "PlugPlay", "Power", "ProfSvc", "Schedule", "SamSs", "CryptSvc", "BrokerInfrastructure",
    "SystemEventsBroker", "TimeBrokerSvc", "CoreMessagingRegistrar", "UserManager", "Themes", "AudioSrv", "Audiosrv", "AudioEndpointBuilder", "Appinfo", "gpsvc",
    "TrustedInstaller", "msiserver", "wuauserv", "UsoSvc", "BITS", "DoSvc", "WaaSMedicSvc", "StateRepository", "AppXSvc", "ClipSVC", "sppsvc", "DeviceInstall",
    "DsmSvc", "ShellHWDetection", "CDPUserSvc", "WpnUserService", "OneSyncSvc", "cbdhsvc", "FontCache", "EventSystem", "SENS", "KeyIso", "VaultSvc", "camsvc", "TokenBroker", "StorSvc", "VSS", "swprv", "seclogon",
    "CDPSvc", "TabletInputService", "TextInputManagementService", "WpnService", "DispBrokerDesktopSvc", "DisplayEnhancementService", "hidserv", "SgrmBroker",
];
const SECURITY: &[&str] = &[
    "WinDefend", "WdNisSvc", "Sense", "SecurityHealthService", "wscsvc", "mpssvc", "BFE", "EFS", "SamSs", "Netlogon", "VaultSvc", "wbiosrvc", "WbioSrvc",
    "NgcSvc", "NgcCtnrSvc", "webthreatdefsvc", "webthreatdefusersvc", "MDCoreSvc", "BDESVC", "SCardSvr", "ScDeviceEnum", "CertPropSvc",
];
const NETWORK: &[&str] = &[
    "Dhcp", "Dnscache", "NlaSvc", "nsi", "netprofm", "LanmanWorkstation", "LanmanServer", "WlanSvc", "WwanSvc", "iphlpsvc", "RasMan", "RasAuto", "IKEEXT",
    "PolicyAgent", "WinHttpAutoProxySvc", "netman", "NcbService", "Netman", "lmhosts", "FDResPub", "fdPHost", "SSDPSRV", "upnphost", "SharedAccess",
    "Wcmsvc", "WcmSvc", "dot3svc", "NetSetupSvc", "NcdAutoSetup", "Eaphost", "SstpSvc", "RmSvc", "WinRM", "icssvc", "lltdsvc", "BthAvctpSvc", "bthserv",
];
const CORPORATE: &[&str] = &[
    "Netlogon", "W32Time", "Spooler", "PrintNotify", "TermService", "SessionEnv", "UmRdpService", "RemoteAccess", "RemoteRegistry", "CscService",
    "ccmexec", "CmRcService", "IntuneManagementExtension", "dmwappushservice", "DmEnrollmentSvc", "AppIDSvc", "AppMgmt", "Wecsvc", "wmiApSrv",
];

/// Opcionais: (nome, impacto, recomendação). Revisáveis; nenhum é alterado sem pedido do técnico.
const OPTIONAL: &[(&str, &str, &str)] = &[
    ("DiagTrack", "medio", "Telemetria. Em PCs domésticos pode ficar Manual. Em empresas, siga a política de TI."),
    ("MapsBroker", "baixo", "Mapas baixados. Pode ficar Manual se o app Mapas não é usado."),
    ("lfsvc", "baixo", "Geolocalização. Pode ficar Manual se nenhum app usa localização."),
    ("RetailDemo", "baixo", "Modo de demonstração de loja. Pode ficar Desativado."),
    ("Fax", "baixo", "Fax. Pode ficar Manual se o PC não envia fax."),
    ("XblAuthManager", "baixo", "Xbox Live. Pode ficar Manual se não há jogos da Xbox/Microsoft Store."),
    ("XblGameSave", "baixo", "Salvamento de jogos Xbox. Pode ficar Manual se não há jogos."),
    ("XboxNetApiSvc", "baixo", "Rede Xbox Live. Pode ficar Manual se não há jogos."),
    ("XboxGipSvc", "baixo", "Acessórios Xbox. Pode ficar Manual se não há controle Xbox."),
    ("WMPNetworkSvc", "baixo", "Compartilhamento do Windows Media Player. Pode ficar Manual."),
    ("PhoneSvc", "baixo", "Telefonia (Seu Telefone). Pode ficar Manual se não é usado."),
    ("wisvc", "baixo", "Programa Windows Insider. Pode ficar Manual fora do Insider."),
    ("WerSvc", "baixo", "Relatório de Erros. Manual é o padrão; mantenha para diagnóstico."),
    ("PcaSvc", "baixo", "Assistente de Compatibilidade de Programas. Pode ficar Manual."),
    ("TrkWks", "baixo", "Rastreamento de links (atalhos em rede). Pode ficar Manual em PC doméstico."),
    ("SEMgrSvc", "baixo", "Pagamentos e NFC. Pode ficar Manual se não há NFC."),
    ("WalletService", "baixo", "Carteira. Pode ficar Manual."),
    ("AJRouter", "baixo", "AllJoyn (dispositivos IoT). Pode ficar Manual."),
    ("wercplsupport", "baixo", "Painel de relatórios de problemas. Pode ficar Manual."),
    ("diagnosticshub.standardcollector.service", "baixo", "Coletor do Visual Studio. Pode ficar Manual."),
    ("SysMain", "medio", "SysMain (Superfetch). Em HD acelera a abertura de programas: mantenha. Em SSD com pouca RAM pode ficar Manual."),
    ("WSearch", "medio", "Indexação da pesquisa. Mantenha se usa a busca do Explorador ou do Outlook. Em HD lento pode ficar Manual (Atrasado)."),
];

fn start_of(mode: &str) -> &'static str {
    match mode {
        "Auto" => "auto",
        "Delayed" => "delayed-auto",
        "Manual" => "demand",
        "Disabled" => "disabled",
        _ => "unknown",
    }
}

pub fn start_label(start: &str) -> &'static str {
    match start {
        "auto" => "Automático",
        "delayed-auto" => "Automático (atraso)",
        "demand" => "Manual",
        "disabled" => "Desativado",
        _ => "Desconhecido",
    }
}

/// Categoria, impacto e recomendação de um serviço (função pura).
pub fn classify(name: &str, path: &str) -> (&'static str, &'static str, String) {
    let has = |list: &[&str]| list.iter().any(|n| n.eq_ignore_ascii_case(name));
    if has(SECURITY) {
        return ("seguranca", "alto", "Segurança: nunca desativar.".into());
    }
    if has(ESSENTIAL) {
        return ("essenciais", "alto", "Essencial ao Windows: manter como está.".into());
    }
    if has(NETWORK) {
        return ("rede", "alto", "Rede: manter. Desativar pode cortar a conexão, VPN ou compartilhamentos.".into());
    }
    if has(CORPORATE) {
        return ("corporativos", "alto", "Domínio, impressão, acesso remoto ou gerenciamento: manter.".into());
    }
    if let Some((_, impact, rec)) = OPTIONAL.iter().find(|(n, _, _)| n.eq_ignore_ascii_case(name)) {
        return ("opcionais", impact, (*rec).into());
    }
    // Per-user services do Windows têm sufixo "_<hex>": seguem a categoria do serviço base.
    if let Some((base, suffix)) = name.rsplit_once('_') {
        if suffix.len() >= 4 && suffix.chars().all(|c| c.is_ascii_hexdigit()) {
            let (cat, impact, rec) = classify(base, path);
            if cat != "outros" {
                return (if cat == "opcionais" { "outros" } else { cat }, impact, rec);
            }
        }
    }
    let p = path.to_lowercase();
    if !p.is_empty() && !p.contains("\\windows\\") && !p.contains("%systemroot%") {
        return ("corporativos", "medio", "Programa de terceiros (pode ser ERP, VPN, impressão, suporte remoto ou antivírus): revise com o responsável antes de mudar.".into());
    }
    ("outros", "baixo", "Serviço do Windows sem recomendação: manter como está.".into())
}

pub(crate) fn parse(json: &str) -> Result<Vec<ServiceInfo>, OpError> {
    let v = parse_json(json)?;
    let mut out: Vec<ServiceInfo> = items(&v)
        .iter()
        .filter_map(|s| {
            let name = text(&s["name"])?;
            let path = text(&s["path"]).unwrap_or_default();
            let (category, impact, recommendation) = classify(&name, &path);
            Some(ServiceInfo {
                display_name: text(&s["display"]).unwrap_or_else(|| name.clone()),
                state: text(&s["state"]).unwrap_or_else(|| "Unknown".into()),
                start: start_of(s["mode"].as_str().unwrap_or("")),
                description: text(&s["description"]),
                category,
                changeable: category == "opcionais",
                impact,
                recommendation,
                name,
            })
        })
        .collect();
    out.sort_by(|a, b| a.display_name.to_lowercase().cmp(&b.display_name.to_lowercase()));
    Ok(out)
}

pub(crate) fn scan() -> Result<Vec<ServiceInfo>, OpError> {
    parse(&crate::ps::run_powershell(SCAN, Duration::from_secs(60), &[])?)
}

#[tauri::command]
pub async fn perf_services_list() -> Result<Vec<ServiceInfo>, OpError> {
    blocking(scan).await
}

/// Nome de serviço: só letras, números, `_`, `.` e `-` (nunca chega a um shell; o `sc.exe` recebe argumentos separados).
fn valid_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 256 && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
}

/// Aplica o tipo de início com o `sc.exe config` (também usado pela restauração).
pub(crate) fn apply_start(name: &str, start: &str) -> Result<(), OpError> {
    if !valid_name(name) {
        return Err(op_error("INVALID_INPUT", "Nome de serviço inválido.", false));
    }
    if !matches!(start, "auto" | "delayed-auto" | "demand" | "disabled") {
        return Err(op_error("INVALID_INPUT", "Tipo de inicialização inválido.", false));
    }
    require_admin("Alterar serviços")?;
    let out = super::run_exe("sc.exe", &["config", name, "start=", start], Duration::from_secs(30), None)?;
    if out.ok {
        Ok(())
    } else {
        Err(op_error("SERVICE_FAILED", format!("O Windows recusou a alteração de {name}: {}", out.text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect::<String>()), true))
    }
}

/// Muda o tipo de início de UM serviço opcional. O nome é conferido numa leitura nova.
#[tauri::command]
pub async fn perf_service_set(app: AppHandle, name: String, start: String) -> Result<Vec<ServiceInfo>, OpError> {
    if !valid_name(&name) {
        return Err(op_error("INVALID_INPUT", "Nome de serviço inválido.", false));
    }
    let start: &'static str = match start.as_str() {
        "auto" => "auto",
        "delayed-auto" => "delayed-auto",
        "demand" => "demand",
        "disabled" => "disabled",
        _ => return Err(op_error("INVALID_INPUT", "Tipo de inicialização inválido.", false)),
    };
    require_admin("Alterar serviços")?;
    blocking(move || {
        let list = scan()?;
        let s = list.iter().find(|s| s.name.eq_ignore_ascii_case(&name)).ok_or_else(|| op_error("NOT_FOUND", "O serviço não existe mais. Atualize a lista.", true))?;
        if !s.changeable {
            return Err(op_error("PROTECTED", format!("{} é da categoria '{}' e não é alterado pelo app.", s.display_name, s.category), false));
        }
        if s.start == start {
            return Ok(list);
        }
        if s.start == "unknown" {
            return Err(op_error("READ_FAILED", "Tipo de inicialização atual desconhecido: nada foi alterado.", false));
        }
        let mut c = Change::new("servico", &s.name, &format!("Serviço {} ({}): {} → {}", s.display_name, s.name, start_label(s.start), start_label(start)));
        c.before = Some(s.start.into());
        c.after = Some(start.into());
        c.revertable = true;
        history::record(c)?;
        apply_start(&s.name, start)?;
        let _ = emit_log(&app, LogLevel::Success, format!("[F6] {}: {} → {} (vale a partir da próxima inicialização).", s.display_name, start_label(s.start), start_label(start)), Some(OP_SERVICES));
        scan()
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protecoes_pedidas() {
        for n in ["WinDefend", "mpssvc", "wuauserv", "Dhcp", "Dnscache", "Audiosrv", "Spooler", "Netlogon", "gpsvc", "BFE"] {
            let (cat, _, _) = classify(n, "C:\\Windows\\system32\\svchost.exe");
            assert_ne!(cat, "opcionais", "{n} nunca pode ser alterável");
            assert_ne!(cat, "outros", "{n} precisa de categoria");
        }
        assert_eq!(classify("WinDefend", "").0, "seguranca");
        assert_eq!(classify("Spooler", "").0, "corporativos");
    }

    #[test]
    fn opcionais_e_terceiros() {
        assert_eq!(classify("DiagTrack", "C:\\Windows\\System32\\svchost.exe").0, "opcionais");
        assert_eq!(classify("ERPAgent", "\"C:\\Program Files\\ERP\\agent.exe\"").0, "corporativos", "terceiros ficam protegidos");
        assert_eq!(classify("XblGameSave_1a2b3", "").0, "outros", "serviço por usuário não é alterado");
        assert_eq!(classify("CDPUserSvc_1a2b3", "").0, "essenciais");
    }

    #[test]
    fn so_opcionais_sao_alteraveis() {
        let json = r#"[{"name":"DiagTrack","display":"Telemetria","state":"Running","mode":"Auto","path":"C:\\Windows\\System32\\svchost.exe"},{"name":"WinDefend","display":"Defender","state":"Running","mode":"Delayed"}]"#;
        let l = parse(json).unwrap();
        let d = l.iter().find(|s| s.name == "DiagTrack").unwrap();
        let w = l.iter().find(|s| s.name == "WinDefend").unwrap();
        assert!(d.changeable && !w.changeable);
        assert_eq!(w.start, "delayed-auto");
    }

    #[test]
    fn nome_validado_antes_do_sc() {
        assert!(valid_name("diagnosticshub.standardcollector.service"));
        for bad in ["", "a b", "x&y", "a\"b", "..\\x"] {
            assert!(!valid_name(bad), "{bad}");
        }
    }

    #[test]
    fn listas_sem_sobreposicao_com_opcionais() {
        for (n, _, _) in OPTIONAL {
            for l in [ESSENTIAL, SECURITY, NETWORK, CORPORATE] {
                assert!(!l.iter().any(|x| x.eq_ignore_ascii_case(n)), "{n} está numa lista protegida e em opcionais");
            }
        }
    }
}
