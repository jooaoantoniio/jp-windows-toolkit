//! Unidades locais e removíveis: rótulo, sistema de arquivos, total e livre.
//!
//! Unidades de rede e de CD/DVD são ignoradas (podem ser lentas ou travar).
//! Avisos "insira um disco" do Windows são suprimidos durante a leitura.
//! O número de série do volume NÃO é lido.

use super::Volume;

#[cfg(windows)]
pub fn read_volumes() -> Result<Vec<Volume>, String> {
    use super::win::{from_wide, wide};
    use windows_sys::Win32::Storage::FileSystem::{GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW};
    use windows_sys::Win32::System::Diagnostics::Debug::{SetThreadErrorMode, SEM_FAILCRITICALERRORS, SEM_NOOPENFILEERRORBOX};

    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_FIXED: u32 = 3;

    let system_drive = crate::system_drive::read_system_drive().ok().map(|i| i.drive);

    let mut old_mode = 0;
    unsafe { SetThreadErrorMode(SEM_FAILCRITICALERRORS | SEM_NOOPENFILEERRORBOX, &mut old_mode) };

    let mask = unsafe { GetLogicalDrives() };
    let mut volumes = Vec::new();
    for i in 0..26u32 {
        if mask & (1 << i) == 0 {
            continue;
        }
        let letter = (b'A' + i as u8) as char;
        let root = format!("{letter}:\\");
        let root_w = wide(&root);
        let kind = unsafe { GetDriveTypeW(root_w.as_ptr()) };
        if kind != DRIVE_FIXED && kind != DRIVE_REMOVABLE {
            continue;
        }

        let (mut free_caller, mut total, mut free) = (0u64, 0u64, 0u64);
        if unsafe { GetDiskFreeSpaceExW(root_w.as_ptr(), &mut free_caller, &mut total, &mut free) } == 0 || total == 0 {
            continue; // removível sem mídia
        }

        let mut label = [0u16; 261];
        let mut fs = [0u16; 261];
        let has_info = unsafe {
            GetVolumeInformationW(
                root_w.as_ptr(),
                label.as_mut_ptr(),
                label.len() as u32,
                std::ptr::null_mut(), // número de série: não coletado
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                fs.as_mut_ptr(),
                fs.len() as u32,
            )
        } != 0;
        let text = |b: &[u16]| Some(from_wide(b).trim().to_string()).filter(|s| !s.is_empty());

        volumes.push(Volume {
            mount_point: root,
            label: if has_info { text(&label) } else { None },
            file_system: if has_info { text(&fs) } else { None },
            total_bytes: total,
            free_bytes: free,
            is_system: system_drive.as_deref() == Some(&format!("{letter}:")),
        });
    }

    unsafe { SetThreadErrorMode(old_mode, std::ptr::null_mut()) };

    if volumes.is_empty() {
        return Err("Nenhuma unidade local pôde ser lida.".into());
    }
    Ok(volumes)
}

#[cfg(not(windows))]
pub fn read_volumes() -> Result<Vec<Volume>, String> {
    Err("Disponível apenas no Windows.".into())
}
