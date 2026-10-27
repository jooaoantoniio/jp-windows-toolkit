//! A3 — Remover Boot: LEITURA das entradas BCD (este arquivo) e REMOÇÃO de uma entrada (`remove.rs`).
//!
//! O armazenamento BCD do sistema fica montado no registro em HKLM\BCD00000000 e só é legível por
//! administradores. Este módulo abre as chaves SOMENTE com KEY_READ: nada é criado, alterado ou
//! apagado, e nenhum programa externo é executado nesta leitura. O app NÃO solicita elevação: sem
//! privilégios, a leitura retorna o estado "needsAdmin".
//!
//! Sem administrador ainda são lidos: o tipo de firmware (GetFirmwareType) e o identificador da
//! entrada usada nesta inicialização (NtQuerySystemInformation, SystemBootEnvironmentInformation).

mod parse;
mod protect;
pub(crate) mod remove;

use parse::{build_store, BootEntry, RawObject};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BcdReport {
    pub read_at_ms: u64,
    /// "ok" | "needsAdmin" | "unsupported" | "error"
    pub status: &'static str,
    pub detail: Option<String>,
    pub error_code: Option<u32>,
    pub elevated: Option<bool>,
    /// "UEFI" | "BIOS" (`None` se não identificado).
    pub firmware: Option<&'static str>,
    /// Identificador da entrada usada nesta inicialização, informado pelo Windows.
    pub current_id: Option<String>,
    /// A entrada atual foi encontrada entre as entradas lidas?
    pub current_found: bool,
    pub default_id: Option<String>,
    pub timeout_seconds: Option<u64>,
    pub entries: Vec<BootEntry>,
    pub hidden_objects: u32,
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Monta o relatório a partir do resultado da leitura do registro (puro, testável).
fn report_from(
    store: Result<Vec<RawObject>, u32>,
    elevated: Option<bool>,
    firmware: Option<&'static str>,
    current_id: Option<String>,
) -> BcdReport {
    let base = |status, detail: Option<String>, code| BcdReport {
        read_at_ms: now_ms(),
        status,
        detail,
        error_code: code,
        elevated,
        firmware,
        current_id: current_id.clone(),
        current_found: false,
        default_id: None,
        timeout_seconds: None,
        entries: Vec::new(),
        hidden_objects: 0,
    };
    match store {
        Ok(objects) => {
            let parsed = build_store(&objects, current_id.as_deref());
            BcdReport {
                current_found: parsed.current_found,
                default_id: parsed.default_id,
                timeout_seconds: parsed.timeout_seconds,
                entries: parsed.entries,
                hidden_objects: parsed.hidden_objects,
                ..base("ok", None, None)
            }
        }
        Err(5) => base(
            "needsAdmin",
            Some("O Windows só permite ler o BCD a administradores. Abra o app com \"Executar como administrador\" para listar as entradas; o app não solicita elevação.".into()),
            Some(5),
        ),
        Err(2) => base("unsupported", Some("O armazenamento BCD do sistema não está disponível neste Windows.".into()), Some(2)),
        Err(code) => base("error", Some(format!("Falha ao ler o BCD (erro do Windows {code}).")), Some(code)),
    }
}

// ------------------------------------------------------------------ Windows

#[cfg(windows)]
mod win {
    use super::parse::{decode_reg_value, parse_element_id, RawObject};
    use crate::system::win::{from_wide, wide};
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ};

    /// Chave aberta SOMENTE para leitura; fechada no Drop.
    struct Key(HKEY);
    impl Drop for Key {
        fn drop(&mut self) {
            unsafe { RegCloseKey(self.0) };
        }
    }

    fn open(parent: HKEY, path: &str) -> Result<Key, u32> {
        let p = wide(path);
        let mut h: HKEY = std::ptr::null_mut();
        let r = unsafe { RegOpenKeyExW(parent, p.as_ptr(), 0, KEY_READ, &mut h) };
        if r == ERROR_SUCCESS {
            Ok(Key(h))
        } else {
            Err(r)
        }
    }

    fn subkeys(k: &Key) -> Vec<String> {
        let mut out = Vec::new();
        for i in 0..4096u32 {
            let mut name = [0u16; 256];
            let mut len = name.len() as u32;
            let r = unsafe {
                RegEnumKeyExW(k.0, i, name.as_mut_ptr(), &mut len, std::ptr::null(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut())
            };
            if r != ERROR_SUCCESS {
                break; // ERROR_NO_MORE_ITEMS ou falha: para
            }
            out.push(from_wide(&name[..len as usize]));
        }
        out
    }

    fn value(k: &Key, name: &str) -> Option<(u32, Vec<u8>)> {
        let n = wide(name);
        let mut kind: u32 = 0;
        let mut size: u32 = 0;
        if unsafe { RegQueryValueExW(k.0, n.as_ptr(), std::ptr::null(), &mut kind, std::ptr::null_mut(), &mut size) } != ERROR_SUCCESS {
            return None;
        }
        if size > 1 << 20 {
            return None; // valor anormalmente grande: ignorado
        }
        let mut data = vec![0u8; size as usize];
        if unsafe { RegQueryValueExW(k.0, n.as_ptr(), std::ptr::null(), &mut kind, data.as_mut_ptr(), &mut size) } != ERROR_SUCCESS {
            return None;
        }
        data.truncate(size as usize);
        Some((kind, data))
    }

    /// Lê HKLM\BCD00000000\Objects. `Err(código do Windows)` se a chave não puder ser aberta.
    pub fn read_store() -> Result<Vec<RawObject>, u32> {
        let objects = open(HKEY_LOCAL_MACHINE, r"BCD00000000\Objects")?;
        let mut out = Vec::new();
        for guid in subkeys(&objects) {
            let Ok(obj) = open(objects.0, &guid) else { continue };
            let object_type = open(obj.0, "Description")
                .ok()
                .and_then(|d| value(&d, "Type"))
                .and_then(|(t, b)| (t == 4 && b.len() >= 4).then(|| u32::from_le_bytes([b[0], b[1], b[2], b[3]])));
            let mut elements = Vec::new();
            if let Ok(els) = open(obj.0, "Elements") {
                for name in subkeys(&els) {
                    let Some(id) = parse_element_id(&name) else { continue };
                    let Ok(e) = open(els.0, &name) else { continue };
                    if let Some(v) = value(&e, "Element").and_then(|(t, b)| decode_reg_value(t, &b)) {
                        elements.push((id, v));
                    }
                }
            }
            out.push(RawObject { guid, object_type, elements });
        }
        Ok(out)
    }

    /// Identificador da entrada BCD desta inicialização (SystemBootEnvironmentInformation = 90).
    pub fn boot_identifier() -> Option<String> {
        #[link(name = "ntdll")]
        extern "system" {
            fn NtQuerySystemInformation(class: i32, info: *mut core::ffi::c_void, len: u32, ret: *mut u32) -> i32;
        }
        let mut buf = [0u8; 32]; // GUID BootIdentifier; FIRMWARE_TYPE; ULONGLONG BootFlags
        let mut ret = 0u32;
        let st = unsafe { NtQuerySystemInformation(90, buf.as_mut_ptr().cast(), buf.len() as u32, &mut ret) };
        if st != 0 || ret < 16 {
            return None;
        }
        super::parse::guid_from_bytes(&buf[..16])
    }

    pub fn firmware() -> Option<&'static str> {
        use windows_sys::Win32::System::SystemInformation::GetFirmwareType;
        let mut t = 0;
        if unsafe { GetFirmwareType(&mut t) } == 0 {
            return None;
        }
        match t {
            1 => Some("BIOS"),
            2 => Some("UEFI"),
            _ => None,
        }
    }
}

/// Lê as entradas BCD (somente leitura).
pub fn read_all() -> BcdReport {
    let elevated = crate::system::identity::read_privileges().ok().map(|p| p.is_elevated);
    #[cfg(windows)]
    {
        report_from(win::read_store(), elevated, win::firmware(), win::boot_identifier())
    }
    #[cfg(not(windows))]
    {
        report_from(Err(2), elevated, None, None)
    }
}

/// Comando "Carregar lista" (A3).
#[tauri::command]
pub async fn read_boot_entries() -> Result<BcdReport, String> {
    tauri::async_runtime::spawn_blocking(read_all)
        .await
        .map_err(|e| format!("Falha ao ler as entradas de inicialização: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acesso_negado_vira_requer_administrador_sem_entradas() {
        let r = report_from(Err(5), Some(false), Some("UEFI"), Some("{12345678-9abc-4def-8123-456789abcdef}".into()));
        assert_eq!(r.status, "needsAdmin");
        assert!(r.entries.is_empty() && r.default_id.is_none() && !r.current_found);
        assert!(r.detail.unwrap().contains("Executar como administrador"));
        // Dados que não dependem do BCD continuam disponíveis.
        assert_eq!(r.firmware, Some("UEFI"));
        assert!(r.current_id.is_some());
    }

    #[test]
    fn outros_erros() {
        assert_eq!(report_from(Err(2), None, None, None).status, "unsupported");
        let e = report_from(Err(1450), None, None, None);
        assert_eq!((e.status, e.error_code), ("error", Some(1450)));
    }

    #[test]
    fn leitura_vazia_e_ok_sem_entradas() {
        let r = report_from(Ok(vec![]), Some(true), Some("BIOS"), None);
        assert_eq!(r.status, "ok");
        assert!(r.entries.is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn leitura_real_sem_admin_nao_lista_nada_e_explica() {
        let r = read_all();
        if r.elevated == Some(false) {
            assert_eq!(r.status, "needsAdmin", "{r:?}");
            assert!(r.entries.is_empty());
        }
        assert!(r.firmware.is_some(), "tipo de firmware deve ser identificado");
        assert!(r.current_id.is_some(), "identificador da inicialização deve ser lido sem administrador");
    }

    /// Conferência manual: `cargo test --lib imprime_bcd -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_bcd() {
        println!("{}", serde_json::to_string_pretty(&read_all()).unwrap());
    }
}
