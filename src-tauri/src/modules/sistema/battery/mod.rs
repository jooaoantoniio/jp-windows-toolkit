//! B8 — Bateria Info: relatório OFICIAL de bateria do Windows (`powercfg /batteryreport`).
//!
//! - O app executa só o `powercfg.exe` do Windows (caminho completo em System32), com argumentos fixos
//!   e separados; nada vindo da interface entra na linha de comando, exceto a pasta de destino já validada.
//! - Gera dois arquivos: um XML temporário (apagado em seguida) de onde saem as capacidades e os ciclos, e o
//!   relatório HTML oficial, gravado só na pasta de destino escolhida.
//! - Nenhum plano de energia ou configuração de bateria é lido para alteração: o app só lê.
//! - Valores ausentes ficam como "não informados" (`null`): nada é inventado ou estimado.

use crate::drivers::parse::stamped_name;
use crate::drivers::{check_destination, OpError};
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

const TIMEOUT: Duration = Duration::from_secs(90);

/// Guarda o último relatório gerado (o único que "Abrir relatório" pode abrir: a interface não envia caminhos).
#[derive(Default)]
pub struct BatteryState {
    last_report: Mutex<Option<PathBuf>>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BatteryInfo {
    pub id: String,
    pub manufacturer: Option<String>,
    pub chemistry: Option<String>,
    /// Capacidade de projeto, em mWh.
    pub design_mwh: Option<u64>,
    /// Capacidade total atual (carga completa), em mWh.
    pub full_charge_mwh: Option<u64>,
    pub cycle_count: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatteryReport {
    pub read_at_ms: u64,
    pub computer: Option<String>,
    pub batteries: Vec<BatteryInfo>,
    /// Relatório HTML oficial gravado na pasta de destino.
    pub html_path: String,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Texto entre `<tag>` e `</tag>` no trecho (sem aninhamento). Vazio vira `None`.
fn tag<'a>(block: &'a str, name: &str) -> Option<&'a str> {
    let open = format!("<{name}>");
    let close = format!("</{name}>");
    let start = block.find(&open)? + open.len();
    let end = block[start..].find(&close)? + start;
    let v = block[start..end].trim();
    if v.is_empty() { None } else { Some(v) }
}

fn unescape(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

/// Lê as baterias do XML do relatório. Sem `<Batteries>` ou sem nenhuma `<Battery>`, a lista fica vazia.
pub(crate) fn parse_batteries(xml: &str) -> Vec<BatteryInfo> {
    let Some(start) = xml.find("<Batteries>") else { return Vec::new() };
    let Some(len) = xml[start..].find("</Batteries>") else { return Vec::new() };
    let section = &xml[start..start + len];
    let mut out = Vec::new();
    for block in section.split("<Battery>").skip(1) {
        let block = block.split("</Battery>").next().unwrap_or("");
        let text = |n: &str| tag(block, n).map(unescape);
        let num = |n: &str| tag(block, n).and_then(|v| v.parse::<u64>().ok());
        out.push(BatteryInfo {
            id: text("Id").unwrap_or_else(|| format!("Bateria {}", out.len() + 1)),
            manufacturer: text("Manufacturer"),
            chemistry: text("Chemistry"),
            design_mwh: num("DesignCapacity"),
            full_charge_mwh: num("FullChargeCapacity"),
            cycle_count: num("CycleCount").and_then(|v| u32::try_from(v).ok()),
        });
    }
    out
}

/// Executa o `powercfg` do Windows com um arquivo de saída, sem janela e com limite de tempo.
fn run_powercfg(xml: bool, output: &Path) -> Result<(), OpError> {
    use std::process::{Command, Stdio};
    let win_dir = crate::system_drive::read_system_drive()
        .map(|i| i.windows_dir)
        .map_err(|_| op_error("READ_FAILED", "Não foi possível localizar a pasta do Windows.", false))?;
    let exe = PathBuf::from(win_dir).join("System32").join("powercfg.exe");
    let mut cmd = Command::new(exe);
    cmd.arg("/batteryreport");
    if xml {
        cmd.arg("/xml");
    }
    cmd.arg("/output").arg(output);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|e| op_error("RUN_FAILED", format!("Não foi possível iniciar o powercfg do Windows: {e}"), false))?;
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) if started.elapsed() > TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(op_error("TIMEOUT", "O Windows demorou demais para gerar o relatório de bateria.", true));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(op_error("RUN_FAILED", format!("Falha ao aguardar o powercfg: {e}"), false)),
        }
    };
    if !status.success() || !output.is_file() {
        return Err(op_error("NO_BATTERY", "O Windows não gerou o relatório: este equipamento não tem bateria (desktops não têm) ou o Windows não a reconhece.", true));
    }
    Ok(())
}

fn temp_xml() -> PathBuf {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    std::env::temp_dir().join(format!("jp-battery-{}-{nanos}.xml", std::process::id()))
}

fn generate(destination: &str) -> Result<BatteryReport, OpError> {
    let win_dir = crate::system_drive::read_system_drive().ok().map(|i| i.windows_dir);
    let dest = check_destination(destination, win_dir.as_deref());
    if dest.status != "ok" {
        return Err(op_error("INVALID_DESTINATION", dest.detail.unwrap_or_else(|| "Pasta de destino inválida.".into()), true));
    }
    let folder = PathBuf::from(destination.trim());
    let computer = crate::system::identity::read_computer_name().ok();

    // 1) XML temporário: capacidades e ciclos. Sempre apagado, mesmo em caso de erro.
    let xml_path = temp_xml();
    let batteries = {
        let run = run_powercfg(true, &xml_path);
        let parsed = run.and_then(|_| std::fs::read(&xml_path).map_err(|e| op_error("READ_FAILED", format!("Não foi possível ler o relatório temporário: {e}"), true)));
        let _ = std::fs::remove_file(&xml_path);
        parse_batteries(&String::from_utf8_lossy(&parsed?).trim_start_matches('\u{feff}').to_string())
    };
    if batteries.is_empty() {
        return Err(op_error("NO_BATTERY", "O relatório não lista nenhuma bateria: este equipamento não tem bateria ou o Windows não a reconhece.", true));
    }

    // 2) Relatório HTML oficial, só na pasta de destino.
    let name = format!("{}.html", stamped_name("Bateria", computer.as_deref(), crate::drivers::win::local_time()));
    let html = folder.join(name);
    run_powercfg(false, &html)?;

    Ok(BatteryReport {
        read_at_ms: SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
        computer,
        batteries,
        html_path: html.to_string_lossy().into_owned(),
    })
}

/// Gera o relatório oficial de bateria na pasta escolhida e devolve as leituras (somente leitura do sistema).
#[tauri::command]
pub async fn generate_battery_report(app: AppHandle, state: tauri::State<'_, BatteryState>, destination: String) -> Result<BatteryReport, OpError> {
    let _ = emit_log(&app, LogLevel::Info, "[B8] Gerando o relatório oficial de bateria do Windows (powercfg)…", Some("bateria-info"));
    let result = tauri::async_runtime::spawn_blocking(move || generate(&destination))
        .await
        .map_err(|e| op_error("FAILED", format!("Falha ao gerar o relatório de bateria: {e}"), true))?;
    match &result {
        Ok(r) => {
            if let Ok(mut last) = state.last_report.lock() {
                *last = Some(PathBuf::from(&r.html_path));
            }
            let _ = emit_log(&app, LogLevel::Success, format!("[B8] Relatório de bateria salvo em: {}", r.html_path), Some("bateria-info"));
        }
        Err(e) => {
            let _ = emit_log(&app, LogLevel::Error, format!("[B8] {}", e.message), Some("bateria-info"));
        }
    }
    result
}

/// Abre no programa padrão (navegador) o último relatório gerado nesta sessão.
#[tauri::command]
pub fn open_battery_report(app: AppHandle, state: tauri::State<'_, BatteryState>) -> Result<String, OpError> {
    use tauri_plugin_opener::OpenerExt;
    let path = state.last_report.lock().map_err(|_| op_error("FAILED", "Estado interno indisponível.", false))?.clone().ok_or_else(|| op_error("NOT_FOUND", "Nenhum relatório foi gerado nesta sessão.", true))?;
    if !path.is_file() {
        return Err(op_error("NOT_FOUND", format!("O relatório não foi encontrado: {}", path.display()), true));
    }
    let shown = path.to_string_lossy().into_owned();
    app.opener().open_path(shown.clone(), None::<&str>).map_err(|e| op_error("OPEN_FAILED", format!("Não foi possível abrir o relatório: {e}"), true))?;
    Ok(shown)
}

#[cfg(test)]
mod tests {
    use super::*;

    const XML: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<BatteryReport xmlns="http://schemas.microsoft.com/battery/2012">
  <SystemInformation><ComputerName>PC</ComputerName></SystemInformation>
  <Batteries>
    <Battery>
      <Id>BAT</Id>
      <Manufacturer>Notebook &amp; Cia</Manufacturer>
      <SerialNumber>0001</SerialNumber>
      <ManufactureDate></ManufactureDate>
      <Chemistry>LION</Chemistry>
      <LongTerm>1</LongTerm>
      <RelativeCapacity>0</RelativeCapacity>
      <DesignCapacity>50008</DesignCapacity>
      <FullChargeCapacity>35431</FullChargeCapacity>
      <CycleCount>0</CycleCount>
    </Battery>
    <Battery>
      <Id>BAT2</Id>
      <DesignCapacity>x</DesignCapacity>
    </Battery>
  </Batteries>
  <RuntimeEstimates><DesignCapacity><Capacity>50008</Capacity></DesignCapacity></RuntimeEstimates>
</BatteryReport>"#;

    #[test]
    fn le_capacidades_e_ciclos_do_relatorio() {
        let b = parse_batteries(XML);
        assert_eq!(b.len(), 2);
        assert_eq!(b[0], BatteryInfo { id: "BAT".into(), manufacturer: Some("Notebook & Cia".into()), chemistry: Some("LION".into()), design_mwh: Some(50008), full_charge_mwh: Some(35431), cycle_count: Some(0) });
    }

    #[test]
    fn valores_ausentes_ou_invalidos_ficam_como_nao_informados() {
        let b = parse_batteries(XML);
        assert_eq!(b[1].design_mwh, None, "texto não numérico não vira número");
        assert_eq!((b[1].full_charge_mwh, b[1].cycle_count, b[1].manufacturer.clone(), b[1].chemistry.clone()), (None, None, None, None));
    }

    #[test]
    fn sem_baterias_a_lista_e_vazia() {
        assert!(parse_batteries("<BatteryReport><Batteries></Batteries></BatteryReport>").is_empty());
        assert!(parse_batteries("<BatteryReport></BatteryReport>").is_empty());
        assert!(parse_batteries("").is_empty());
        assert!(parse_batteries("<Batteries><Battery><Id>X</Id>").is_empty());
    }

    #[test]
    fn so_o_powercfg_do_windows_com_argumentos_fixos() {
        let fonte = include_str!("mod.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        for bad in ["powershell", "cmd.exe", "/change", "/setactive", "/delete", "/import", "/devicequery", "remove_dir", "fs::write"] {
            assert!(!codigo.contains(bad), "código contém {bad}");
        }
        assert_eq!(codigo.matches("Command::new").count(), 1);
        assert!(codigo.contains("\"powercfg.exe\"") && codigo.contains("\"/batteryreport\""));
        assert!(codigo.contains("check_destination("), "a pasta de destino é validada no backend");
        assert!(codigo.contains("remove_file(&xml_path)"), "o XML temporário é apagado");
    }

    /// Gera o relatório DE VERDADE em uma pasta temporária (somente leitura do sistema):
    /// `cargo test --lib relatorio_real_de_bateria -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn relatorio_real_de_bateria() {
        let dir = std::env::temp_dir().join(format!("jp-battery-real-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let r = generate(&dir.to_string_lossy());
        println!("{r:#?}");
        let _ = std::fs::remove_dir_all(&dir);
        let r = r.expect("este computador tem bateria");
        assert!(r.batteries.iter().any(|b| b.design_mwh.is_some() && b.full_charge_mwh.is_some()));
    }
}
