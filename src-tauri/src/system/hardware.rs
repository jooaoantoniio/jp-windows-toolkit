//! B1 — placa de vídeo, tempo ligado e bateria (somente leitura, sem administrador).
//!
//! Temperatura NÃO é lida: o Windows não a expõe de forma confiável sem driver próprio ou
//! administrador (veja HWMonitor, na aba Úteis).

use super::win::{reg_qword, reg_string};
use super::{BatteryInfo, GpuInfo, UptimeInfo};
use std::time::{SystemTime, UNIX_EPOCH};

/// Classe "Display" do Windows: uma subchave 0000, 0001… por adaptador de vídeo instalado.
const DISPLAY_CLASS: &str = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";

/// Adaptadores de software que não são placas de vídeo (área de trabalho remota, espelhamento).
fn is_virtual_display(name: &str) -> bool {
    let n = name.to_lowercase();
    ["remote display", "mirror driver", "indirect display", "displaylink", "virtual display"].iter().any(|h| n.contains(h))
}

pub fn read_gpus() -> Result<Vec<GpuInfo>, String> {
    let mut list: Vec<GpuInfo> = Vec::new();
    for i in 0..32 {
        let key = format!(r"{DISPLAY_CLASS}\{i:04}");
        let Some(name) = reg_string(&key, "DriverDesc") else { continue };
        let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
        if is_virtual_display(&name) || list.iter().any(|g| g.name == name) {
            continue;
        }
        list.push(GpuInfo {
            name,
            driver_version: reg_string(&key, "DriverVersion"),
            // Zero ou ausente = memória compartilhada/não informada: nunca inventamos um valor.
            vram_bytes: reg_qword(&key, "HardwareInformation.qwMemorySize").filter(|&b| b > 0),
        });
    }
    if list.is_empty() {
        return Err("O Windows não listou nenhuma placa de vídeo.".into());
    }
    Ok(list)
}

/// Tempo desde a inicialização do Windows. Com a inicialização rápida ligada, só reiniciar
/// (não "desligar") zera esta contagem.
pub fn read_uptime() -> Result<UptimeInfo, String> {
    let ms = tick_count_ms().ok_or("O Windows não informou o tempo ligado.")?;
    let now_ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    Ok(UptimeInfo { seconds: ms / 1000, booted_at_ms: now_ms.saturating_sub(ms) })
}

#[cfg(windows)]
fn tick_count_ms() -> Option<u64> {
    Some(unsafe { windows_sys::Win32::System::SystemInformation::GetTickCount64() })
}

#[cfg(not(windows))]
fn tick_count_ms() -> Option<u64> {
    None
}

/// Interpreta SYSTEM_POWER_STATUS. `flag`: 128 = sem bateria, 255 = desconhecido, bit 8 = carregando.
pub fn battery_from_status(ac_line: u8, flag: u8, percent: u8, remaining_secs: u32) -> Result<BatteryInfo, String> {
    if flag == 255 {
        return Err("O Windows não informou o estado da bateria.".into());
    }
    if flag & 128 != 0 {
        return Err("Este computador não tem bateria.".into());
    }
    Ok(BatteryInfo {
        percent: (percent <= 100).then_some(percent),
        on_ac: match ac_line {
            0 => Some(false),
            1 => Some(true),
            _ => None,
        },
        charging: Some(flag & 8 != 0),
        // 0xFFFFFFFF = desconhecido (ex.: na tomada).
        remaining_minutes: (remaining_secs != u32::MAX).then_some(remaining_secs / 60),
    })
}

#[cfg(windows)]
pub fn read_battery() -> Result<BatteryInfo, String> {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut st: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    if unsafe { GetSystemPowerStatus(&mut st) } == 0 {
        return Err("O Windows não informou o estado da bateria.".into());
    }
    battery_from_status(st.ACLineStatus, st.BatteryFlag, st.BatteryLifePercent, st.BatteryLifeTime)
}

#[cfg(not(windows))]
pub fn read_battery() -> Result<BatteryInfo, String> {
    Err("Disponível apenas no Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adaptadores_de_software_nao_sao_placas() {
        assert!(is_virtual_display("Microsoft Remote Display Adapter"));
        assert!(!is_virtual_display("Intel(R) Iris(R) Xe Graphics"));
        assert!(!is_virtual_display("Microsoft Basic Display Adapter"));
    }

    #[test]
    fn bateria_sem_bateria_e_desconhecida() {
        assert_eq!(battery_from_status(1, 128, 255, u32::MAX).unwrap_err(), "Este computador não tem bateria.");
        assert!(battery_from_status(1, 255, 255, u32::MAX).is_err());
    }

    #[test]
    fn bateria_carregando_e_na_tomada() {
        let b = battery_from_status(1, 8, 64, u32::MAX).unwrap();
        assert_eq!((b.percent, b.on_ac, b.charging, b.remaining_minutes), (Some(64), Some(true), Some(true), None));
    }

    #[test]
    fn bateria_descarregando_com_estimativa() {
        let b = battery_from_status(0, 1, 40, 7260).unwrap();
        assert_eq!((b.percent, b.on_ac, b.charging, b.remaining_minutes), (Some(40), Some(false), Some(false), Some(121)));
        let u = battery_from_status(255, 1, 255, 0).unwrap();
        assert_eq!((u.percent, u.on_ac), (None, None), "255 = não informado");
    }

    #[cfg(windows)]
    #[test]
    fn leitura_real_de_video_e_tempo_ligado() {
        assert!(!read_gpus().expect("o Windows sempre tem um adaptador de vídeo").is_empty());
        let up = read_uptime().unwrap();
        assert!(up.booted_at_ms > 0 && up.seconds < 60 * 60 * 24 * 3650);
    }
}
