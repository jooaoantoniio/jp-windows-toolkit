//! B4 — consulta ao serviço de licenciamento do Windows (slc.dll) e à tabela ACPI MSDM.
//! Somente leitura: nada é ativado, alterado ou removido, e nenhuma chave de produto é lida.

/// Um item de licenciamento do Windows (SKU) e seu estado.
#[derive(Debug, Clone)]
pub struct SkuStatus {
    /// `SLLICENSINGSTATUS` (0–6).
    pub status: u32,
    /// Minutos restantes de carência/validade (0 = sem prazo).
    pub grace_minutes: u32,
    /// `HRESULT` do motivo do estado.
    pub reason: i32,
    /// Ex.: "Windows(R) Operating System, RETAIL channel".
    pub description: Option<String>,
}

#[cfg(windows)]
pub fn read_licensing() -> Result<Vec<SkuStatus>, String> {
    use crate::system::win::{from_wide, wide};
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
    use windows_sys::core::GUID;
    use windows_sys::Win32::Foundation::{FreeLibrary, LocalFree};
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW};

    /// Biblioteca de licenciamento: só é procurada em System32.
    const LOAD_LIBRARY_SEARCH_SYSTEM32: u32 = 0x0000_0800;
    /// Identificador do aplicativo "Windows" no licenciamento.
    const WINDOWS_APP_ID: GUID = GUID { data1: 0x55c9_2734, data2: 0xd682, data3: 0x4d71, data4: [0x98, 0x3e, 0xd6, 0xec, 0x3f, 0x16, 0x05, 0x9f] };
    const SL_DATA_SZ: u32 = 1;

    #[repr(C)]
    struct SlStatus {
        sku_id: GUID,
        status: u32,
        grace_time: u32,
        total_grace_days: u32,
        reason: i32,
        validity_expiration: u64,
    }

    type SlOpen = unsafe extern "system" fn(*mut *mut c_void) -> i32;
    type SlClose = unsafe extern "system" fn(*mut c_void) -> i32;
    type SlGetStatus = unsafe extern "system" fn(*mut c_void, *const GUID, *const GUID, *const u16, *mut u32, *mut *mut SlStatus) -> i32;
    type SlGetSkuInfo = unsafe extern "system" fn(*mut c_void, *const GUID, *const u16, *mut u32, *mut u32, *mut *mut u8) -> i32;

    let dll = unsafe { LoadLibraryExW(wide("slc.dll").as_ptr(), null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32) };
    if dll.is_null() {
        return Err("O componente de licenciamento do Windows (slc.dll) não está disponível.".into());
    }
    // Libera a biblioteca ao sair, em qualquer caminho.
    struct Lib(*mut c_void);
    impl Drop for Lib {
        fn drop(&mut self) {
            unsafe { FreeLibrary(self.0) };
        }
    }
    let _lib = Lib(dll);

    macro_rules! proc {
        ($name:literal, $ty:ty) => {{
            match unsafe { GetProcAddress(dll, concat!($name, "\0").as_ptr()) } {
                Some(f) => unsafe { std::mem::transmute::<unsafe extern "system" fn() -> isize, $ty>(f) },
                None => return Err(format!("Função de licenciamento ausente ({}).", $name)),
            }
        }};
    }
    let sl_open: SlOpen = proc!("SLOpen", SlOpen);
    let sl_close: SlClose = proc!("SLClose", SlClose);
    let sl_status: SlGetStatus = proc!("SLGetLicensingStatusInformation", SlGetStatus);
    let sl_sku_info: SlGetSkuInfo = proc!("SLGetProductSkuInformation", SlGetSkuInfo);

    let mut handle: *mut c_void = null_mut();
    let hr = unsafe { sl_open(&mut handle) };
    if hr < 0 || handle.is_null() {
        return Err(format!("Não foi possível abrir o serviço de licenciamento (0x{:08X}).", hr as u32));
    }
    struct Handle(*mut c_void, SlClose);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe { (self.1)(self.0) };
        }
    }
    let _h = Handle(handle, sl_close);

    let (mut count, mut list): (u32, *mut SlStatus) = (0, null_mut());
    let hr = unsafe { sl_status(handle, &WINDOWS_APP_ID, null(), null(), &mut count, &mut list) };
    if hr < 0 || list.is_null() {
        return Err(format!("O Windows não informou o estado da licença (0x{:08X}).", hr as u32));
    }

    let mut out = Vec::new();
    for i in 0..count as usize {
        let item = unsafe { &*list.add(i) };
        // Descrição do SKU (contém o canal: RETAIL, OEM_DM, VOLUME_KMSCLIENT…). Nunca a chave.
        let mut description = None;
        let (mut ty, mut cb, mut ptr): (u32, u32, *mut u8) = (0, 0, null_mut());
        let hr = unsafe { sl_sku_info(handle, &item.sku_id, wide("Description").as_ptr(), &mut ty, &mut cb, &mut ptr) };
        if hr >= 0 && !ptr.is_null() {
            if ty == SL_DATA_SZ && cb >= 2 {
                let units = unsafe { std::slice::from_raw_parts(ptr as *const u16, (cb / 2) as usize) };
                description = Some(from_wide(units)).filter(|d| !d.is_empty());
            }
            unsafe { LocalFree(ptr.cast()) };
        }
        out.push(SkuStatus { status: item.status, grace_minutes: item.grace_time, reason: item.reason, description });
    }
    unsafe { LocalFree(list.cast()) };
    Ok(out)
}

#[cfg(not(windows))]
pub fn read_licensing() -> Result<Vec<SkuStatus>, String> {
    Err("Disponível apenas no Windows.".into())
}

/// Existe uma chave OEM gravada no firmware (tabela ACPI "MSDM")? Só confere se a tabela EXISTE:
/// o conteúdo (a chave) nunca é lido.
#[cfg(windows)]
pub fn firmware_key_present() -> Option<bool> {
    use windows_sys::Win32::System::SystemInformation::GetSystemFirmwareTable;
    // Assinaturas como no Windows: 'ACPI' e 'MDSM' (MSDM com os bytes invertidos).
    let provider = u32::from_be_bytes(*b"ACPI");
    let table = u32::from_be_bytes(*b"MDSM");
    let size = unsafe { GetSystemFirmwareTable(provider, table, std::ptr::null_mut(), 0) };
    Some(size > 0)
}

#[cfg(not(windows))]
pub fn firmware_key_present() -> Option<bool> {
    None
}
