//! Memória, nome do computador e privilégios do próprio processo.

use super::{MemoryInfo, PrivilegeInfo};

#[cfg(windows)]
pub fn read_memory() -> Result<MemoryInfo, String> {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut st: MEMORYSTATUSEX = unsafe { std::mem::zeroed() };
    st.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
    if unsafe { GlobalMemoryStatusEx(&mut st) } == 0 || st.ullTotalPhys == 0 {
        return Err("O Windows não informou a memória instalada.".into());
    }
    Ok(MemoryInfo { total_bytes: st.ullTotalPhys, available_bytes: Some(st.ullAvailPhys) })
}

#[cfg(windows)]
pub fn read_computer_name() -> Result<String, String> {
    use super::win::from_wide;
    use windows_sys::Win32::System::SystemInformation::{ComputerNameDnsHostname, GetComputerNameExW};
    let mut size: u32 = 0;
    unsafe { GetComputerNameExW(ComputerNameDnsHostname, std::ptr::null_mut(), &mut size) };
    if size == 0 {
        return Err("O Windows não informou o nome do computador.".into());
    }
    let mut buf = vec![0u16; size as usize + 1];
    let mut size2 = buf.len() as u32;
    if unsafe { GetComputerNameExW(ComputerNameDnsHostname, buf.as_mut_ptr(), &mut size2) } == 0 {
        return Err("O Windows não informou o nome do computador.".into());
    }
    let name = from_wide(&buf).trim().to_string();
    if name.is_empty() {
        return Err("Nome do computador vazio.".into());
    }
    Ok(name)
}

/// Consulta se o PRÓPRIO processo está elevado. Não solicita elevação.
#[cfg(windows)]
pub fn read_privileges() -> Result<PrivilegeInfo, String> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_QUERY};
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    let mut token = std::ptr::null_mut();
    if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) } == 0 {
        return Err("Não foi possível consultar os privilégios do processo.".into());
    }
    let mut elevated: u32 = 0; // TOKEN_ELEVATION { TokenIsElevated: u32 }
    let mut ret: u32 = 0;
    let ok = unsafe {
        GetTokenInformation(token, TokenElevation, (&mut elevated as *mut u32).cast(), 4, &mut ret)
    };
    unsafe { CloseHandle(token) };
    if ok == 0 {
        return Err("Não foi possível consultar os privilégios do processo.".into());
    }
    Ok(PrivilegeInfo { is_elevated: elevated != 0 })
}

#[cfg(not(windows))]
pub fn read_memory() -> Result<MemoryInfo, String> {
    Err("Disponível apenas no Windows.".into())
}

#[cfg(not(windows))]
pub fn read_computer_name() -> Result<String, String> {
    Err("Disponível apenas no Windows.".into())
}

#[cfg(not(windows))]
pub fn read_privileges() -> Result<PrivilegeInfo, String> {
    Err("Disponível apenas no Windows.".into())
}
