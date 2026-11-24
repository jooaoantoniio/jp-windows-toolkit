//! A2 — identificador PnP (instância de dispositivo) de cada disco físico.
//!
//! Enumera as interfaces de disco presentes (SetupAPI), descobre o número do
//! disco de cada uma (IOCTL_STORAGE_GET_DEVICE_NUMBER, acesso 0) e lê o ID da
//! instância (CM_Get_Device_IDW). Somente consultas; nada é aberto para leitura
//! ou escrita de dados.

use std::collections::HashMap;

/// Número do disco → ID PnP (ex.: `USBSTOR\DISK&VEN_SANDISK&PROD_CRUZER_FIT&REV_1.00\...`).
#[cfg(windows)]
pub fn disk_pnp_ids() -> HashMap<u32, String> {
    use crate::system::disks::device::QueryHandle;
    use crate::system::win::{from_wide, pwstr_to_string};
    use windows_sys::core::GUID;
    use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
        CM_Get_Device_IDW, SetupDiDestroyDeviceInfoList, SetupDiEnumDeviceInterfaces, SetupDiGetClassDevsW,
        SetupDiGetDeviceInterfaceDetailW, CR_SUCCESS, DIGCF_DEVICEINTERFACE, DIGCF_PRESENT, SP_DEVICE_INTERFACE_DATA,
        SP_DEVICE_INTERFACE_DETAIL_DATA_W, SP_DEVINFO_DATA,
    };
    use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;

    const IOCTL_STORAGE_GET_DEVICE_NUMBER: u32 = 0x002D_1080;
    // GUID_DEVINTERFACE_DISK {53F56307-B6BF-11D0-94F2-00A0C91EFB8B}
    const DISK: GUID = GUID::from_u128(0x53f56307_b6bf_11d0_94f2_00a0c91efb8b);

    let mut map = HashMap::new();
    let set = unsafe { SetupDiGetClassDevsW(&DISK, std::ptr::null(), std::ptr::null_mut(), DIGCF_PRESENT | DIGCF_DEVICEINTERFACE) };
    if set as isize == INVALID_HANDLE_VALUE as isize {
        return map;
    }

    for index in 0..64u32 {
        let mut iface: SP_DEVICE_INTERFACE_DATA = unsafe { std::mem::zeroed() };
        iface.cbSize = std::mem::size_of::<SP_DEVICE_INTERFACE_DATA>() as u32;
        if unsafe { SetupDiEnumDeviceInterfaces(set, std::ptr::null(), &DISK, index, &mut iface) } == 0 {
            break; // sem mais interfaces
        }

        // 1ª chamada: tamanho necessário do detalhe.
        let mut needed: u32 = 0;
        unsafe { SetupDiGetDeviceInterfaceDetailW(set, &iface, std::ptr::null_mut(), 0, &mut needed, std::ptr::null_mut()) };
        if needed == 0 {
            continue;
        }
        let mut buf = vec![0u64; (needed as usize).div_ceil(8) + 1]; // alinhado a 8 bytes
        let detail = buf.as_mut_ptr() as *mut SP_DEVICE_INTERFACE_DETAIL_DATA_W;
        unsafe { (*detail).cbSize = std::mem::size_of::<SP_DEVICE_INTERFACE_DETAIL_DATA_W>() as u32 };
        let mut devinfo: SP_DEVINFO_DATA = unsafe { std::mem::zeroed() };
        devinfo.cbSize = std::mem::size_of::<SP_DEVINFO_DATA>() as u32;
        if unsafe { SetupDiGetDeviceInterfaceDetailW(set, &iface, detail, needed, std::ptr::null_mut(), &mut devinfo) } == 0 {
            continue;
        }

        // Caminho da interface → número do disco (acesso 0).
        let path = unsafe { pwstr_to_string(std::ptr::addr_of!((*detail).DevicePath) as *const u16) };
        let Some(number) = QueryHandle::open(&path)
            .and_then(|h| h.ioctl(IOCTL_STORAGE_GET_DEVICE_NUMBER, None, 12))
            .and_then(|b| super::parse::parse_device_number(&b))
        else {
            continue;
        };

        // Instância do dispositivo → ID PnP.
        let mut id = [0u16; 512];
        if unsafe { CM_Get_Device_IDW(devinfo.DevInst, id.as_mut_ptr(), id.len() as u32, 0) } == CR_SUCCESS {
            let s = from_wide(&id).trim().to_string();
            if !s.is_empty() {
                map.insert(number, s);
            }
        }
    }

    unsafe { SetupDiDestroyDeviceInfoList(set) };
    map
}

#[cfg(not(windows))]
pub fn disk_pnp_ids() -> HashMap<u32, String> {
    HashMap::new()
}
