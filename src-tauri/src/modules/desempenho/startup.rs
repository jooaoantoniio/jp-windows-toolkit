//! F5 — programas que iniciam com o Windows.
//!
//! Origens lidas: `Run` do usuário, `Run` da máquina (64 e 32 bits) e as pastas Inicializar (usuário e todos).
//! Ligar/desligar usa o MESMO mecanismo do Gerenciador de Tarefas: o valor `StartupApproved` (byte 0 par =
//! ligado, ímpar = desligado). O comando do programa nunca é apagado nem alterado, e o programa não é
//! desinstalado. Antes de alterar: backup `.reg` da chave `StartupApproved` e registro no histórico com o
//! valor anterior (a restauração grava de volta exatamente o que havia).
//! Segurança, antivírus, VPN, gerenciamento corporativo, suporte remoto e drivers de entrada ficam protegidos:
//! o backend recusa desligá-los.

use super::history::{self, Change};
use super::{blocking, items, op_error, parse_json, require_admin, text, uint, OP_STARTUP};
use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::time::Duration;
use tauri::AppHandle;

const TIMEOUT: Duration = Duration::from_secs(90);

/// Início comum: acesso ao registro pelo .NET (nomes exatos, sem curinga).
pub(crate) const PRELUDE: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Open-Key([string]$hive, [string]$sub, [bool]$write) {
  $root = if ($hive -eq 'HKCU') { [Microsoft.Win32.Registry]::CurrentUser } else { [Microsoft.Win32.Registry]::LocalMachine }
  if ($write) { return $root.CreateSubKey($sub) } else { return $root.OpenSubKey($sub) }
}
function Hex($v) { if ($v -is [byte[]]) { return (($v | ForEach-Object { $_.ToString('x2') }) -join '') } else { return '' } }
"#;

pub(crate) const SCAN_BODY: &str = r#"
function Approved([string]$hive, [string]$sub, [string]$name) {
  $k = Open-Key $hive $sub $false
  if (-not $k) { return $null }
  try { $v = $k.GetValue($name) } finally { $k.Close() }
  if ($v -is [byte[]] -and $v.Length -gt 0) { return [int]$v[0] } else { return $null }
}
function Exe-Of([string]$cmd) {
  $c = [Environment]::ExpandEnvironmentVariables($cmd.Trim())
  $p = $null
  if ($c.StartsWith('"')) { $i = $c.IndexOf('"', 1); if ($i -gt 1) { $p = $c.Substring(1, $i - 1) } }
  if (-not $p) {
    $m = [regex]::Match($c, '^(.*?\.(exe|com|bat|cmd|lnk|vbs|ps1))(\s|$)', 'IgnoreCase')
    $p = if ($m.Success) { $m.Groups[1].Value } else { ($c -split '\s+')[0] }
  }
  if ($p -and -not $p.Contains('\')) { $g = Get-Command -Name $p -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if ($g) { $p = $g.Source } }
  return $p
}
$base = 'Software\Microsoft\Windows\CurrentVersion'
$rows = New-Object System.Collections.Generic.List[object]
$sources = @(
  @{ id = 'hkcu-run'; hive = 'HKCU'; key = "$base\Run"; approved = "$base\Explorer\StartupApproved\Run" },
  @{ id = 'hklm-run'; hive = 'HKLM'; key = "$base\Run"; approved = "$base\Explorer\StartupApproved\Run" },
  @{ id = 'hklm-run32'; hive = 'HKLM'; key = "Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"; approved = "$base\Explorer\StartupApproved\Run32" }
)
foreach ($s in $sources) {
  $k = Open-Key $s.hive $s.key $false
  if (-not $k) { continue }
  try {
    foreach ($n in $k.GetValueNames()) {
      if ([string]::IsNullOrEmpty($n)) { continue }
      $cmd = [string]$k.GetValue($n, $null, 'DoNotExpandEnvironmentNames')
      $rows.Add([pscustomobject]@{ source = $s.id; name = $n; command = $cmd; path = (Exe-Of $cmd); state = (Approved $s.hive $s.approved $n) })
    }
  } finally { $k.Close() }
}
$shell = $null
try { $shell = New-Object -ComObject WScript.Shell } catch {}
$folders = @(
  @{ id = 'user-folder'; hive = 'HKCU'; dir = [Environment]::GetFolderPath('Startup') },
  @{ id = 'common-folder'; hive = 'HKLM'; dir = [Environment]::GetFolderPath('CommonStartup') }
)
foreach ($f in $folders) {
  if (-not $f.dir -or -not (Test-Path -LiteralPath $f.dir)) { continue }
  foreach ($file in @(Get-ChildItem -LiteralPath $f.dir -File -Force -ErrorAction SilentlyContinue)) {
    if ($file.Name -ieq 'desktop.ini') { continue }
    $target = $file.FullName; $cmd = $file.FullName
    if ($file.Extension -ieq '.lnk' -and $shell) {
      try { $sc = $shell.CreateShortcut($file.FullName); if ($sc.TargetPath) { $target = [string]$sc.TargetPath; $cmd = ([string]$sc.TargetPath + ' ' + [string]$sc.Arguments).Trim() } } catch {}
    }
    $rows.Add([pscustomobject]@{ source = $f.id; name = $file.Name; command = $cmd; path = $target; state = (Approved $f.hive "$base\Explorer\StartupApproved\StartupFolder" $file.Name) })
  }
}
$out = foreach ($r in $rows) {
  $exists = $false; $company = $null; $desc = $null; $product = $null; $ver = $null; $size = $null; $signer = $null; $sig = $null
  try {
    if ($r.path -and (Test-Path -LiteralPath $r.path -PathType Leaf)) {
      $exists = $true
      $fi = Get-Item -LiteralPath $r.path -Force
      $size = [long]$fi.Length
      $vi = $fi.VersionInfo
      $company = $vi.CompanyName; $desc = $vi.FileDescription; $product = $vi.ProductName; $ver = $vi.FileVersion
      $a = Get-AuthenticodeSignature -LiteralPath $r.path
      $sig = [string]$a.Status
      if ($a.SignerCertificate) { $signer = $a.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false) }
    }
  } catch {}
  [pscustomobject]@{ source = $r.source; name = [string]$r.name; command = [string]$r.command; path = [string]$r.path; state = $r.state; exists = $exists
    company = $company; description = $desc; product = $product; version = $ver; size = $size; signer = $signer; signature = $sig }
}
ConvertTo-Json -InputObject @($out) -Compress -Depth 3
"#;

/// Grava (ou apaga, na restauração de um valor que não existia) o valor `StartupApproved` de UM item.
/// JP_HIVE, JP_SUBKEY, JP_NAME, JP_MODE (disable | enable | restore) e JP_BYTES (hex, só em restore).
pub(crate) const SET_BODY: &str = r#"
$k = Open-Key $env:JP_HIVE $env:JP_SUBKEY $true
try {
  $old = $k.GetValue($env:JP_NAME)
  switch ($env:JP_MODE) {
    'disable' { $b = [byte[]](3, 0, 0, 0) + [BitConverter]::GetBytes([DateTime]::Now.ToFileTime()); $k.SetValue($env:JP_NAME, [byte[]]$b, [Microsoft.Win32.RegistryValueKind]::Binary) }
    'enable' { $k.SetValue($env:JP_NAME, [byte[]](2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), [Microsoft.Win32.RegistryValueKind]::Binary) }
    'restore' {
      if ($env:JP_BYTES) {
        $h = $env:JP_BYTES
        $b = [byte[]](0..($h.Length / 2 - 1) | ForEach-Object { [Convert]::ToByte($h.Substring($_ * 2, 2), 16) })
        $k.SetValue($env:JP_NAME, $b, [Microsoft.Win32.RegistryValueKind]::Binary)
      } else { $k.DeleteValue($env:JP_NAME, $false) }
    }
    default { throw 'Modo inválido.' }
  }
  $now = $k.GetValue($env:JP_NAME)
} finally { $k.Close() }
ConvertTo-Json -InputObject ([pscustomobject]@{ old = (Hex $old); now = (Hex $now) }) -Compress
"#;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StartupEntry {
    /// `<origem>|<nome>`: é o que a interface devolve para ligar/desligar.
    pub id: String,
    /// hkcu-run | hklm-run | hklm-run32 | user-folder | common-folder
    pub source: String,
    pub source_label: &'static str,
    /// "user" | "machine" (máquina exige administrador para alterar)
    pub scope: &'static str,
    pub name: String,
    pub command: String,
    pub path: Option<String>,
    pub exists: bool,
    pub enabled: bool,
    pub company: Option<String>,
    pub description: Option<String>,
    pub product: Option<String>,
    pub version: Option<String>,
    pub size_bytes: Option<u64>,
    pub signer: Option<String>,
    /// Assinatura digital válida (Authenticode "Valid").
    pub signed: bool,
    pub protected: bool,
    pub protect_reason: Option<&'static str>,
    /// "alto" | "medio" | "baixo" | "nenhum" (estimativa; o Windows só mede depois de reiniciar)
    pub impact: &'static str,
    pub recommendation: Option<String>,
}

/// (hive, subchave StartupApproved, rótulo, escopo) de cada origem conhecida.
pub(crate) fn source_info(source: &str) -> Option<(&'static str, &'static str, &'static str, &'static str)> {
    match source {
        "hkcu-run" => Some(("HKCU", "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run", "Registro do usuário (Run)", "user")),
        "hklm-run" => Some(("HKLM", "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run", "Registro da máquina (Run)", "machine")),
        "hklm-run32" => Some(("HKLM", "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32", "Registro da máquina, 32 bits (Run)", "machine")),
        "user-folder" => Some(("HKCU", "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder", "Pasta Inicializar do usuário", "user")),
        "common-folder" => Some(("HKLM", "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder", "Pasta Inicializar (todos os usuários)", "machine")),
        _ => None,
    }
}

/// Byte 0 do StartupApproved: par (ou ausente) = ligado; ímpar = desligado pelo Gerenciador de Tarefas / pelo app.
pub fn is_enabled(state: Option<u64>) -> bool {
    state.map_or(true, |b| b % 2 == 0)
}

/// Palavras (minúsculas) que identificam segurança, gerenciamento corporativo, VPN, suporte remoto e drivers.
const PROTECTED: &[(&str, &str)] = &[
    ("securityhealth", "Central de Segurança do Windows"),
    ("windows defender", "Antivírus"),
    ("microsoft defender", "Antivírus"),
    ("kaspersky", "Antivírus"),
    ("eset", "Antivírus"),
    ("avast", "Antivírus"),
    ("avg ", "Antivírus"),
    ("norton", "Antivírus"),
    ("symantec", "Antivírus"),
    ("mcafee", "Antivírus"),
    ("trend micro", "Antivírus"),
    ("sophos", "Antivírus"),
    ("bitdefender", "Antivírus"),
    ("malwarebytes", "Antivírus"),
    ("webroot", "Antivírus"),
    ("f-secure", "Antivírus"),
    ("panda security", "Antivírus"),
    ("crowdstrike", "Agente de segurança"),
    ("sentinelone", "Agente de segurança"),
    ("carbon black", "Agente de segurança"),
    ("cylance", "Agente de segurança"),
    ("fortinet", "VPN / segurança corporativa"),
    ("forticlient", "VPN / segurança corporativa"),
    ("anyconnect", "VPN corporativa"),
    ("globalprotect", "VPN corporativa"),
    ("palo alto", "VPN / segurança corporativa"),
    ("pulse secure", "VPN corporativa"),
    ("check point", "VPN / segurança corporativa"),
    ("openvpn", "VPN"),
    ("wireguard", "VPN"),
    ("zscaler", "Segurança corporativa"),
    ("netskope", "Segurança corporativa"),
    ("intune", "Gerenciamento corporativo"),
    ("configuration manager", "Gerenciamento corporativo"),
    ("ccmexec", "Gerenciamento corporativo"),
    ("manageengine", "Gerenciamento corporativo"),
    ("kaseya", "Gerenciamento corporativo"),
    ("ninjarmm", "Gerenciamento corporativo"),
    ("datto", "Gerenciamento corporativo"),
    ("connectwise", "Gerenciamento / suporte remoto"),
    ("tanium", "Gerenciamento corporativo"),
    ("lansweeper", "Inventário corporativo"),
    ("qualys", "Segurança corporativa"),
    ("rapid7", "Segurança corporativa"),
    ("tenable", "Segurança corporativa"),
    ("wazuh", "Segurança corporativa"),
    ("teamviewer", "Suporte remoto"),
    ("anydesk", "Suporte remoto"),
    ("rustdesk", "Suporte remoto"),
    ("splashtop", "Suporte remoto"),
    ("synaptics", "Driver do touchpad"),
    ("elan smart-pad", "Driver do touchpad"),
    ("etdctrl", "Driver do touchpad"),
    ("realtek audio", "Driver de áudio"),
    ("rtkaudu", "Driver de áudio"),
    ("waves maxxaudio", "Driver de áudio"),
];

/// Programas que costumam pesar na inicialização (mantidos em atualização, sincronização ou bandeja).
const HEAVY: &[&str] = &[
    "teams", "discord", "spotify", "steam", "epicgames", "epic games", "skype", "zoom", "dropbox", "googledrivesync", "google drive",
    "creative cloud", "adobe acrobat update", "ccleaner", "utorrent", "bittorrent", "battle.net", "origin", "ea app", "ubisoft", "whatsapp",
    "telegram", "opera", "msedge", "microsoftedgeautolaunch", "chrome", "icloud", "riot", "lghub", "razer", "corsair", "nzxt",
];

fn haystack(e: &StartupEntry) -> String {
    [Some(e.name.as_str()), Some(e.command.as_str()), e.company.as_deref(), e.description.as_deref(), e.product.as_deref(), e.signer.as_deref()]
        .iter()
        .flatten()
        .copied()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// Proteção, impacto estimado e recomendação (funções puras: testadas sem o Windows).
pub fn classify(e: &mut StartupEntry) {
    let hay = haystack(e);
    if let Some((_, why)) = PROTECTED.iter().find(|(k, _)| hay.contains(k)) {
        e.protected = true;
        e.protect_reason = Some(why);
    }
    // Programas pesados: só pelo nome do item e pelo comando (o nome do produto de um
    // arquivo do Windows, "Operating System", não pode virar "Opera").
    let own = format!("{} {}", e.name, e.command).to_lowercase();
    e.impact = if !e.exists {
        "nenhum"
    } else if HEAVY.iter().any(|k| own.contains(k)) || e.size_bytes.is_some_and(|s| s >= 50 * 1024 * 1024) {
        "alto"
    } else if e.size_bytes.is_some_and(|s| s >= 5 * 1024 * 1024) {
        "medio"
    } else {
        "baixo"
    };
    e.recommendation = if e.protected {
        Some("Manter: segurança, gerenciamento ou driver.".into())
    } else if !e.exists {
        Some("O arquivo não existe mais: o item não faz nada. Pode ser desligado.".into())
    } else if !e.enabled {
        None
    } else if e.impact == "alto" {
        Some("Pode ser desligado se não for usado logo ao ligar o PC (abre normalmente quando chamado).".into())
    } else if !e.signed {
        Some("Sem assinatura digital válida: confira se é um programa conhecido.".into())
    } else {
        None
    };
}

pub(crate) fn parse_entries(json: &str) -> Result<Vec<StartupEntry>, OpError> {
    let v = parse_json(json)?;
    let mut out = Vec::new();
    for r in items(&v) {
        let source = text(&r["source"]).unwrap_or_default();
        let Some((_, _, label, scope)) = source_info(&source) else { continue };
        let Some(name) = text(&r["name"]) else { continue };
        let mut e = StartupEntry {
            id: format!("{source}|{name}"),
            source,
            source_label: label,
            scope,
            name,
            command: text(&r["command"]).unwrap_or_default(),
            path: text(&r["path"]),
            exists: r["exists"].as_bool().unwrap_or(false),
            enabled: is_enabled(uint(&r["state"])),
            company: text(&r["company"]),
            description: text(&r["description"]),
            product: text(&r["product"]),
            version: text(&r["version"]),
            size_bytes: uint(&r["size"]),
            signer: text(&r["signer"]),
            signed: r["signature"].as_str() == Some("Valid"),
            protected: false,
            protect_reason: None,
            impact: "baixo",
            recommendation: None,
        };
        classify(&mut e);
        out.push(e);
    }
    out.sort_by(|a, b| b.enabled.cmp(&a.enabled).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(out)
}

pub(crate) fn scan() -> Result<Vec<StartupEntry>, OpError> {
    let out = crate::ps::run_powershell(&format!("{PRELUDE}{SCAN_BODY}"), TIMEOUT, &[])?;
    parse_entries(&out)
}

/// Lista os programas de inicialização (somente leitura).
#[tauri::command]
pub async fn perf_startup_list() -> Result<Vec<StartupEntry>, OpError> {
    blocking(scan).await
}

/// Exporta a chave `StartupApproved` para `.reg` (se existir). Devolve o arquivo criado.
fn export_backup(hive: &str, sub: &str) -> Option<String> {
    let dir = super::data_dir().ok()?.join("Backups");
    let file = dir.join(format!("inicializacao_{}_{}.reg", hive, super::stamp()));
    let key = format!("{hive}\\{sub}");
    let f = file.to_string_lossy().into_owned();
    let out = super::run_exe("reg.exe", &["export", &key, &f, "/y"], Duration::from_secs(30), None).ok()?;
    (out.ok && file.is_file()).then_some(f)
}

/// Grava o StartupApproved e devolve (anterior, atual) em hex.
pub(crate) fn write_approved(hive: &str, sub: &str, name: &str, mode: &str, bytes: &str) -> Result<(String, String), OpError> {
    let out = crate::ps::run_powershell(
        &format!("{PRELUDE}{SET_BODY}"),
        TIMEOUT,
        &[("JP_HIVE", hive), ("JP_SUBKEY", sub), ("JP_NAME", name), ("JP_MODE", mode), ("JP_BYTES", bytes)],
    )?;
    let v = parse_json(&out)?;
    Ok((v["old"].as_str().unwrap_or("").to_string(), v["now"].as_str().unwrap_or("").to_string()))
}

/// Liga ou desliga UM item. O id é conferido numa leitura nova; itens protegidos não são desligados.
#[tauri::command]
pub async fn perf_startup_set(app: AppHandle, id: String, enabled: bool) -> Result<Vec<StartupEntry>, OpError> {
    if id.len() > 600 || id.chars().any(char::is_control) {
        return Err(op_error("INVALID_INPUT", "Item inválido.", false));
    }
    blocking(move || {
        let entries = scan()?;
        let e = entries.iter().find(|e| e.id == id).ok_or_else(|| op_error("NOT_FOUND", "O item não existe mais. Atualize a lista.", true))?;
        let (hive, sub, _, scope) = source_info(&e.source).ok_or_else(|| op_error("INVALID_INPUT", "Origem desconhecida.", false))?;
        if scope == "machine" {
            require_admin("Alterar itens de todos os usuários")?;
        }
        if !enabled && e.protected {
            return Err(op_error("PROTECTED", format!("'{}' é protegido ({}) e não é desligado pelo app.", e.name, e.protect_reason.unwrap_or("segurança")), false));
        }
        if e.enabled == enabled {
            return Ok(entries);
        }
        let backup = export_backup(hive, sub);
        // Histórico ANTES da alteração; o valor anterior exato é conferido na gravação.
        let mut change = Change::new("inicializacao", &e.id, &format!("Inicialização: {} ({})", e.name, if enabled { "ligado" } else { "desligado" }));
        change.backup_file = backup;
        let (old, now) = write_approved(hive, sub, &e.name, if enabled { "enable" } else { "disable" }, "")?;
        change.before = Some(old);
        change.after = Some(now);
        change.revertable = true;
        history::record(change)?;
        let _ = emit_log(&app, LogLevel::Success, format!("[F5] '{}' {} na inicialização.", e.name, if enabled { "ligado" } else { "desligado" }), Some(OP_STARTUP));
        scan()
    })
    .await
}

/// Abre o Explorador com o arquivo selecionado (caminho da leitura nova, nunca o enviado pela interface).
#[tauri::command]
pub async fn perf_startup_open(id: String) -> Result<String, OpError> {
    blocking(move || {
        let entries = scan()?;
        let e = entries.iter().find(|e| e.id == id).ok_or_else(|| op_error("NOT_FOUND", "O item não existe mais. Atualize a lista.", true))?;
        let path = e.path.clone().filter(|p| e.exists && !p.contains('"')).ok_or_else(|| op_error("NOT_FOUND", "O arquivo deste item não existe.", false))?;
        let win = crate::system_drive::read_system_drive().map_err(|_| op_error("READ_FAILED", "Pasta do Windows não encontrada.", false))?;
        let mut cmd = std::process::Command::new(std::path::Path::new(&win.windows_dir).join("explorer.exe"));
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.raw_arg(format!("/select,\"{path}\""));
        }
        cmd.spawn().map_err(|e| op_error("OPEN_FAILED", format!("Não foi possível abrir o Explorador: {e}"), true))?;
        Ok(path)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(name: &str, company: Option<&str>, size: Option<u64>, exists: bool) -> StartupEntry {
        let mut e = StartupEntry {
            id: format!("hkcu-run|{name}"),
            source: "hkcu-run".into(),
            source_label: "x",
            scope: "user",
            name: name.into(),
            command: format!("C:\\x\\{name}.exe"),
            path: Some(format!("C:\\x\\{name}.exe")),
            exists,
            enabled: true,
            company: company.map(Into::into),
            description: None,
            product: None,
            version: None,
            size_bytes: size,
            signer: None,
            signed: true,
            protected: false,
            protect_reason: None,
            impact: "baixo",
            recommendation: None,
        };
        classify(&mut e);
        e
    }

    #[test]
    fn estado_do_startup_approved() {
        assert!(is_enabled(None), "sem valor = ligado");
        assert!(is_enabled(Some(2)) && is_enabled(Some(6)));
        assert!(!is_enabled(Some(3)) && !is_enabled(Some(1)) && !is_enabled(Some(7)));
    }

    #[test]
    fn seguranca_e_corporativo_ficam_protegidos() {
        assert!(entry("SecurityHealth", Some("Microsoft Corporation"), Some(100_000), true).protected);
        assert!(entry("avpui", Some("Kaspersky Lab"), Some(1_000_000), true).protected);
        assert!(entry("vpnui", Some("Cisco AnyConnect Secure Mobility"), Some(1_000_000), true).protected);
        assert!(entry("TeamViewer", None, Some(1_000_000), true).protected);
        assert!(!entry("Spotify", Some("Spotify Ltd"), Some(30_000_000), true).protected);
    }

    #[test]
    fn produto_do_windows_nao_vira_programa_pesado() {
        let mut e = entry("SecurityHealth", Some("Microsoft Corporation"), Some(100_000), true);
        e.product = Some("Microsoft Windows Operating System".into());
        classify(&mut e);
        assert_eq!(e.impact, "baixo");
    }

    #[test]
    fn impacto_estimado() {
        assert_eq!(entry("Spotify", None, Some(1_000), true).impact, "alto", "lista de programas pesados");
        assert_eq!(entry("x", None, Some(60 * 1024 * 1024), true).impact, "alto");
        assert_eq!(entry("x", None, Some(10 * 1024 * 1024), true).impact, "medio");
        assert_eq!(entry("x", None, Some(100_000), true).impact, "baixo");
        let gone = entry("x", None, None, false);
        assert_eq!(gone.impact, "nenhum");
        assert!(gone.recommendation.unwrap().contains("não existe"));
    }

    #[test]
    fn leitura_com_um_item_vindo_como_objeto() {
        let json = r#"{"source":"hklm-run","name":"Teams","command":"\"C:\\T\\teams.exe\" -s","path":"C:\\T\\teams.exe","state":3,"exists":true,"size":1000,"signature":"Valid"}"#;
        let r = parse_entries(json).unwrap();
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].id, "hklm-run|Teams");
        assert!(!r[0].enabled && r[0].scope == "machine" && r[0].signed);
        assert!(parse_entries(r#"[{"source":"outra","name":"x"}]"#).unwrap().is_empty(), "origem desconhecida é ignorada");
    }

    #[test]
    fn scripts_nao_apagam_programas_nem_usam_curinga() {
        let s = format!("{PRELUDE}{SCAN_BODY}{SET_BODY}");
        for proibido in ["Remove-Item", "Uninstall", "Invoke-Expression", "-like", "Remove-ItemProperty"] {
            assert!(!s.contains(proibido), "{proibido}");
        }
        assert!(SET_BODY.contains("[byte[]](3, 0, 0, 0)"), "desligar = mesmo formato do Gerenciador de Tarefas");
        assert!(SET_BODY.contains("DeleteValue($env:JP_NAME"), "restauração apaga só o valor StartupApproved que não existia");
    }
}
