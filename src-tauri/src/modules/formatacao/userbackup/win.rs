//! A5 — localização das pastas do usuário (somente leitura).

use std::path::PathBuf;

/// Caminho REAL da pasta do usuário, como o Windows a conhece (respeita pastas redirecionadas,
/// como as do OneDrive). `None` se o id for desconhecido ou o Windows não a localizar.
#[cfg(windows)]
pub fn known_folder(id: &str) -> Option<PathBuf> {
    use crate::system::win::pwstr_to_string;
    use windows_sys::Win32::System::Com::CoTaskMemFree;
    use windows_sys::Win32::UI::Shell::{
        FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads, FOLDERID_Pictures, FOLDERID_Videos, SHGetKnownFolderPath,
    };

    let guid = match id {
        "desktop" => &FOLDERID_Desktop,
        "documents" => &FOLDERID_Documents,
        "downloads" => &FOLDERID_Downloads,
        "pictures" => &FOLDERID_Pictures,
        "videos" => &FOLDERID_Videos,
        _ => return None,
    };
    let mut raw: *mut u16 = std::ptr::null_mut();
    let hr = unsafe { SHGetKnownFolderPath(guid, 0, std::ptr::null_mut(), &mut raw) };
    let path = if hr >= 0 { Some(unsafe { pwstr_to_string(raw) }) } else { None };
    if !raw.is_null() {
        unsafe { CoTaskMemFree(raw as *const _) };
    }
    path.filter(|p| !p.is_empty()).map(PathBuf::from)
}

#[cfg(not(windows))]
pub fn known_folder(id: &str) -> Option<PathBuf> {
    let name = super::parse::folder_def(id)?.1;
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join(name))
}

/// Pastas AppData do usuário atual (Local ou Roaming), como o Windows as conhece.
#[cfg(windows)]
pub fn app_data(base: super::browsers::Base) -> Option<PathBuf> {
    use crate::system::win::pwstr_to_string;
    use windows_sys::Win32::System::Com::CoTaskMemFree;
    use windows_sys::Win32::UI::Shell::{FOLDERID_LocalAppData, FOLDERID_RoamingAppData, SHGetKnownFolderPath};

    let guid = match base {
        super::browsers::Base::Local => &FOLDERID_LocalAppData,
        super::browsers::Base::Roaming => &FOLDERID_RoamingAppData,
    };
    let mut raw: *mut u16 = std::ptr::null_mut();
    let hr = unsafe { SHGetKnownFolderPath(guid, 0, std::ptr::null_mut(), &mut raw) };
    let path = if hr >= 0 { Some(unsafe { pwstr_to_string(raw) }) } else { None };
    if !raw.is_null() {
        unsafe { CoTaskMemFree(raw as *const _) };
    }
    path.filter(|p| !p.is_empty()).map(PathBuf::from)
}

#[cfg(not(windows))]
pub fn app_data(base: super::browsers::Base) -> Option<PathBuf> {
    let var = match base {
        super::browsers::Base::Local => "LOCALAPPDATA",
        super::browsers::Base::Roaming => "APPDATA",
    };
    std::env::var_os(var).map(PathBuf::from)
}

/// O navegador está registrado em "App Paths" (instalação por usuário ou para todos, 64 ou 32 bits)?
#[cfg(windows)]
pub fn app_installed(exe: &str) -> bool {
    use crate::system::win::wide;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
    };
    if exe.is_empty() || exe.contains(['\\', '/']) {
        return false;
    }
    let path = wide(&format!(r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{exe}"));
    for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for view in [KEY_WOW64_64KEY, KEY_WOW64_32KEY] {
            let mut h: HKEY = std::ptr::null_mut();
            if unsafe { RegOpenKeyExW(root, path.as_ptr(), 0, KEY_READ | view, &mut h) } == 0 {
                unsafe { RegCloseKey(h) };
                return true;
            }
        }
    }
    false
}

#[cfg(not(windows))]
pub fn app_installed(_exe: &str) -> bool {
    false
}
