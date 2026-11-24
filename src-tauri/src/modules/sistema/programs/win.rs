//! B3 — leitura das chaves "Uninstall" do registro (somente leitura).

use super::parse::RawEntry;

/// Onde ficam os programas: (escopo, bits do programa, visão do registro, raiz, caminho).
#[derive(Clone, Copy)]
pub struct Root {
    pub scope: &'static str,
    /// 64 = programa de 64 bits, 32 = de 32 bits, `None` = não aplicável (usuário).
    pub bits: Option<u8>,
    pub machine: bool,
    pub wow64_32: bool,
}

pub const ROOTS: [Root; 3] = [
    Root { scope: "machine", bits: Some(64), machine: true, wow64_32: false },
    Root { scope: "machine", bits: Some(32), machine: true, wow64_32: true },
    Root { scope: "user", bits: None, machine: false, wow64_32: false },
];

const UNINSTALL: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";

/// Lê todas as subchaves de uma raiz. `None` = a raiz não existe/não pôde ser aberta.
/// O segundo valor conta subchaves que não puderam ser lidas.
#[cfg(windows)]
pub fn read_root(root: Root) -> Option<(Vec<RawEntry>, u32)> {
    use crate::system::win::{from_wide, wide};
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY,
        KEY_WOW64_64KEY, RRF_RT_REG_DWORD, RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ,
    };

    const NO_MORE_ITEMS: u32 = 259;

    struct Key(HKEY);
    impl Drop for Key {
        fn drop(&mut self) {
            unsafe { RegCloseKey(self.0) };
        }
    }

    fn open(parent: HKEY, path: &str, flags: u32) -> Option<Key> {
        let p = wide(path);
        let mut h: HKEY = null_mut();
        (unsafe { RegOpenKeyExW(parent, p.as_ptr(), 0, KEY_READ | flags, &mut h) } == 0).then_some(Key(h))
    }

    fn string(k: &Key, name: &str) -> Option<String> {
        let n = wide(name);
        let mut size: u32 = 0;
        let flags = RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ;
        if unsafe { RegGetValueW(k.0, null(), n.as_ptr(), flags, null_mut(), null_mut(), &mut size) } != 0 || size == 0 {
            return None;
        }
        let mut buf = vec![0u16; (size as usize).div_ceil(2) + 1];
        let mut size2 = (buf.len() * 2) as u32;
        (unsafe { RegGetValueW(k.0, null(), n.as_ptr(), flags, null_mut(), buf.as_mut_ptr().cast(), &mut size2) } == 0)
            .then(|| from_wide(&buf))
    }

    fn dword(k: &Key, name: &str) -> Option<u32> {
        let n = wide(name);
        let mut data: u32 = 0;
        let mut size = 4u32;
        (unsafe { RegGetValueW(k.0, null(), n.as_ptr(), RRF_RT_REG_DWORD, null_mut(), (&mut data as *mut u32).cast(), &mut size) } == 0)
            .then_some(data)
    }

    let hive = if root.machine { HKEY_LOCAL_MACHINE } else { HKEY_CURRENT_USER };
    // Visão explícita: a de 64 bits lê SOFTWARE\...; a de 32 bits lê SOFTWARE\WOW6432Node\...
    let view = if root.wow64_32 { KEY_WOW64_32KEY } else { KEY_WOW64_64KEY };
    let parent = open(hive, UNINSTALL, view)?;

    let (mut entries, mut skipped) = (Vec::new(), 0u32);
    for index in 0.. {
        let mut name = vec![0u16; 256];
        let mut len = name.len() as u32;
        let st = unsafe { RegEnumKeyExW(parent.0, index, name.as_mut_ptr(), &mut len, null(), null_mut(), null_mut(), null_mut()) };
        if st == NO_MORE_ITEMS {
            break;
        }
        if st != 0 {
            skipped += 1;
            if skipped > 64 {
                break; // proteção contra laço em caso de erro persistente
            }
            continue;
        }
        let sub_name = from_wide(&name);
        let Some(sub) = open(parent.0, &sub_name, view) else {
            skipped += 1;
            continue;
        };
        // Sem DisplayName não aparece em "Programas e Recursos": não é um programa para o técnico.
        let Some(display) = string(&sub, "DisplayName") else { continue };
        entries.push(RawEntry {
            name: display,
            version: string(&sub, "DisplayVersion"),
            publisher: string(&sub, "Publisher"),
            install_date: string(&sub, "InstallDate").or_else(|| dword(&sub, "InstallDate").map(|d| d.to_string())),
            size_kb: dword(&sub, "EstimatedSize"),
            system_component: dword(&sub, "SystemComponent") == Some(1),
            has_parent: string(&sub, "ParentKeyName").is_some(),
            release_type: string(&sub, "ReleaseType"),
        });
    }
    Some((entries, skipped))
}

#[cfg(not(windows))]
pub fn read_root(_root: Root) -> Option<(Vec<RawEntry>, u32)> {
    None
}
