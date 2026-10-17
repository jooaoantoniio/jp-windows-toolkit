//! A4 — chamadas ao Windows usadas pelo backup de drivers. Todas são de LEITURA, exceto a
//! criação da pasta do backup (feita em `mod.rs`) e a execução do DISM.

/// Seletor de pastas nativo (SHBrowseForFolder). `Ok(None)` = cancelado.
#[cfg(windows)]
pub fn pick_folder(owner: Option<isize>) -> Result<Option<String>, String> {
    use crate::system::win::{from_wide, wide};
    use windows_sys::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows_sys::Win32::UI::Shell::{SHBrowseForFolderW, SHGetPathFromIDListEx, BIF_NEWDIALOGSTYLE, BIF_RETURNONLYFSDIRS, BROWSEINFOW, GPFIDL_DEFAULT};

    let title = wide("Escolha a pasta onde o backup dos drivers será salvo (de preferência um disco externo):");
    let mut display = vec![0u16; 260];
    let info = BROWSEINFOW {
        hwndOwner: owner.unwrap_or(0) as _,
        pidlRoot: std::ptr::null_mut(),
        pszDisplayName: display.as_mut_ptr(),
        lpszTitle: title.as_ptr(),
        ulFlags: BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE,
        lpfn: None,
        lParam: 0,
        iImage: 0,
    };

    // O diálogo com BIF_NEWDIALOGSTYLE exige COM em modo STA nesta thread.
    let com = unsafe { CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as _) };
    let pidl = unsafe { SHBrowseForFolderW(&info) };
    let result = if pidl.is_null() {
        Ok(None)
    } else {
        let mut buf = vec![0u16; 32_768];
        let ok = unsafe { SHGetPathFromIDListEx(pidl, buf.as_mut_ptr(), buf.len() as u32, GPFIDL_DEFAULT) };
        unsafe { CoTaskMemFree(pidl as *const _) };
        if ok == 0 {
            Err("A pasta escolhida não é uma pasta do sistema de arquivos (ex.: Bibliotecas ou Este Computador).".into())
        } else {
            Ok(Some(from_wide(&buf)))
        }
    };
    if com >= 0 {
        unsafe { CoUninitialize() };
    }
    result
}

#[cfg(not(windows))]
pub fn pick_folder(_owner: Option<isize>) -> Result<Option<String>, String> {
    Err("Disponível apenas no Windows.".into())
}

/// Espaço livre (para este usuário) e total do volume que contém `path`.
#[cfg(windows)]
pub fn free_space(path: &str) -> Option<(u64, u64)> {
    use crate::system::win::wide;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let p = wide(path);
    let (mut free_caller, mut total, mut free) = (0u64, 0u64, 0u64);
    let ok = unsafe { GetDiskFreeSpaceExW(p.as_ptr(), &mut free_caller, &mut total, &mut free) } != 0;
    (ok && total > 0).then_some((free_caller, total))
}

#[cfg(not(windows))]
pub fn free_space(_path: &str) -> Option<(u64, u64)> {
    None
}

/// Data e hora locais (ano, mês, dia, hora, minuto).
#[cfg(windows)]
pub fn local_time() -> (u16, u16, u16, u16, u16) {
    use windows_sys::Win32::System::SystemInformation::GetLocalTime;
    let mut t = unsafe { std::mem::zeroed() };
    unsafe { GetLocalTime(&mut t) };
    let t: windows_sys::Win32::Foundation::SYSTEMTIME = t;
    (t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute)
}

#[cfg(not(windows))]
pub fn local_time() -> (u16, u16, u16, u16, u16) {
    (1970, 1, 1, 0, 0)
}

/// Texto do console (página de código OEM, ex.: 850) → texto Rust.
#[cfg(windows)]
pub fn decode_console(bytes: &[u8]) -> String {
    use windows_sys::Win32::Globalization::{MultiByteToWideChar, CP_OEMCP};
    if bytes.is_empty() {
        return String::new();
    }
    let Ok(len) = i32::try_from(bytes.len()) else { return String::from_utf8_lossy(bytes).into_owned() };
    let n = unsafe { MultiByteToWideChar(CP_OEMCP, 0, bytes.as_ptr(), len, std::ptr::null_mut(), 0) };
    if n <= 0 {
        return String::from_utf8_lossy(bytes).into_owned();
    }
    let mut buf = vec![0u16; n as usize];
    unsafe { MultiByteToWideChar(CP_OEMCP, 0, bytes.as_ptr(), len, buf.as_mut_ptr(), n) };
    String::from_utf16_lossy(&buf)
}

#[cfg(not(windows))]
pub fn decode_console(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// Estimativa dos drivers de terceiros: os pacotes `oem*.inf` de `<Windows>\INF` e o tamanho das
/// suas pastas no DriverStore. Somente leitura; `None` se nada pôde ser lido.
#[cfg(windows)]
pub fn estimate_third_party(windows_dir: &str) -> Option<(u32, u64)> {
    use crate::system::win::{from_wide, wide};
    use windows_sys::Win32::Devices::DeviceAndDriverInstallation::SetupGetInfDriverStoreLocationW;

    let inf_dir = std::path::Path::new(windows_dir).join("INF");
    let entries = std::fs::read_dir(&inf_dir).ok()?;
    let mut packages = 0u32;
    let mut bytes = 0u64;
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().to_lowercase();
        if !(name.starts_with("oem") && name.ends_with(".inf")) {
            continue;
        }
        packages += 1;
        let file = wide(&e.path().to_string_lossy());
        let mut buf = vec![0u16; 1024];
        let mut needed = 0u32;
        let ok = unsafe {
            SetupGetInfDriverStoreLocationW(file.as_ptr(), std::ptr::null(), std::ptr::null(), buf.as_mut_ptr(), buf.len() as u32, &mut needed)
        } != 0;
        if !ok {
            continue; // pacote sem cópia no DriverStore: conta, mas sem tamanho
        }
        if let Some(dir) = std::path::Path::new(&from_wide(&buf)).parent() {
            bytes = bytes.saturating_add(super::dir_size(dir));
        }
    }
    Some((packages, bytes))
}

#[cfg(not(windows))]
pub fn estimate_third_party(_windows_dir: &str) -> Option<(u32, u64)> {
    None
}
