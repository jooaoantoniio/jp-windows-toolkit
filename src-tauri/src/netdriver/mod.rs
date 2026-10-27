//! D8 — Driver Rede Off: copia o driver dos adaptadores de rede (Ethernet e Wi-Fi) para uma pasta, para
//! reinstalá-lo depois de formatar, sem internet.
//!
//! - A lista de adaptadores vem do inventário PnP do B2; o app descobre sozinho quais pacotes de driver
//!   (`oemNN.inf`) eles usam. A interface não envia nomes de pacote nem arquivos: só a pasta de destino, que o
//!   backend valida de novo.
//! - A exportação usa o `pnputil.exe /export-driver` do Windows (caminho completo em System32), que só COPIA
//!   o pacote. Nenhum driver é removido, substituído ou instalado.
//! - Só pacotes de terceiros (`oemNN.inf`) são exportados; drivers que já vêm no Windows não precisam de backup.
//! - Exige administrador. Grava só em uma subpasta nova dentro da pasta de destino.

use crate::drivers::parse::stamped_name;
use crate::drivers::{check_destination, create_backup_folder, OpError};
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

const TIMEOUT_PER_PACKAGE: Duration = Duration::from_secs(120);

/// Guarda a pasta da última exportação concluída (a única que "Abrir pasta" pode abrir: a interface não envia caminhos).
#[derive(Default)]
pub struct NetDriverState {
    last_folder: Mutex<Option<PathBuf>>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NetDriver {
    /// Nome do pacote, ex.: "oem12.inf" (ou o do Windows, ex.: "netrtwlane.inf").
    pub inf: String,
    pub provider: Option<String>,
    pub version: Option<String>,
    /// "AAAA-MM-DD".
    pub date: Option<String>,
    /// Adaptadores que usam este pacote.
    pub adapters: Vec<String>,
    /// Pacote de terceiros (`oemNN.inf`): o único tipo que pode e precisa ser exportado.
    pub third_party: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetDriverReport {
    pub read_at_ms: u64,
    pub elevated: Option<bool>,
    pub drivers: Vec<NetDriver>,
    /// Dispositivos que o Windows listou, mas não puderam ser lidos.
    pub skipped: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExportedDriver {
    pub inf: String,
    pub ok: bool,
    /// Arquivos .inf encontrados na cópia.
    pub inf_files: u32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetExportResult {
    pub folder: String,
    pub drivers: Vec<ExportedDriver>,
    pub bytes: u64,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// `oem` + dígitos + `.inf`: único formato aceito para pacotes exportados (e único passado ao pnputil).
pub(crate) fn is_third_party_inf(inf: &str) -> bool {
    let l = inf.to_ascii_lowercase();
    l.strip_prefix("oem").and_then(|r| r.strip_suffix(".inf")).is_some_and(|d| !d.is_empty() && d.len() <= 6 && d.chars().all(|c| c.is_ascii_digit()))
}

/// Dispositivos de software (adaptadores virtuais, VPN, Hyper-V) não têm hardware a reinstalar.
fn is_physical(instance_id: &str, hardware_ids: &[String]) -> bool {
    const VIRTUAL: [&str; 4] = ["ROOT\\", "SWD\\", "UMB\\", "VMBUS\\"];
    let first = hardware_ids.first().map(String::as_str).unwrap_or(instance_id).to_ascii_uppercase();
    let id = instance_id.to_ascii_uppercase();
    !VIRTUAL.iter().any(|p| first.starts_with(p) || id.starts_with(p))
}

/// Agrupa os adaptadores de rede físicos e presentes pelo pacote de driver que usam.
pub(crate) fn group_drivers(devices: &[crate::devices::DeviceInfo]) -> Vec<NetDriver> {
    let mut map: BTreeMap<String, NetDriver> = BTreeMap::new();
    for d in devices {
        if !d.class_id.as_deref().is_some_and(|c| c.eq_ignore_ascii_case("Net")) || !d.present || d.hidden || !is_physical(&d.instance_id, &d.hardware_ids) {
            continue;
        }
        let Some(inf) = d.driver_inf.as_deref().map(str::trim).filter(|s| !s.is_empty()) else { continue };
        let entry = map.entry(inf.to_ascii_lowercase()).or_insert_with(|| NetDriver {
            inf: inf.to_string(),
            provider: d.driver_provider.clone(),
            version: d.driver_version.clone(),
            date: d.driver_date.clone(),
            adapters: Vec::new(),
            third_party: is_third_party_inf(inf),
        });
        if !entry.adapters.contains(&d.name) {
            entry.adapters.push(d.name.clone());
        }
    }
    let mut v: Vec<NetDriver> = map.into_values().collect();
    // Pacotes de terceiros primeiro (são os que importam), depois por nome.
    v.sort_by(|a, b| b.third_party.cmp(&a.third_party).then_with(|| a.inf.cmp(&b.inf)));
    v
}

fn collect() -> Result<NetDriverReport, OpError> {
    let report = crate::devices::read_all().map_err(|e| op_error("READ_FAILED", format!("Não foi possível ler os dispositivos: {e}"), true))?;
    Ok(NetDriverReport {
        read_at_ms: SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
        elevated: crate::system::identity::read_privileges().ok().map(|p| p.is_elevated),
        drivers: group_drivers(&report.devices),
        skipped: report.skipped,
    })
}

/// Lista os adaptadores de rede e os pacotes de driver que usam (somente leitura).
#[tauri::command]
pub async fn list_network_drivers() -> Result<NetDriverReport, OpError> {
    tauri::async_runtime::spawn_blocking(collect).await.map_err(|e| op_error("READ_FAILED", format!("Falha ao ler os adaptadores: {e}"), false))?
}

fn count_infs(dir: &Path) -> u32 {
    let Ok(entries) = std::fs::read_dir(dir) else { return 0 };
    entries
        .flatten()
        .map(|e| {
            let p = e.path();
            match e.file_type() {
                Ok(t) if t.is_dir() && !t.is_symlink() => count_infs(&p),
                Ok(t) if t.is_file() && p.extension().is_some_and(|x| x.eq_ignore_ascii_case("inf")) => 1,
                _ => 0,
            }
        })
        .sum()
}

fn dir_size(dir: &Path) -> u64 {
    crate::drivers::dir_size(dir)
}

/// Exporta UM pacote com o pnputil do Windows para `target`. Devolve o código de saída.
fn pnputil_export(inf: &str, target: &Path) -> Result<Option<i32>, String> {
    use std::process::{Command, Stdio};
    let win_dir = crate::system_drive::read_system_drive().map(|i| i.windows_dir).map_err(|_| "Não foi possível localizar a pasta do Windows.".to_string())?;
    let exe = PathBuf::from(win_dir).join("System32").join("pnputil.exe");
    let mut cmd = Command::new(exe);
    cmd.arg("/export-driver").arg(inf).arg(target);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|e| format!("Não foi possível iniciar o pnputil do Windows: {e}"))?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(s)) => return Ok(s.code()),
            Ok(None) if started.elapsed() > TIMEOUT_PER_PACKAGE => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("O pnputil demorou demais e foi interrompido.".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(format!("Falha ao aguardar o pnputil: {e}")),
        }
    }
}

/// Texto do LEIAME gravado junto com os drivers: como reinstalar sem internet.
pub(crate) fn readme_text(computer: Option<&str>, drivers: &[NetDriver]) -> String {
    let mut s = String::new();
    s.push_str("JP Windows Toolkit - Backup do driver de rede\r\n");
    s.push_str(&format!("Computador: {}\r\n\r\n", computer.unwrap_or("não informado")));
    s.push_str("Adaptadores e pacotes de driver copiados:\r\n");
    for d in drivers {
        s.push_str(&format!("- {} (versão {}, {}): {}\r\n", d.inf, d.version.as_deref().unwrap_or("não informada"), d.provider.as_deref().unwrap_or("fabricante não informado"), d.adapters.join("; ")));
    }
    s.push_str("\r\nComo reinstalar depois de formatar (sem internet):\r\n");
    s.push_str("1. Copie esta pasta para o computador formatado.\r\n");
    s.push_str("2. Abra o Gerenciador de Dispositivos, clique com o botão direito no adaptador de rede sem driver e escolha\r\n");
    s.push_str("   \"Atualizar driver\" > \"Procurar drivers no meu computador\" e aponte para esta pasta (marque \"Incluir subpastas\").\r\n");
    s.push_str("3. Ou, em um Prompt de Comando como administrador: pnputil /add-driver \"CAMINHO\\*.inf\" /subdirs /install\r\n");
    s.push_str("\r\nEste backup é só uma cópia: nada foi removido ou alterado no computador original.\r\n");
    s
}

fn export(destination: &str) -> Result<NetExportResult, OpError> {
    if crate::system::identity::read_privileges().map(|p| !p.is_elevated).unwrap_or(false) {
        return Err(op_error("ELEVATION_REQUIRED", "A exportação de drivers exige administrador. Abra o app como administrador e tente novamente.", false));
    }
    let win_dir = crate::system_drive::read_system_drive().ok().map(|i| i.windows_dir);
    let dest = check_destination(destination, win_dir.as_deref());
    if dest.status != "ok" {
        return Err(op_error("INVALID_DESTINATION", dest.detail.unwrap_or_else(|| "Pasta de destino inválida.".into()), true));
    }
    let drivers = collect()?.drivers;
    let to_export: Vec<&NetDriver> = drivers.iter().filter(|d| d.third_party).collect();
    if to_export.is_empty() {
        return Err(op_error(
            "NOTHING_TO_EXPORT",
            "Os adaptadores de rede deste computador usam drivers que já vêm no Windows (nenhum pacote de terceiros). Não há o que exportar: o Windows recém-formatado já os reconhece.",
            true,
        ));
    }
    let computer = crate::system::identity::read_computer_name().ok();
    let folder = create_backup_folder(Path::new(destination.trim()), &stamped_name("DriverRede", computer.as_deref(), crate::drivers::win::local_time()))?;

    let mut out = Vec::new();
    for d in &to_export {
        // O nome do pacote vem do inventário, mas só é usado se tiver exatamente o formato oemNN.inf.
        let (ok, message, inf_files) = if !is_third_party_inf(&d.inf) {
            (false, "Nome de pacote fora do formato esperado (oemNN.inf).".to_string(), 0)
        } else {
            let sub = folder.join(d.inf.to_ascii_lowercase().trim_end_matches(".inf").to_string());
            match std::fs::create_dir(&sub) {
                Err(e) => (false, format!("Não foi possível criar a pasta do pacote: {e}"), 0),
                Ok(()) => match pnputil_export(&d.inf, &sub) {
                    Err(m) => (false, m, 0),
                    Ok(code) => {
                        let n = count_infs(&sub);
                        match (code, n) {
                            (Some(0), n) if n > 0 => (true, "Copiado.".to_string(), n),
                            (code, _) => (false, format!("O pnputil não exportou o pacote (código {}).", code.map(|c| c.to_string()).unwrap_or_else(|| "desconhecido".into())), n),
                        }
                    }
                },
            }
        };
        out.push(ExportedDriver { inf: d.inf.clone(), ok, inf_files, message });
    }

    // LEIAME: só se ao menos um pacote foi copiado.
    if out.iter().any(|e| e.ok) {
        let copied: Vec<NetDriver> = to_export.iter().filter(|d| out.iter().any(|e| e.ok && e.inf == d.inf)).map(|d| (*d).clone()).collect();
        let _ = std::fs::write(folder.join("LEIAME.txt"), readme_text(computer.as_deref(), &copied));
    }
    Ok(NetExportResult { folder: folder.to_string_lossy().into_owned(), bytes: dir_size(&folder), drivers: out })
}

/// Copia os pacotes de driver de rede de terceiros para uma subpasta nova do destino (exige administrador).
#[tauri::command]
pub async fn export_network_drivers(app: AppHandle, state: tauri::State<'_, NetDriverState>, destination: String) -> Result<NetExportResult, OpError> {
    let _ = emit_log(&app, LogLevel::Info, "[D8] Exportando o driver de rede com o pnputil do Windows (somente cópia)…", Some("driver-rede-off"));
    let result = tauri::async_runtime::spawn_blocking(move || export(&destination))
        .await
        .map_err(|e| op_error("FAILED", format!("Falha ao exportar o driver de rede: {e}"), true))?;
    match &result {
        Ok(r) => {
            if let Ok(mut last) = state.last_folder.lock() {
                *last = Some(PathBuf::from(&r.folder));
            }
            let ok = r.drivers.iter().filter(|d| d.ok).count();
            let level = if ok == r.drivers.len() { LogLevel::Success } else { LogLevel::Warning };
            let _ = emit_log(&app, level, format!("[D8] {ok} de {} pacote(s) de driver de rede copiado(s) para: {}", r.drivers.len(), r.folder), Some("driver-rede-off"));
        }
        Err(e) => {
            let _ = emit_log(&app, LogLevel::Error, format!("[D8] {}", e.message), Some("driver-rede-off"));
        }
    }
    result
}

/// Abre no Explorador a pasta da última exportação desta sessão.
#[tauri::command]
pub fn open_netdriver_folder(app: AppHandle, state: tauri::State<'_, NetDriverState>) -> Result<String, OpError> {
    use tauri_plugin_opener::OpenerExt;
    let folder = state.last_folder.lock().map_err(|_| op_error("FAILED", "Estado interno indisponível.", false))?.clone().ok_or_else(|| op_error("NOT_FOUND", "Nenhum backup foi feito nesta sessão.", true))?;
    if !folder.is_dir() {
        return Err(op_error("NOT_FOUND", format!("A pasta do backup não foi encontrada: {}", folder.display()), true));
    }
    let shown = folder.to_string_lossy().into_owned();
    app.opener().open_path(shown.clone(), None::<&str>).map_err(|e| op_error("OPEN_FAILED", format!("Não foi possível abrir a pasta: {e}"), true))?;
    Ok(shown)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::devices::DeviceInfo;

    fn dev(name: &str, class_id: &str, inf: Option<&str>, instance: &str) -> DeviceInfo {
        DeviceInfo {
            instance_id: instance.to_string(),
            name: name.to_string(),
            class_name: None,
            class_id: Some(class_id.to_string()),
            manufacturer: None,
            driver_provider: Some("Realtek".into()),
            driver_version: Some("10.1".into()),
            driver_date: Some("2024-01-01".into()),
            driver_inf: inf.map(str::to_string),
            service: None,
            location: None,
            hardware_ids: vec![instance.split('\\').take(2).collect::<Vec<_>>().join("\\")],
            status: "ok",
            problem_code: None,
            problem_text: None,
            present: true,
            hidden: false,
        }
    }

    #[test]
    fn formato_do_pacote_de_terceiros() {
        for ok in ["oem12.inf", "OEM3.INF", "oem123456.inf"] {
            assert!(is_third_party_inf(ok), "{ok}");
        }
        for bad in ["netrtwlane.inf", "oem.inf", "oemx.inf", "oem12.inf --force", "..\\oem1.inf", "oem1234567.inf", "oem12.infx", "", "oem12"] {
            assert!(!is_third_party_inf(bad), "{bad}");
        }
    }

    #[test]
    fn agrupa_adaptadores_fisicos_por_pacote() {
        let devices = vec![
            dev("Wi-Fi", "Net", Some("oem12.inf"), "PCI\\VEN_10EC&DEV_1\\1"),
            dev("Wi-Fi 2", "Net", Some("OEM12.inf"), "PCI\\VEN_10EC&DEV_2\\2"),
            dev("Ethernet", "Net", Some("netrtwlane.inf"), "PCI\\VEN_10EC&DEV_3\\3"),
            dev("VPN", "Net", Some("oem20.inf"), "ROOT\\VPN\\0"),
            dev("Adaptador sem driver", "Net", None, "PCI\\VEN_10EC&DEV_4\\4"),
            dev("Mouse", "Mouse", Some("oem30.inf"), "HID\\X"),
            DeviceInfo { present: false, ..dev("Antigo", "Net", Some("oem40.inf"), "PCI\\VEN_10EC&DEV_5\\5") },
            DeviceInfo { hidden: true, ..dev("Oculto", "Net", Some("oem50.inf"), "PCI\\VEN_10EC&DEV_6\\6") },
        ];
        let g = group_drivers(&devices);
        assert_eq!(g.iter().map(|d| (d.inf.as_str(), d.third_party, d.adapters.len())).collect::<Vec<_>>(), vec![("oem12.inf", true, 2), ("netrtwlane.inf", false, 1)]);
    }

    #[test]
    fn leiame_explica_como_reinstalar() {
        let t = readme_text(Some("PC-1"), &[NetDriver { inf: "oem12.inf".into(), provider: Some("Realtek".into()), version: Some("10.1".into()), date: None, adapters: vec!["Wi-Fi".into()], third_party: true }]);
        assert!(t.contains("PC-1") && t.contains("oem12.inf") && t.contains("Wi-Fi"));
        assert!(t.contains("Procurar drivers no meu computador") && t.contains("pnputil /add-driver"));
        assert!(t.contains("nada foi removido"));
    }

    #[test]
    fn so_copia_com_o_pnputil_do_windows_e_nunca_altera_drivers() {
        let fonte = include_str!("mod.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        for bad in ["/delete-driver", "/add-driver", "/install", "/uninstall", "/disable-device", "powershell", "cmd.exe", "remove_dir", "remove_file"] {
            // Os textos do LEIAME citam /add-driver como orientação ao técnico; só o código executável importa.
            let sem_leiame: String = codigo.lines().filter(|l| !l.contains("s.push_str")).collect::<Vec<_>>().join("\n");
            assert!(!sem_leiame.contains(bad), "código contém {bad}");
        }
        assert_eq!(codigo.matches("Command::new").count(), 1);
        assert!(codigo.contains("\"/export-driver\"") && codigo.contains("\"pnputil.exe\""));
        assert!(codigo.contains("ELEVATION_REQUIRED") && codigo.contains("check_destination("), "exige administrador e valida o destino");
        assert!(codigo.contains("is_third_party_inf(&d.inf)"), "o nome do pacote é revalidado antes do pnputil");
    }

    /// Lê os adaptadores DE VERDADE (somente leitura): `cargo test --lib lista_adaptadores_reais -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn lista_adaptadores_reais() {
        println!("{:#?}", collect().unwrap());
    }
}
