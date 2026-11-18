//! B1 — Slots de memória RAM: total de slots da placa-mãe, pentes instalados, slots livres e, de cada pente,
//! o slot, a capacidade e a velocidade. Somente leitura (consultas CIM do próprio Windows), sem administrador.
//!
//! A leitura usa um script FIXO do PowerShell (só `Get-CimInstance` e `ConvertTo-Json`), sem dados variáveis.
//! Não lê números de série nem códigos de peça dos pentes.

use crate::ps::run_powershell;
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

/// Equivale ao comando:
/// `Get-CimInstance Win32_PhysicalMemoryArray` (MemoryDevices = slots) e `Get-CimInstance Win32_PhysicalMemory`
/// (um item por pente: DeviceLocator, Capacity, Speed, ConfiguredClockSpeed).
const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  $arrays = @(Get-CimInstance -ClassName Win32_PhysicalMemoryArray)
  $mods = @(Get-CimInstance -ClassName Win32_PhysicalMemory)
  $slots = 0
  foreach ($a in $arrays) { if ($a.MemoryDevices) { $slots += [int]$a.MemoryDevices } }
  $rows = @()
  foreach ($m in $mods) {
    $rows += [pscustomobject]@{
      slot = [string]$m.DeviceLocator
      bank = [string]$m.BankLabel
      capacity = [uint64]$m.Capacity
      speed = $m.Speed
      configuredSpeed = $m.ConfiguredClockSpeed
    }
  }
  ConvertTo-Json -InputObject ([pscustomobject]@{ slots = $slots; modules = @($rows) }) -Compress -Depth 3
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
"#;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryModule {
    /// Nome do slot informado pela placa-mãe (ex.: "DIMM A1", "ChannelA-DIMM0"). `None` = não informado.
    pub slot: Option<String>,
    /// Capacidade do pente em bytes. `None` = não informada.
    pub capacity_bytes: Option<u64>,
    /// Velocidade nominal do pente (MHz, como o Gerenciador de Tarefas). `None` = não informada.
    pub speed_mhz: Option<u32>,
    /// Velocidade em que o pente está funcionando agora. `None` = não informada.
    pub configured_speed_mhz: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemorySlots {
    /// Total de slots da placa-mãe. `None` quando o Windows não informa ou informa menos slots do que pentes.
    pub total_slots: Option<u32>,
    /// Pentes instalados.
    pub installed: u32,
    /// Slots livres (total − instalados). `None` quando o total não é confiável.
    pub free_slots: Option<u32>,
    pub modules: Vec<MemoryModule>,
}

fn text(v: &Value) -> Option<String> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(String::from)
}

fn positive_u32(v: &Value) -> Option<u32> {
    v.as_u64().filter(|&n| n > 0).and_then(|n| u32::try_from(n).ok())
}

/// Interpreta o JSON do script. Função pura (testável sem Windows).
pub fn parse(json: &str) -> Result<MemorySlots, String> {
    let root: Value = serde_json::from_str(json.trim()).map_err(|_| "Resposta inválida do Windows ao ler a memória.".to_string())?;
    // ConvertTo-Json pode devolver um objeto em vez de lista quando há um só pente.
    let raw = match &root["modules"] {
        Value::Array(items) => items.clone(),
        Value::Object(_) => vec![root["modules"].clone()],
        _ => Vec::new(),
    };
    let modules: Vec<MemoryModule> = raw
        .iter()
        .map(|m| MemoryModule {
            slot: text(&m["slot"]).or_else(|| text(&m["bank"])),
            capacity_bytes: m["capacity"].as_u64().filter(|&b| b > 0),
            speed_mhz: positive_u32(&m["speed"]),
            configured_speed_mhz: positive_u32(&m["configuredSpeed"]),
        })
        .collect();
    let installed = modules.len() as u32;
    // Algumas placas informam 0 ou menos slots do que pentes: nesse caso o total não é exibido como certo.
    let total_slots = positive_u32(&root["slots"]).filter(|&t| t >= installed);
    let free_slots = total_slots.map(|t| t - installed);
    Ok(MemorySlots { total_slots, installed, free_slots, modules })
}

fn read_blocking() -> Result<MemorySlots, String> {
    let out = run_powershell(SCRIPT, Duration::from_secs(30), &[]).map_err(|e| e.message)?;
    parse(&out)
}

/// Lê os slots e pentes de memória (somente leitura, sem administrador).
#[tauri::command]
pub async fn read_memory_slots() -> Result<MemorySlots, String> {
    tauri::async_runtime::spawn_blocking(read_blocking)
        .await
        .map_err(|e| format!("Falha ao ler a memória: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    const GB: u64 = 1024 * 1024 * 1024;

    #[test]
    fn quatro_slots_dois_pentes() {
        let json = format!(
            r#"{{"slots":4,"modules":[{{"slot":"DIMM A1","bank":"BANK 0","capacity":{},"speed":3200,"configuredSpeed":2933}},{{"slot":"DIMM B1","bank":"BANK 2","capacity":{},"speed":3200,"configuredSpeed":2933}}]}}"#,
            8 * GB,
            8 * GB
        );
        let r = parse(&json).unwrap();
        assert_eq!(r.total_slots, Some(4));
        assert_eq!(r.installed, 2);
        assert_eq!(r.free_slots, Some(2));
        assert_eq!(r.modules[0].slot.as_deref(), Some("DIMM A1"));
        assert_eq!(r.modules[0].capacity_bytes, Some(8 * GB));
        assert_eq!(r.modules[0].speed_mhz, Some(3200));
        assert_eq!(r.modules[0].configured_speed_mhz, Some(2933));
    }

    #[test]
    fn um_pente_vindo_como_objeto() {
        let json = format!(r#"{{"slots":2,"modules":{{"slot":"","bank":"ChannelA","capacity":{},"speed":0,"configuredSpeed":null}}}}"#, 16 * GB);
        let r = parse(&json).unwrap();
        assert_eq!(r.installed, 1);
        assert_eq!(r.free_slots, Some(1));
        assert_eq!(r.modules[0].slot.as_deref(), Some("ChannelA"), "sem DeviceLocator, usa o BankLabel");
        assert_eq!(r.modules[0].speed_mhz, None, "velocidade 0 = não informada");
    }

    #[test]
    fn total_de_slots_nao_confiavel_nao_vira_numero_inventado() {
        // Placa que informa 0 slots, ou menos slots do que pentes.
        for slots in ["0", "1", "null"] {
            let json = format!(r#"{{"slots":{slots},"modules":[{{"slot":"A","capacity":1}},{{"slot":"B","capacity":1}}]}}"#);
            let r = parse(&json).unwrap();
            assert_eq!(r.installed, 2);
            assert_eq!(r.total_slots, None, "slots={slots}");
            assert_eq!(r.free_slots, None, "slots={slots}");
        }
    }

    #[test]
    fn sem_pentes_e_json_invalido() {
        let r = parse(r#"{"slots":2,"modules":[]}"#).unwrap();
        assert_eq!((r.installed, r.free_slots), (0, Some(2)));
        assert!(parse("não é json").is_err());
    }

    #[test]
    fn script_so_le_e_nao_pede_serial() {
        let s = SCRIPT.to_lowercase();
        assert!(!s.contains("serial") && !s.contains("partnumber"), "o script não deve ler número de série nem código de peça");
        for proibido in ["set-", "remove-", "invoke-", "new-", "start-process", "$env:"] {
            assert!(!s.contains(proibido), "comando não permitido no script: {proibido}");
        }
    }

    /// Conferência manual: `cargo test --lib imprime_slots_de_memoria -- --ignored --nocapture`
    #[test]
    #[ignore]
    #[cfg(windows)]
    fn imprime_slots_de_memoria() {
        println!("{:#?}", read_blocking());
    }
}
