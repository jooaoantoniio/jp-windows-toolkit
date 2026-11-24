//! B2 — Dispositivos e Drivers: inventário PnP SOMENTE LEITURA.
//!
//! Usa as APIs nativas de Plug and Play do Windows (SetupAPI + CfgMgr32), as mesmas consultadas pelo
//! Gerenciador de Dispositivos e pelo `Get-PnpDevice`: nenhum programa externo é executado, e nenhum
//! dispositivo ou driver é instalado, atualizado, desativado, reiniciado ou removido.
//! Não exige administrador.

mod parse;

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    /// ID da instância PnP (único).
    pub instance_id: String,
    pub name: String,
    /// Nome da classe exibido pelo Windows (ex.: "Adaptadores de rede").
    pub class_name: Option<String>,
    /// Nome interno da classe (ex.: "Net").
    pub class_id: Option<String>,
    pub manufacturer: Option<String>,
    pub driver_provider: Option<String>,
    pub driver_version: Option<String>,
    /// "AAAA-MM-DD".
    pub driver_date: Option<String>,
    /// Arquivo INF do driver instalado (ex.: "oem12.inf").
    pub driver_inf: Option<String>,
    pub service: Option<String>,
    pub location: Option<String>,
    pub hardware_ids: Vec<String>,
    /// "ok" | "problem" | "disabled" | "disconnected" | "unknown"
    pub status: &'static str,
    pub problem_code: Option<u32>,
    pub problem_text: Option<String>,
    pub present: bool,
    /// Oculto no Gerenciador de Dispositivos por padrão (dispositivo de sistema/software).
    pub hidden: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceReport {
    pub read_at_ms: u64,
    pub elevated: Option<bool>,
    pub devices: Vec<DeviceInfo>,
    /// Dispositivos que não puderam ser lidos (ignorados, sem dados inventados).
    pub skipped: u32,
}

#[cfg(windows)]
mod win {
    use super::parse::{classify, filetime_to_date, problem_text, split_multi_sz, DN_NO_SHOW_IN_DM};
    use super::DeviceInfo;
    use crate::system::win::from_wide;
    use std::collections::HashMap;
    use windows_sys::core::GUID;
    use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
        CM_Get_DevNode_Status, CM_Get_Device_IDW, SetupDiDestroyDeviceInfoList, SetupDiEnumDeviceInfo, SetupDiGetClassDescriptionW,
        SetupDiGetClassDevsW, SetupDiGetDevicePropertyW, SetupDiGetDeviceRegistryPropertyW, CR_SUCCESS, DIGCF_ALLCLASSES, HDEVINFO,
        SP_DEVINFO_DATA, SPDRP_CLASS, SPDRP_DEVICEDESC, SPDRP_HARDWAREID, SPDRP_LOCATION_INFORMATION, SPDRP_MFG, SPDRP_SERVICE,
    };
    use windows_sys::Win32::Devices::Properties::{
        DEVPKEY_Device_DriverDate, DEVPKEY_Device_DriverInfPath, DEVPKEY_Device_DriverProvider, DEVPKEY_Device_DriverVersion,
        DEVPKEY_Device_IsPresent, DEVPKEY_Device_ProblemCode, DEVPKEY_NAME, DEVPROPTYPE,
    };
    use windows_sys::Win32::Foundation::{DEVPROPKEY, INVALID_HANDLE_VALUE};

    const DEVPROP_TYPE_UINT32: u32 = 0x07;
    const DEVPROP_TYPE_FILETIME: u32 = 0x10;
    const DEVPROP_TYPE_BOOLEAN: u32 = 0x11;
    const DEVPROP_TYPE_STRING: u32 = 0x12;

    /// Conjunto de dispositivos; destruído no Drop.
    struct DevSet(HDEVINFO);
    impl Drop for DevSet {
        fn drop(&mut self) {
            unsafe { SetupDiDestroyDeviceInfoList(self.0) };
        }
    }

    fn prop(set: HDEVINFO, dev: &SP_DEVINFO_DATA, key: &DEVPROPKEY) -> Option<(u32, Vec<u8>)> {
        let mut ty: DEVPROPTYPE = 0;
        let mut needed = 0u32;
        unsafe { SetupDiGetDevicePropertyW(set, dev, key, &mut ty, std::ptr::null_mut(), 0, &mut needed, 0) };
        if needed == 0 || needed > 64 * 1024 {
            return None;
        }
        let mut buf = vec![0u8; needed as usize];
        let ok = unsafe { SetupDiGetDevicePropertyW(set, dev, key, &mut ty, buf.as_mut_ptr(), needed, &mut needed, 0) } != 0;
        ok.then_some((ty, buf))
    }

    fn utf16(bytes: &[u8]) -> Vec<u16> {
        bytes.as_chunks::<2>().0.iter().map(|c| u16::from_le_bytes(*c)).collect()
    }

    fn text(s: String) -> Option<String> {
        let t = s.trim().to_string();
        (!t.is_empty()).then_some(t)
    }

    fn prop_string(set: HDEVINFO, dev: &SP_DEVINFO_DATA, key: &DEVPROPKEY) -> Option<String> {
        let (ty, b) = prop(set, dev, key)?;
        (ty == DEVPROP_TYPE_STRING).then(|| from_wide(&utf16(&b))).and_then(text)
    }

    fn prop_u32(set: HDEVINFO, dev: &SP_DEVINFO_DATA, key: &DEVPROPKEY) -> Option<u32> {
        let (ty, b) = prop(set, dev, key)?;
        (ty == DEVPROP_TYPE_UINT32 && b.len() >= 4).then(|| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn prop_bool(set: HDEVINFO, dev: &SP_DEVINFO_DATA, key: &DEVPROPKEY) -> Option<bool> {
        let (ty, b) = prop(set, dev, key)?;
        (ty == DEVPROP_TYPE_BOOLEAN && !b.is_empty()).then(|| b[0] != 0)
    }

    fn prop_date(set: HDEVINFO, dev: &SP_DEVINFO_DATA, key: &DEVPROPKEY) -> Option<String> {
        let (ty, b) = prop(set, dev, key)?;
        if ty != DEVPROP_TYPE_FILETIME || b.len() < 8 {
            return None;
        }
        filetime_to_date(u64::from_le_bytes(b[..8].try_into().ok()?))
    }

    fn reg(set: HDEVINFO, dev: &SP_DEVINFO_DATA, p: u32) -> Option<Vec<u16>> {
        let mut needed = 0u32;
        unsafe { SetupDiGetDeviceRegistryPropertyW(set, dev, p, std::ptr::null_mut(), std::ptr::null_mut(), 0, &mut needed) };
        if needed == 0 || needed > 64 * 1024 {
            return None;
        }
        let mut buf = vec![0u8; needed as usize];
        let ok = unsafe { SetupDiGetDeviceRegistryPropertyW(set, dev, p, std::ptr::null_mut(), buf.as_mut_ptr(), needed, &mut needed) } != 0;
        ok.then(|| utf16(&buf))
    }

    fn reg_string(set: HDEVINFO, dev: &SP_DEVINFO_DATA, p: u32) -> Option<String> {
        reg(set, dev, p).map(|w| from_wide(&w)).and_then(text)
    }

    fn class_description(guid: &GUID, cache: &mut HashMap<u128, Option<String>>) -> Option<String> {
        let k = (guid.data1 as u128) << 96 | (guid.data2 as u128) << 80 | (guid.data3 as u128) << 64 | u64::from_be_bytes(guid.data4) as u128;
        cache
            .entry(k)
            .or_insert_with(|| {
                let mut buf = [0u16; 256];
                let ok = unsafe { SetupDiGetClassDescriptionW(guid, buf.as_mut_ptr(), buf.len() as u32, std::ptr::null_mut()) } != 0;
                if ok {
                    text(from_wide(&buf))
                } else {
                    None
                }
            })
            .clone()
    }

    /// Lê todos os dispositivos conhecidos (presentes e desconectados). `Err` só se a lista não abrir.
    pub fn enumerate() -> Result<(Vec<DeviceInfo>, u32), String> {
        let h = unsafe { SetupDiGetClassDevsW(std::ptr::null(), std::ptr::null(), std::ptr::null_mut(), DIGCF_ALLCLASSES) };
        if h as isize == INVALID_HANDLE_VALUE as isize {
            return Err(format!("O Windows não forneceu a lista de dispositivos (erro {}).", std::io::Error::last_os_error()));
        }
        let set = DevSet(h);
        let mut classes = HashMap::new();
        let mut out = Vec::new();
        let mut skipped = 0u32;

        for index in 0..20_000u32 {
            let mut dev: SP_DEVINFO_DATA = unsafe { std::mem::zeroed() };
            dev.cbSize = std::mem::size_of::<SP_DEVINFO_DATA>() as u32;
            if unsafe { SetupDiEnumDeviceInfo(set.0, index, &mut dev) } == 0 {
                break; // ERROR_NO_MORE_ITEMS
            }

            let mut id = [0u16; 512];
            if unsafe { CM_Get_Device_IDW(dev.DevInst, id.as_mut_ptr(), id.len() as u32, 0) } != CR_SUCCESS {
                skipped += 1;
                continue;
            }
            let Some(instance_id) = text(from_wide(&id)) else {
                skipped += 1;
                continue;
            };

            // Estado: só existe para dispositivos presentes (devnode ativo).
            let (mut st, mut pr) = (0u32, 0u32);
            let live = unsafe { CM_Get_DevNode_Status(&mut st, &mut pr, dev.DevInst, 0) } == CR_SUCCESS;
            let present = prop_bool(set.0, &dev, &DEVPKEY_Device_IsPresent).unwrap_or(live);
            let (status_flags, problem) = if live { (Some(st), Some(pr)) } else { (None, prop_u32(set.0, &dev, &DEVPKEY_Device_ProblemCode)) };
            let status = classify(present, status_flags, problem);
            let problem_code = problem.filter(|&c| c != 0 && status != "ok");

            let name = prop_string(set.0, &dev, &DEVPKEY_NAME)
                .or_else(|| reg_string(set.0, &dev, SPDRP_DEVICEDESC))
                .unwrap_or_else(|| instance_id.clone());

            // Cópia local: em 32 bits (x86) o SP_DEVINFO_DATA é "packed" e não se pode tomar referência a um campo dele.
            let class_guid = dev.ClassGuid;
            out.push(DeviceInfo {
                name,
                class_name: class_description(&class_guid, &mut classes),
                class_id: reg_string(set.0, &dev, SPDRP_CLASS),
                manufacturer: reg_string(set.0, &dev, SPDRP_MFG),
                driver_provider: prop_string(set.0, &dev, &DEVPKEY_Device_DriverProvider),
                driver_version: prop_string(set.0, &dev, &DEVPKEY_Device_DriverVersion),
                driver_date: prop_date(set.0, &dev, &DEVPKEY_Device_DriverDate),
                driver_inf: prop_string(set.0, &dev, &DEVPKEY_Device_DriverInfPath),
                service: reg_string(set.0, &dev, SPDRP_SERVICE),
                location: reg_string(set.0, &dev, SPDRP_LOCATION_INFORMATION),
                hardware_ids: reg(set.0, &dev, SPDRP_HARDWAREID).map(|w| split_multi_sz(&w)).unwrap_or_default().into_iter().take(8).collect(),
                status,
                problem_text: problem_code.map(problem_text),
                problem_code,
                present,
                hidden: status_flags.is_some_and(|s| s & DN_NO_SHOW_IN_DM != 0),
                instance_id,
            });
        }
        Ok((out, skipped))
    }
}

/// Lê o inventário (somente leitura).
pub fn read_all() -> Result<DeviceReport, String> {
    let read_at_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let elevated = crate::system::identity::read_privileges().ok().map(|p| p.is_elevated);
    #[cfg(windows)]
    {
        let (devices, skipped) = win::enumerate()?;
        Ok(DeviceReport { read_at_ms, elevated, devices, skipped })
    }
    #[cfg(not(windows))]
    {
        let _ = (read_at_ms, elevated);
        Err("Disponível apenas no Windows.".into())
    }
}

/// Comando "Atualizar lista" (B2).
#[tauri::command]
pub async fn list_devices() -> Result<DeviceReport, String> {
    tauri::async_runtime::spawn_blocking(read_all)
        .await
        .map_err(|e| format!("Falha ao ler os dispositivos: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_em_camel_case_com_null_explicito() {
        let d = DeviceInfo {
            instance_id: "PCI\\X".into(),
            name: "Dispositivo".into(),
            class_name: None,
            class_id: None,
            manufacturer: None,
            driver_provider: None,
            driver_version: None,
            driver_date: None,
            driver_inf: None,
            service: None,
            location: None,
            hardware_ids: vec![],
            status: "problem",
            problem_code: Some(28),
            problem_text: Some(parse::problem_text(28)),
            present: true,
            hidden: false,
        };
        let j = serde_json::to_value(&d).unwrap();
        assert_eq!(j["instanceId"], "PCI\\X");
        assert!(j["driverVersion"].is_null());
        assert_eq!(j["problemCode"], 28);
    }

    /// Leitura REAL (somente leitura, sem administrador).
    #[cfg(windows)]
    #[test]
    fn leitura_real_e_coerente() {
        let r = read_all().expect("lista de dispositivos");
        assert!(r.devices.len() > 10, "um PC real tem dezenas de dispositivos");
        let ids: std::collections::HashSet<_> = r.devices.iter().map(|d| &d.instance_id).collect();
        assert_eq!(ids.len(), r.devices.len(), "IDs de instância únicos");
        assert!(r.devices.iter().any(|d| d.status == "ok"));
        for d in &r.devices {
            assert!(!d.name.is_empty());
            if d.status == "ok" {
                assert!(d.present && d.problem_code.is_none(), "{}", d.instance_id);
            }
            if d.status == "disconnected" {
                assert!(!d.present || d.problem_code == Some(45), "{}", d.instance_id);
            }
            assert_eq!(d.problem_code.is_some(), d.problem_text.is_some());
        }
    }

    /// Grava a leitura real em JSON (para conferir a validação da interface com dados reais):
    /// `B2_JSON=caminho.json cargo test --lib exporta_json -- --ignored`
    #[test]
    #[ignore]
    fn exporta_json() {
        let path = std::env::var("B2_JSON").expect("defina B2_JSON");
        std::fs::write(path, serde_json::to_string(&read_all().unwrap()).unwrap()).unwrap();
    }

    /// Conferência manual: `cargo test --lib imprime_dispositivos -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_dispositivos() {
        let r = read_all().unwrap();
        let count = |s: &str| r.devices.iter().filter(|d| d.status == s).count();
        println!(
            "total {} | ok {} | problema {} | desativado {} | desconectado {} | desconhecido {} | ocultos {} | ignorados {}",
            r.devices.len(),
            count("ok"),
            count("problem"),
            count("disabled"),
            count("disconnected"),
            count("unknown"),
            r.devices.iter().filter(|d| d.hidden).count(),
            r.skipped
        );
        for d in r.devices.iter().filter(|d| !matches!(d.status, "ok" | "disconnected")) {
            println!("{} | {} | {:?} | {:?}", d.status, d.name, d.class_name, d.problem_text);
        }
        for d in r.devices.iter().filter(|d| d.status == "ok").take(5) {
            println!("{d:?}");
        }
    }
}
