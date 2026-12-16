//! Leitura do sistema para a aba B (somente leitura, sem administrador).
//!
//! Cada categoria é coletada de forma isolada: falhas (ou panics) viram
//! `Reading::Unavailable` com o motivo, sem afetar as demais. Nenhuma categoria
//! lê números de série, endereços MAC, chave de produto ou dados do usuário.
//!
//! O formato serializado espelha `src/system/types.ts`.

// `disks`, `parse`, `volumes` e `win` também são usados pela A2 (crate::media).
pub(crate) mod disks;
pub(crate) mod hardware;
pub(crate) mod identity;
mod network;
pub(crate) mod parse;
pub mod report;
pub(crate) mod volumes;
pub(crate) mod win;
pub(crate) mod windows_info;

use serde::Serialize;
use std::panic::{catch_unwind, UnwindSafe};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "lowercase")]
pub enum Reading<T> {
    Available { value: T },
    Unavailable { reason: String },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsInfo {
    pub product_name: String,
    pub edition: Option<String>,
    pub display_version: Option<String>,
    pub build: Option<String>,
    pub architecture: Option<String>,
    /// Data de instalação registrada pelo Windows (ms desde 1970, UTC). Uma atualização de
    /// versão do Windows pode renová-la.
    pub install_date_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CpuInfo {
    pub name: String,
    pub physical_cores: Option<u32>,
    pub logical_cores: Option<u32>,
    pub base_clock_mhz: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryInfo {
    pub total_bytes: u64,
    pub available_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MotherboardInfo {
    pub manufacturer: Option<String>,
    pub product: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalDisk {
    pub id: String,
    pub model: Option<String>,
    /// "HDD" | "SSD" | "Desconhecido"
    pub media_type: &'static str,
    pub bus_type: Option<String>,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Volume {
    pub mount_point: String,
    pub label: Option<String>,
    pub file_system: Option<String>,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub is_system: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkInterface {
    pub name: String,
    /// "ethernet" | "wifi" | "virtual" | "outro"
    pub kind: &'static str,
    pub connected: Option<bool>,
    pub ipv4: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivilegeInfo {
    pub is_elevated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub name: String,
    pub driver_version: Option<String>,
    /// `None` = não informado (ex.: memória de vídeo compartilhada).
    pub vram_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UptimeInfo {
    pub seconds: u64,
    /// Momento da inicialização (ms desde 1970, UTC).
    pub booted_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatteryInfo {
    pub percent: Option<u8>,
    pub on_ac: Option<bool>,
    pub charging: Option<bool>,
    pub remaining_minutes: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSnapshot {
    /// Milissegundos desde 1970 (UTC); o frontend converte para ISO 8601.
    pub collected_at_ms: u64,
    pub windows: Reading<WindowsInfo>,
    pub cpu: Reading<CpuInfo>,
    pub memory: Reading<MemoryInfo>,
    pub motherboard: Reading<MotherboardInfo>,
    pub disks: Reading<Vec<PhysicalDisk>>,
    pub volumes: Reading<Vec<Volume>>,
    pub network: Reading<Vec<NetworkInterface>>,
    pub computer_name: Reading<String>,
    pub privileges: Reading<PrivilegeInfo>,
    pub gpu: Reading<Vec<GpuInfo>>,
    pub uptime: Reading<UptimeInfo>,
    pub battery: Reading<BatteryInfo>,
}

/// Executa uma leitura isolando erros e panics.
fn guard<T>(f: impl FnOnce() -> Result<T, String> + UnwindSafe) -> Reading<T> {
    match catch_unwind(f) {
        Ok(Ok(value)) => Reading::Available { value },
        Ok(Err(reason)) => Reading::Unavailable { reason },
        Err(_) => Reading::Unavailable {
            reason: "Erro interno ao ler esta categoria.".into(),
        },
    }
}

/// Coleta todas as categorias (chamar fora da thread principal).
pub fn collect() -> SystemSnapshot {
    let collected_at_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    SystemSnapshot {
        collected_at_ms,
        windows: guard(windows_info::read_windows),
        cpu: guard(windows_info::read_cpu),
        memory: guard(identity::read_memory),
        motherboard: guard(windows_info::read_motherboard),
        disks: guard(disks::read_disks),
        volumes: guard(volumes::read_volumes),
        network: guard(network::read_network),
        computer_name: guard(identity::read_computer_name),
        privileges: guard(identity::read_privileges),
        gpu: guard(hardware::read_gpus),
        uptime: guard(hardware::read_uptime),
        battery: guard(hardware::read_battery),
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn coleta_real_nao_expoe_dados_sensiveis() {
        let snap = collect();
        let json = serde_json::to_string(&snap).unwrap().to_lowercase();
        for proibido in ["serial", "\"mac", "macaddress", "productkey", "password", "username"] {
            assert!(!json.contains(proibido), "campo proibido na resposta: {proibido}");
        }
    }

    /// Conferência manual: `cargo test --lib imprime_snapshot -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_snapshot() {
        println!("{}", serde_json::to_string_pretty(&collect()).unwrap());
    }

    #[test]
    fn coleta_real_le_windows_e_memoria() {
        let snap = collect();
        assert!(matches!(snap.windows, Reading::Available { .. }), "{:?}", snap.windows);
        assert!(matches!(snap.memory, Reading::Available { .. }), "{:?}", snap.memory);
        assert!(snap.collected_at_ms > 0);
    }
}
