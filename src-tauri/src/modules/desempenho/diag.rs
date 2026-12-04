//! F1 — diagnóstico completo (somente leitura).
//!
//! Um script fixo lê: Windows, processador, memória, discos físicos (SSD/HDD/NVMe e saúde), volumes,
//! processos que mais usam CPU (amostra de 1 s) e memória, aplicativos em segundo plano, serviços,
//! reinicialização pendente, integridade da imagem (DISM CheckHealth, só como administrador), Defender,
//! antivírus registrados, Firewall e plano de energia. A inicialização vem de `startup::scan`.
//! As atualizações pendentes têm comando próprio (`perf_pending_updates`), porque podem demorar.
//! A nota e as recomendações saem de `score` (funções puras).

use super::score::{self, Assessment};
use super::{blocking, items, num, parse_json, text, uint, OP_DIAG};
use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::time::Duration;
use tauri::AppHandle;

pub(crate) const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Try-Get([scriptblock]$b) { try { & $b } catch { $null } }
$r = [ordered]@{}
$os = Get-CimInstance -ClassName Win32_OperatingSystem
$r.os = [pscustomobject]@{ caption = [string]$os.Caption; version = [string]$os.Version; build = [string]$os.BuildNumber; arch = [string]$os.OSArchitecture
  totalKb = [long]$os.TotalVisibleMemorySize; freeKb = [long]$os.FreePhysicalMemory }
$r.computer = [string]$env:COMPUTERNAME
$cs = Try-Get { Get-CimInstance -ClassName Win32_ComputerSystem }
if ($cs) { $r.model = ("{0} {1}" -f $cs.Manufacturer, $cs.Model).Trim(); $r.domain = [bool]$cs.PartOfDomain; $r.domainName = [string]$cs.Domain }
$r.cpu = @(Get-CimInstance -ClassName Win32_Processor | ForEach-Object { [pscustomobject]@{ name = ([string]$_.Name).Trim(); cores = [int]$_.NumberOfCores; threads = [int]$_.NumberOfLogicalProcessors; mhz = [int]$_.MaxClockSpeed; load = $_.LoadPercentage } })
$r.disks = @(Try-Get { Get-PhysicalDisk | ForEach-Object { [pscustomobject]@{ model = ([string]$_.FriendlyName).Trim(); media = [string]$_.MediaType; bus = [string]$_.BusType; size = [long]$_.Size; health = [string]$_.HealthStatus } } })
$sysLetter = ([string]$env:SystemDrive).TrimEnd(':')
$r.volumes = @(Try-Get { Get-Volume | Where-Object { $_.DriveType -eq 'Fixed' -and $_.DriveLetter } | ForEach-Object { [pscustomobject]@{ letter = [string]$_.DriveLetter; label = [string]$_.FileSystemLabel; fs = [string]$_.FileSystem; size = [long]$_.Size; free = [long]$_.SizeRemaining; system = ([string]$_.DriveLetter -eq $sysLetter) } } })
$sysMedia = Try-Get { [string](@(Get-Partition -DriveLetter $sysLetter | Get-Disk | Get-PhysicalDisk)[0].MediaType) }
$sysBus = Try-Get { [string](@(Get-Partition -DriveLetter $sysLetter | Get-Disk)[0].BusType) }
$r.systemDisk = [pscustomobject]@{ media = $sysMedia; bus = $sysBus }
# CPU por processo: diferença do tempo de CPU numa janela de 1 segundo, dividida pelos processadores lógicos.
$cores = [Environment]::ProcessorCount
$a = @{}; foreach ($p in @(Get-Process)) { try { $a[$p.Id] = $p.TotalProcessorTime.TotalMilliseconds } catch {} }
Start-Sleep -Milliseconds 1000
$procs = @(Get-Process)
$cpuRows = foreach ($p in $procs) {
  try { if ($a.ContainsKey($p.Id) -and $p.Id -ne 0) { [pscustomobject]@{ name = [string]$p.ProcessName; pid = [int]$p.Id; cpu = [math]::Round((($p.TotalProcessorTime.TotalMilliseconds - $a[$p.Id]) / 10 / $cores), 1); mem = [long]$p.WorkingSet64 } } } catch {}
}
$r.topCpu = @($cpuRows | Sort-Object cpu -Descending | Select-Object -First 8)
$r.topMem = @($procs | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 | ForEach-Object { [pscustomobject]@{ name = [string]$_.ProcessName; pid = [int]$_.Id; mem = [long]$_.WorkingSet64 } })
$r.processes = $procs.Count
$session = (Get-Process -Id $PID).SessionId
$bg = @($procs | Where-Object { $_.SessionId -eq $session -and $_.MainWindowHandle -eq 0 })
$r.background = [pscustomobject]@{ count = $bg.Count; top = @($bg | Sort-Object WorkingSet64 -Descending | Select-Object -First 6 | ForEach-Object { [pscustomobject]@{ name = [string]$_.ProcessName; mem = [long]$_.WorkingSet64 } }) }
$svc = @(Get-CimInstance -ClassName Win32_Service)
$r.services = [pscustomobject]@{ total = $svc.Count; running = @($svc | Where-Object { $_.State -eq 'Running' }).Count
  autoStopped = @($svc | Where-Object { $_.StartMode -eq 'Auto' -and $_.State -ne 'Running' -and -not $_.DelayedAutoStart } | ForEach-Object { [string]$_.Name }) }
$pending = @()
if (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending') { $pending += 'Componentes do Windows' }
if (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') { $pending += 'Windows Update' }
$pfro = Try-Get { (Get-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager' -Name PendingFileRenameOperations -ErrorAction Stop).PendingFileRenameOperations }
if ($pfro) { $pending += 'Arquivos aguardando substituição' }
$r.rebootPending = @($pending)
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$r.imageHealth = $null
if ($admin) { $r.imageHealth = Try-Get { [string](Repair-WindowsImage -Online -CheckHealth).ImageHealthState } }
$mp = Try-Get { Get-MpComputerStatus }
if ($mp) { $r.defender = [pscustomobject]@{ service = [bool]$mp.AMServiceEnabled; antivirus = [bool]$mp.AntivirusEnabled; realtime = [bool]$mp.RealTimeProtectionEnabled; signatureAge = [int]$mp.AntivirusSignatureAge } }
$r.antivirus = @(Try-Get { Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | ForEach-Object { [pscustomobject]@{ name = [string]$_.displayName; enabled = ((([int]$_.productState) -shr 12) -band 0xF) -eq 1 } } })
$r.firewall = @(Try-Get { Get-NetFirewallProfile | ForEach-Object { [pscustomobject]@{ name = [string]$_.Name; enabled = ([string]$_.Enabled -eq 'True') } } })
$pc = Join-Path $env:SystemRoot 'System32\powercfg.exe'
$active = Try-Get { (& $pc /getactivescheme) -join ' ' }
if ($active -match '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\s*\(([^)]*)\)') { $r.power = [pscustomobject]@{ guid = $Matches[1].ToLower(); name = $Matches[2].Trim() } }
$r.powerSchemes = @(Try-Get { (& $pc /list) | ForEach-Object { if ($_ -match '([0-9a-fA-F]{8}-[0-9a-fA-F-]{27})\s*\(([^)]*)\)') { [pscustomobject]@{ guid = $Matches[1].ToLower(); name = $Matches[2].Trim() } } } })
$r.battery = @(Try-Get { Get-CimInstance -ClassName Win32_Battery }).Count -gt 0
$r.admin = $admin
ConvertTo-Json -InputObject ([pscustomobject]$r) -Compress -Depth 5
"#;

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProcessUse {
    pub name: String,
    pub pid: Option<u64>,
    pub cpu_percent: Option<f64>,
    pub memory_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DiskInfo {
    pub model: String,
    /// "SSD" | "HDD" | "NVMe" | "Desconhecido"
    pub kind: String,
    pub size_bytes: Option<u64>,
    pub health: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VolumeInfo {
    pub letter: String,
    pub label: Option<String>,
    pub file_system: Option<String>,
    pub size_bytes: u64,
    pub free_bytes: u64,
    pub system: bool,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SecurityInfo {
    /// Defender com proteção em tempo real ligada (`None` = não foi possível ler).
    pub defender_realtime: Option<bool>,
    pub defender_signature_age_days: Option<u64>,
    /// Antivírus registrados na Central de Segurança: (nome, ativo).
    pub antivirus: Vec<(String, bool)>,
    /// Perfis do Firewall: (nome, ligado).
    pub firewall: Vec<(String, bool)>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Diagnosis {
    pub read_at_ms: u64,
    pub computer: String,
    pub model: Option<String>,
    pub domain: Option<String>,
    pub os: String,
    pub os_build: Option<String>,
    pub architecture: Option<String>,
    pub cpu_name: Option<String>,
    pub cpu_cores: Option<u64>,
    pub cpu_threads: Option<u64>,
    pub cpu_mhz: Option<u64>,
    pub ram_total_bytes: Option<u64>,
    pub ram_free_bytes: Option<u64>,
    pub disks: Vec<DiskInfo>,
    pub system_disk_kind: Option<String>,
    pub volumes: Vec<VolumeInfo>,
    pub top_cpu: Vec<ProcessUse>,
    pub top_memory: Vec<ProcessUse>,
    pub processes: Option<u64>,
    pub background_count: Option<u64>,
    pub background_top: Vec<ProcessUse>,
    pub services_running: Option<u64>,
    pub services_total: Option<u64>,
    pub auto_services_stopped: Vec<String>,
    pub startup_enabled: Option<u64>,
    pub startup_heavy: Vec<String>,
    pub reboot_pending: Vec<String>,
    /// "Healthy" | "Repairable" | "NonRepairable" | `None` (sem administrador ou sem resposta)
    pub image_health: Option<String>,
    pub security: SecurityInfo,
    pub power_plan: Option<String>,
    pub power_plan_guid: Option<String>,
    pub high_performance_available: bool,
    pub has_battery: bool,
    pub uptime_seconds: Option<u64>,
    pub elevated: bool,
    pub assessment: Assessment,
}

pub const HIGH_PERFORMANCE: &str = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";
pub const BALANCED: &str = "381b4222-f694-41f0-9685-ff5bb260df2e";
pub const POWER_SAVER: &str = "a1841308-3541-4fab-bc81-f71556f20b4a";

fn disk_kind(media: &str, bus: &str) -> String {
    match (media, bus) {
        (_, "NVMe") => "NVMe".into(),
        ("SSD", _) => "SSD".into(),
        ("HDD", _) => "HDD".into(),
        _ => "Desconhecido".into(),
    }
}

pub(crate) fn parse(json: &str) -> Result<Diagnosis, OpError> {
    let v = parse_json(json)?;
    let mut d = Diagnosis { read_at_ms: super::now_ms(), ..Default::default() };
    d.computer = text(&v["computer"]).unwrap_or_default();
    d.model = text(&v["model"]);
    d.domain = (v["domain"].as_bool() == Some(true)).then(|| text(&v["domainName"])).flatten();
    d.os = text(&v["os"]["caption"]).unwrap_or_else(|| "Windows".into());
    d.os_build = text(&v["os"]["build"]);
    d.architecture = text(&v["os"]["arch"]);
    d.ram_total_bytes = uint(&v["os"]["totalKb"]).map(|k| k * 1024);
    d.ram_free_bytes = uint(&v["os"]["freeKb"]).map(|k| k * 1024);
    if let Some(c) = items(&v["cpu"]).first() {
        d.cpu_name = text(&c["name"]);
        d.cpu_cores = uint(&c["cores"]);
        d.cpu_threads = uint(&c["threads"]);
        d.cpu_mhz = uint(&c["mhz"]);
    }
    d.disks = items(&v["disks"])
        .iter()
        .map(|x| DiskInfo {
            model: text(&x["model"]).unwrap_or_else(|| "Disco".into()),
            kind: disk_kind(x["media"].as_str().unwrap_or(""), x["bus"].as_str().unwrap_or("")),
            size_bytes: uint(&x["size"]),
            health: text(&x["health"]),
        })
        .collect();
    let sm = v["systemDisk"]["media"].as_str().unwrap_or("");
    let sb = v["systemDisk"]["bus"].as_str().unwrap_or("");
    d.system_disk_kind = (!sm.is_empty() || !sb.is_empty()).then(|| disk_kind(sm, sb));
    d.volumes = items(&v["volumes"])
        .iter()
        .filter_map(|x| {
            Some(VolumeInfo {
                letter: text(&x["letter"])?,
                label: text(&x["label"]),
                file_system: text(&x["fs"]),
                size_bytes: uint(&x["size"])?,
                free_bytes: uint(&x["free"]).unwrap_or(0),
                system: x["system"].as_bool().unwrap_or(false),
            })
        })
        .collect();
    let proc_of = |x: &serde_json::Value| ProcessUse { name: text(&x["name"]).unwrap_or_default(), pid: uint(&x["pid"]), cpu_percent: num(&x["cpu"]).map(|c| c.max(0.0)), memory_bytes: uint(&x["mem"]) };
    d.top_cpu = items(&v["topCpu"]).iter().map(proc_of).filter(|p| !p.name.is_empty() && p.name != "Idle").collect();
    d.top_memory = items(&v["topMem"]).iter().map(proc_of).filter(|p| !p.name.is_empty()).collect();
    d.processes = uint(&v["processes"]);
    d.background_count = uint(&v["background"]["count"]);
    d.background_top = items(&v["background"]["top"]).iter().map(proc_of).collect();
    d.services_total = uint(&v["services"]["total"]);
    d.services_running = uint(&v["services"]["running"]);
    d.auto_services_stopped = items(&v["services"]["autoStopped"]).iter().filter_map(text).take(30).collect();
    d.reboot_pending = items(&v["rebootPending"]).iter().filter_map(text).collect();
    d.image_health = text(&v["imageHealth"]);
    if v["defender"].is_object() {
        d.security.defender_realtime = Some(v["defender"]["realtime"].as_bool() == Some(true) && v["defender"]["antivirus"].as_bool() == Some(true));
        d.security.defender_signature_age_days = uint(&v["defender"]["signatureAge"]);
    }
    d.security.antivirus = items(&v["antivirus"]).iter().filter_map(|x| Some((text(&x["name"])?, x["enabled"].as_bool().unwrap_or(false)))).collect();
    d.security.firewall = items(&v["firewall"]).iter().filter_map(|x| Some((text(&x["name"])?, x["enabled"].as_bool().unwrap_or(false)))).collect();
    d.power_plan = text(&v["power"]["name"]);
    d.power_plan_guid = text(&v["power"]["guid"]);
    d.high_performance_available = items(&v["powerSchemes"]).iter().any(|s| s["guid"].as_str() == Some(HIGH_PERFORMANCE));
    d.has_battery = v["battery"].as_bool().unwrap_or(false);
    d.elevated = v["admin"].as_bool().unwrap_or(false);
    Ok(d)
}

pub(crate) fn run() -> Result<Diagnosis, OpError> {
    let out = crate::ps::run_powershell(SCRIPT, Duration::from_secs(150), &[])?;
    let mut d = parse(&out)?;
    d.uptime_seconds = crate::system::hardware::read_uptime().ok().map(|u| u.seconds);
    if let Ok(entries) = super::startup::scan() {
        let enabled: Vec<_> = entries.iter().filter(|e| e.enabled && e.exists).collect();
        d.startup_enabled = Some(enabled.len() as u64);
        d.startup_heavy = enabled.iter().filter(|e| e.impact == "alto" && !e.protected).map(|e| e.name.clone()).collect();
    }
    d.assessment = score::assess(&d);
    Ok(d)
}

/// Diagnóstico completo (somente leitura; ~10–40 s).
#[tauri::command]
pub async fn perf_diagnose(app: AppHandle) -> Result<Diagnosis, OpError> {
    let _ = emit_log(&app, LogLevel::Info, "[F1] Diagnóstico completo iniciado (somente leitura).", Some(OP_DIAG));
    let d = blocking(run).await?;
    let level = match d.assessment.rating {
        "excelente" | "bom" => LogLevel::Success,
        _ => LogLevel::Warning,
    };
    let _ = emit_log(&app, level, format!("[F1] Classificação: {} ({} de 100), {} ponto(s) de atenção.", d.assessment.label, d.assessment.score, d.assessment.findings.iter().filter(|f| f.level != "ok").count()), Some(OP_DIAG));
    Ok(d)
}

pub(crate) const UPDATES: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  $s = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
  $s.Online = $false
  $res = $s.Search("IsInstalled=0 and IsHidden=0 and Type='Software'")
  $t = @(); foreach ($u in $res.Updates) { $t += [string]$u.Title }
  ConvertTo-Json -InputObject ([pscustomobject]@{ ok = $true; titles = @($t | Select-Object -First 20); count = $res.Updates.Count }) -Compress
} catch { ConvertTo-Json -InputObject ([pscustomobject]@{ ok = $false; error = $_.Exception.Message }) -Compress }
"#;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingUpdates {
    /// `None` = não foi possível identificar.
    pub count: Option<u64>,
    pub titles: Vec<String>,
    pub note: Option<String>,
}

/// Atualizações pendentes pelo catálogo LOCAL do Windows Update (sem baixar nada; pode demorar).
#[tauri::command]
pub async fn perf_pending_updates() -> Result<PendingUpdates, OpError> {
    blocking(|| {
        let out = match crate::ps::run_powershell(UPDATES, Duration::from_secs(120), &[]) {
            Ok(o) => o,
            Err(e) => return Ok(PendingUpdates { count: None, titles: vec![], note: Some(format!("Não identificável: {}", e.message)) }),
        };
        let v = parse_json(&out)?;
        if v["ok"].as_bool() != Some(true) {
            return Ok(PendingUpdates { count: None, titles: vec![], note: Some(format!("Não identificável: {}", text(&v["error"]).unwrap_or_default())) });
        }
        Ok(PendingUpdates {
            count: uint(&v["count"]),
            titles: items(&v["titles"]).iter().filter_map(text).collect(),
            note: Some("Conforme a última verificação do Windows Update neste PC (o app não baixa nem instala nada).".into()),
        })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scripts_so_leem() {
        for s in [SCRIPT, UPDATES] {
            for proibido in ["Set-", "Remove-", "Stop-", "Start-Service", "Invoke-Expression", "-RestoreHealth", "Install-", ".Install(", ".Download("] {
                assert!(!s.contains(proibido), "{proibido}");
            }
        }
        assert!(SCRIPT.contains("-CheckHealth"), "DISM só verifica");
        assert!(UPDATES.contains("$s.Online = $false"), "não consulta a internet");
    }

    #[test]
    fn leitura_tolerante_e_tipos_de_disco() {
        let json = r#"{"computer":"PC1","os":{"caption":"Microsoft Windows 11 Pro","build":"22631","totalKb":8388608,"freeKb":2097152},
          "cpu":{"name":"Intel i5","cores":4,"threads":8,"mhz":3000},
          "disks":[{"model":"Samsung","media":"SSD","bus":"NVMe","size":512000000000,"health":"Healthy"},{"model":"WD","media":"HDD","bus":"SATA"}],
          "systemDisk":{"media":"SSD","bus":"NVMe"},
          "volumes":{"letter":"C","fs":"NTFS","size":1000,"free":100,"system":true},
          "topCpu":[{"name":"Idle","cpu":90},{"name":"chrome","pid":10,"cpu":12.5,"mem":100}],
          "firewall":[{"name":"Domain","enabled":true},{"name":"Public","enabled":false}],
          "power":{"guid":"381b4222-f694-41f0-9685-ff5bb260df2e","name":"Equilibrado"},
          "powerSchemes":[{"guid":"8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c","name":"Alto"}],"battery":false,"admin":true}"#;
        let d = parse(json).unwrap();
        assert_eq!(d.ram_total_bytes, Some(8 * 1024 * 1024 * 1024));
        assert_eq!(d.disks[0].kind, "NVMe");
        assert_eq!(d.disks[1].kind, "HDD");
        assert_eq!(d.system_disk_kind.as_deref(), Some("NVMe"));
        assert_eq!(d.volumes.len(), 1, "um volume vindo como objeto");
        assert_eq!(d.top_cpu.len(), 1, "processo ocioso não entra");
        assert!(d.high_performance_available && !d.has_battery && d.elevated);
        assert_eq!(d.security.firewall[1], ("Public".to_string(), false));
    }
}
