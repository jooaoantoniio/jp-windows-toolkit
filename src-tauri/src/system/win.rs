//! Auxiliares de baixo nível para APIs do Windows (somente leitura).

use std::ffi::c_void;
use std::ptr::null_mut;

/// Texto Rust → UTF-16 terminado em zero.
pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// UTF-16 (até o primeiro zero) → texto Rust.
pub fn from_wide(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

/// Lê uma string terminada em zero a partir de um ponteiro do Windows.
///
/// # Safety
/// `p` deve ser nulo ou apontar para uma string UTF-16 válida terminada em zero.
pub unsafe fn pwstr_to_string(p: *const u16) -> String {
    if p.is_null() {
        return String::new();
    }
    let mut len = 0usize;
    while *p.add(len) != 0 {
        len += 1;
        if len > 32_768 {
            break; // proteção contra memória corrompida
        }
    }
    String::from_utf16_lossy(std::slice::from_raw_parts(p, len))
}

#[cfg(windows)]
mod registry {
    use super::*;
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_DWORD, RRF_RT_REG_SZ};

    /// Valor REG_SZ em HKEY_LOCAL_MACHINE. `None` se ausente ou vazio.
    pub fn reg_string(subkey: &str, value: &str) -> Option<String> {
        let k = wide(subkey);
        let v = wide(value);
        let mut size: u32 = 0;
        // 1ª chamada: tamanho em bytes.
        let st = unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, k.as_ptr(), v.as_ptr(), RRF_RT_REG_SZ, null_mut(), null_mut(), &mut size) };
        if st != 0 || size == 0 {
            return None;
        }
        let mut buf = vec![0u16; (size as usize).div_ceil(2) + 1];
        let mut size2 = (buf.len() * 2) as u32;
        let st = unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                k.as_ptr(),
                v.as_ptr(),
                RRF_RT_REG_SZ,
                null_mut(),
                buf.as_mut_ptr() as *mut c_void,
                &mut size2,
            )
        };
        if st != 0 {
            return None;
        }
        let s = from_wide(&buf).trim().to_string();
        (!s.is_empty()).then_some(s)
    }

    /// Valor REG_DWORD em HKEY_LOCAL_MACHINE.
    pub fn reg_dword(subkey: &str, value: &str) -> Option<u32> {
        let k = wide(subkey);
        let v = wide(value);
        let mut data: u32 = 0;
        let mut size = std::mem::size_of::<u32>() as u32;
        let st = unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                k.as_ptr(),
                v.as_ptr(),
                RRF_RT_REG_DWORD,
                null_mut(),
                &mut data as *mut u32 as *mut c_void,
                &mut size,
            )
        };
        (st == 0).then_some(data)
    }
}

#[cfg(windows)]
mod registry_qword {
    use super::*;
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_QWORD};

    /// Valor REG_QWORD em HKEY_LOCAL_MACHINE.
    pub fn reg_qword(subkey: &str, value: &str) -> Option<u64> {
        let k = wide(subkey);
        let v = wide(value);
        let mut data: u64 = 0;
        let mut size = std::mem::size_of::<u64>() as u32;
        let st = unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                k.as_ptr(),
                v.as_ptr(),
                RRF_RT_REG_QWORD,
                null_mut(),
                &mut data as *mut u64 as *mut c_void,
                &mut size,
            )
        };
        (st == 0).then_some(data)
    }
}

#[cfg(windows)]
pub use registry::{reg_dword, reg_string};
#[cfg(windows)]
pub use registry_qword::reg_qword;

#[cfg(not(windows))]
pub fn reg_qword(_subkey: &str, _value: &str) -> Option<u64> {
    None
}

#[cfg(not(windows))]
pub fn reg_string(_subkey: &str, _value: &str) -> Option<String> {
    None
}

#[cfg(not(windows))]
pub fn reg_dword(_subkey: &str, _value: &str) -> Option<u32> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conversao_utf16() {
        let w = wide("Ação");
        assert_eq!(*w.last().unwrap(), 0);
        assert_eq!(from_wide(&w), "Ação");
        assert_eq!(from_wide(&[0x41, 0, 0x42]), "A");
        assert_eq!(unsafe { pwstr_to_string(w.as_ptr()) }, "Ação");
        assert_eq!(unsafe { pwstr_to_string(std::ptr::null()) }, "");
    }
}
