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
