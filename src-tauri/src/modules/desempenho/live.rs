//! F — painel em tempo real. Somente leitura, por APIs nativas (sem abrir programas a cada leitura):
//! - CPU e disco: contadores de desempenho do Windows (PDH, nomes em inglês, que valem em qualquer idioma);
//! - RAM: `GlobalMemoryStatusEx`; espaço livre: `GetDiskFreeSpaceExW`; tempo ligado: `GetTickCount64`;
//! - processos: `K32EnumProcesses`.
//! A temperatura vem de outro comando (`perf_temperatures`), mais lento, chamado com menos frequência.

use super::{blocking, op_error};
use crate::drivers::OpError;
use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LiveSample {
    /// `None` na primeira leitura (o contador precisa de duas amostras).
    pub cpu_percent: Option<f64>,
    pub ram_percent: Option<f64>,
    pub ram_used_bytes: Option<u64>,
    pub ram_total_bytes: Option<u64>,
    /// Tempo ativo dos discos físicos (100 − ocioso), como no Gerenciador de Tarefas.
    pub disk_percent: Option<f64>,
    pub system_drive: Option<String>,
    pub disk_free_bytes: Option<u64>,
    pub disk_total_bytes: Option<u64>,
    pub uptime_seconds: Option<u64>,
    pub processes: Option<u32>,
}

/// Consulta PDH aberta (mantida entre leituras para calcular as taxas).
#[derive(Default)]
pub struct LiveState(Mutex<Option<pdh::Query>>);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Temperatures {
    /// Maior zona térmica ACPI (°C). Muitos computadores não informam: fica `None`.
    pub cpu_celsius: Option<f64>,
    /// Placa NVIDIA, pelo `nvidia-smi` do driver (°C), quando existe.
    pub gpu_celsius: Option<f64>,
    pub note: String,
}

fn clamp(v: f64) -> f64 {
    (v * 10.0).round().clamp(0.0, 1000.0) / 10.0
}

fn read(state: &LiveState) -> LiveSample {
    let mut s = LiveSample::default();
    {
        let mut q = state.0.lock().unwrap_or_else(|e| e.into_inner());
        if q.is_none() {
            *q = pdh::Query::open();
        }
        if let Some(query) = q.as_mut() {
            let (cpu, idle) = query.sample();
            s.cpu_percent = cpu.map(|v| clamp(v.min(100.0)));
            s.disk_percent = idle.map(|v| clamp(100.0 - v.min(100.0)));
        }
    }
    if let Some((load, total, avail)) = native::memory() {
        s.ram_percent = Some(load as f64);
        s.ram_total_bytes = Some(total);
        s.ram_used_bytes = Some(total.saturating_sub(avail));
    }
    if let Ok(info) = crate::system_drive::read_system_drive() {
        let root = format!("{}\\", info.drive.trim_end_matches('\\'));
        if let Some((free, total)) = crate::drivers::win::free_space(&root) {
            s.disk_free_bytes = Some(free);
            s.disk_total_bytes = Some(total);
        }
        s.system_drive = Some(info.drive);
    }
    s.uptime_seconds = crate::system::hardware::read_uptime().ok().map(|u| u.seconds);
    s.processes = native::process_count();
    s
}

/// Uma leitura do painel (rápida). A interface chama a cada 2 segundos enquanto o painel está visível.
#[tauri::command]
pub async fn perf_live(app: tauri::AppHandle) -> Result<LiveSample, OpError> {
    use tauri::Manager;
    blocking(move || Ok(read(&app.state::<LiveState>()))).await
}

pub(crate) const TEMP_SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$cpu = $null; $gpu = $null
try {
  $z = @(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop)
  $vals = @($z | ForEach-Object { ([double]$_.CurrentTemperature / 10) - 273.15 } | Where-Object { $_ -gt 1 -and $_ -lt 125 })
  if ($vals.Count -gt 0) { $cpu = [math]::Round(($vals | Measure-Object -Maximum).Maximum, 1) }
} catch {}
$smi = Join-Path $env:SystemRoot 'System32\nvidia-smi.exe'
if (Test-Path -LiteralPath $smi) {
  try {
    $t = & $smi --query-gpu=temperature.gpu --format=csv,noheader,nounits 2>$null | Select-Object -First 1
    if ([string]$t -match '^\s*(\d+)') { $gpu = [double]$Matches[1] }
  } catch {}
}
ConvertTo-Json -InputObject ([pscustomobject]@{ cpu = $cpu; gpu = $gpu }) -Compress
"#;

/// Temperaturas, quando o hardware informa. Nunca estima: sem sensor legível, fica "sem suporte".
#[tauri::command]
pub async fn perf_temperatures() -> Result<Temperatures, OpError> {
    blocking(|| {
        let out = crate::ps::run_powershell(TEMP_SCRIPT, Duration::from_secs(30), &[])?;
        let v = super::parse_json(&out)?;
        let cpu = super::num(&v["cpu"]);
        let gpu = super::num(&v["gpu"]);
        let note = match (cpu, gpu) {
            (None, None) => "Este computador não informa temperaturas ao Windows (ou exige administrador). Use o HWMonitor (D3) para ler os sensores.",
            (None, Some(_)) => "CPU: o Windows não informa a temperatura (use o HWMonitor). GPU: leitura do driver NVIDIA.",
            (Some(_), _) => "CPU: zona térmica ACPI informada pela placa-mãe (pode diferir do sensor do processador).",
        };
        Ok(Temperatures { cpu_celsius: cpu, gpu_celsius: gpu, note: note.into() })
    })
    .await
    .map_err(|e| op_error(e.code, e.message, true))
}

#[cfg(windows)]
mod native {
    /// (carga %, total, disponível) da memória física.
    pub fn memory() -> Option<(u32, u64, u64)> {
        use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        let mut m: MEMORYSTATUSEX = unsafe { std::mem::zeroed() };
        m.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        (unsafe { GlobalMemoryStatusEx(&mut m) } != 0).then_some((m.dwMemoryLoad, m.ullTotalPhys, m.ullAvailPhys))
    }

    pub fn process_count() -> Option<u32> {
        use windows_sys::Win32::System::ProcessStatus::K32EnumProcesses;
        let mut ids = vec![0u32; 4096];
        loop {
            let mut needed = 0u32;
            let bytes = (ids.len() * 4) as u32;
            if unsafe { K32EnumProcesses(ids.as_mut_ptr(), bytes, &mut needed) } == 0 {
                return None;
            }
            if needed < bytes || ids.len() >= 65536 {
                return Some(needed / 4);
            }
            ids.resize(ids.len() * 2, 0);
        }
    }
}

#[cfg(not(windows))]
mod native {
    pub fn memory() -> Option<(u32, u64, u64)> {
        None
    }
    pub fn process_count() -> Option<u32> {
        None
    }
}

#[cfg(windows)]
mod pdh {
    use windows_sys::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterValue, PdhOpenQueryW, PDH_FMT_COUNTERVALUE, PDH_FMT_DOUBLE,
    };

    type Handle = windows_sys::Win32::System::Performance::PDH_HQUERY;
    type Counter = windows_sys::Win32::System::Performance::PDH_HCOUNTER;

    pub struct Query {
        query: Handle,
        cpu: Option<Counter>,
        disk_idle: Option<Counter>,
    }

    // Os identificadores do PDH podem ser usados de qualquer thread; o acesso é serializado pelo Mutex.
    unsafe impl Send for Query {}

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn add(query: Handle, path: &str) -> Option<Counter> {
        let mut c: Counter = unsafe { std::mem::zeroed() };
        let p = wide(path);
        (unsafe { PdhAddEnglishCounterW(query, p.as_ptr(), 0, &mut c) } == 0).then_some(c)
    }

    fn value(c: Option<Counter>) -> Option<f64> {
        let c = c?;
        let mut v: PDH_FMT_COUNTERVALUE = unsafe { std::mem::zeroed() };
        let ok = unsafe { PdhGetFormattedCounterValue(c, PDH_FMT_DOUBLE, std::ptr::null_mut(), &mut v) } == 0;
        let d = unsafe { v.Anonymous.doubleValue };
        (ok && d.is_finite()).then_some(d)
    }

    impl Query {
        pub fn open() -> Option<Self> {
            let mut q: Handle = unsafe { std::mem::zeroed() };
            if unsafe { PdhOpenQueryW(std::ptr::null(), 0, &mut q) } != 0 {
                return None;
            }
            // "% Processor Utility" é o valor do Gerenciador de Tarefas (Windows 8+); senão, "% Processor Time".
            let cpu = add(q, "\\Processor Information(_Total)\\% Processor Utility").or_else(|| add(q, "\\Processor(_Total)\\% Processor Time"));
            let disk_idle = add(q, "\\PhysicalDisk(_Total)\\% Idle Time");
            unsafe { PdhCollectQueryData(q) };
            Some(Self { query: q, cpu, disk_idle })
        }

        /// (CPU %, disco ocioso %) desde a leitura anterior.
        pub fn sample(&mut self) -> (Option<f64>, Option<f64>) {
            if unsafe { PdhCollectQueryData(self.query) } != 0 {
                return (None, None);
            }
            (value(self.cpu), value(self.disk_idle))
        }
    }

    impl Drop for Query {
        fn drop(&mut self) {
            unsafe { PdhCloseQuery(self.query) };
        }
    }
}

#[cfg(not(windows))]
mod pdh {
    pub struct Query;
    impl Query {
        pub fn open() -> Option<Self> {
            None
        }
        pub fn sample(&mut self) -> (Option<f64>, Option<f64>) {
            (None, None)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn porcentagem_com_uma_casa_e_sem_negativos() {
        assert_eq!(clamp(12.345), 12.3);
        assert_eq!(clamp(-3.0), 0.0);
    }

    #[test]
    fn script_de_temperatura_so_le() {
        for proibido in ["Set-", "Remove-", "Stop-", "Start-Service", "Invoke-Expression"] {
            assert!(!TEMP_SCRIPT.contains(proibido), "{proibido}");
        }
        assert!(TEMP_SCRIPT.contains("$_ -gt 1 -and $_ -lt 125"), "descarta leituras impossíveis");
    }

    /// Conferência manual: `cargo test --lib imprime_painel -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_painel() {
        let st = LiveState::default();
        let _ = read(&st);
        std::thread::sleep(Duration::from_millis(1000));
        println!("{:?}", read(&st));
    }
}

#[cfg(test)]
pub(crate) fn read_for_test(state: &LiveState) -> LiveSample {
    read(state)
}
