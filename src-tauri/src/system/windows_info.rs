//! Windows, processador e placa-mãe (registro + contagem de núcleos).

use super::parse::{count_processor_cores, format_build, map_architecture, normalize_product_name};
use super::win::{reg_dword, reg_string};
use super::{CpuInfo, MotherboardInfo, WindowsInfo};

const CURRENT_VERSION: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
const ENVIRONMENT: &str = r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment";
const CPU0: &str = r"HARDWARE\DESCRIPTION\System\CentralProcessor\0";
const BIOS: &str = r"HARDWARE\DESCRIPTION\System\BIOS";

pub fn read_windows() -> Result<WindowsInfo, String> {
    let product = reg_string(CURRENT_VERSION, "ProductName").ok_or("Nome do Windows não encontrado no registro.")?;
    let current_build = reg_string(CURRENT_VERSION, "CurrentBuild").or_else(|| reg_string(CURRENT_VERSION, "CurrentBuildNumber"));
    let build_num = current_build.as_deref().and_then(|b| b.trim().parse::<u32>().ok());
    Ok(WindowsInfo {
        product_name: normalize_product_name(&product, build_num),
        edition: reg_string(CURRENT_VERSION, "EditionID"),
        display_version: reg_string(CURRENT_VERSION, "DisplayVersion"),
        build: format_build(current_build.as_deref(), reg_dword(CURRENT_VERSION, "UBR")),
        architecture: reg_string(ENVIRONMENT, "PROCESSOR_ARCHITECTURE").and_then(|a| map_architecture(&a)),
        install_date_ms: reg_dword(CURRENT_VERSION, "InstallDate").filter(|&s| s > 0).map(|s| s as u64 * 1000),
    })
}

pub fn read_cpu() -> Result<CpuInfo, String> {
    let name = reg_string(CPU0, "ProcessorNameString").ok_or("Nome do processador não encontrado no registro.")?;
    Ok(CpuInfo {
        // O registro costuma trazer espaços repetidos no nome.
        name: name.split_whitespace().collect::<Vec<_>>().join(" "),
        physical_cores: physical_cores(),
        logical_cores: logical_cores(),
        base_clock_mhz: reg_dword(CPU0, "~MHz").filter(|&m| m > 0),
    })
}

pub fn read_motherboard() -> Result<MotherboardInfo, String> {
    let manufacturer = reg_string(BIOS, "BaseBoardManufacturer");
    let product = reg_string(BIOS, "BaseBoardProduct");
    if manufacturer.is_none() && product.is_none() {
        return Err("O fabricante não disponibiliza fabricante e modelo da placa-mãe.".into());
    }
    Ok(MotherboardInfo { manufacturer, product })
}

#[cfg(windows)]
fn logical_cores() -> Option<u32> {
    use windows_sys::Win32::System::Threading::{GetActiveProcessorCount, ALL_PROCESSOR_GROUPS};
    let n = unsafe { GetActiveProcessorCount(ALL_PROCESSOR_GROUPS) };
    (n > 0).then_some(n)
}

#[cfg(windows)]
fn physical_cores() -> Option<u32> {
    use windows_sys::Win32::System::SystemInformation::{GetLogicalProcessorInformationEx, RelationProcessorCore};
    let mut len: u32 = 0;
    unsafe { GetLogicalProcessorInformationEx(RelationProcessorCore, std::ptr::null_mut(), &mut len) };
    if len == 0 {
        return None;
    }
    // Buffer de u64 para garantir alinhamento de 8 bytes.
    let mut buf = vec![0u64; (len as usize).div_ceil(8)];
    let ok = unsafe { GetLogicalProcessorInformationEx(RelationProcessorCore, buf.as_mut_ptr().cast(), &mut len) };
    if ok == 0 {
        return None;
    }
    let bytes = unsafe { std::slice::from_raw_parts(buf.as_ptr() as *const u8, len as usize) };
    count_processor_cores(bytes)
}

#[cfg(not(windows))]
fn logical_cores() -> Option<u32> {
    None
}

#[cfg(not(windows))]
fn physical_cores() -> Option<u32> {
    None
}
