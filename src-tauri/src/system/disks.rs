//! Discos físicos: modelo, barramento, HDD/SSD e tamanho.
//!
//! Cada disco é aberto com acesso 0 (nem leitura nem escrita): apenas consultas
//! de propriedades via DeviceIoControl, que não exigem administrador e não
//! leem dados do disco.
//!
//! `probe_disks` também é usada pela A2 (identificação de mídias), que precisa
//! do número do disco, do código do barramento, do indicador de mídia removível
//! e do número de série (identidade). A aba B (`read_disks`) não expõe o número de série.

use super::parse::{bus_type_name, media_type_from_seek_penalty};
use super::PhysicalDisk;

/// Propriedades de um disco físico, obtidas sem ler dados do disco.
#[derive(Debug, Clone)]
pub struct DiskProbe {
    /// Número do disco (`\\.\PhysicalDriveN`).
    pub number: u32,
    pub model: Option<String>,
    /// STORAGE_BUS_TYPE (ver `parse::bus_type_name`); 0 = desconhecido.
    pub bus_code: u32,
    /// Indicador "mídia removível" informado pelo dispositivo.
    pub removable: Option<bool>,
    pub seek_penalty: Option<bool>,
    pub size_bytes: u64,
    /// Número de série informado pelo dispositivo. Usado APENAS pela A2;
    /// `read_disks` (aba B) não o repassa.
    pub serial: Option<String>,
    /// Fabricante informado pelo dispositivo (A6). `None` se ausente ou genérico ("ATA").
    pub vendor: Option<String>,
}

#[cfg(windows)]
pub(crate) mod device {
    //! Abertura de dispositivos com acesso 0 e consultas DeviceIoControl.
    use crate::system::win::wide;
    use std::ffi::c_void;
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{CreateFileW, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
    use windows_sys::Win32::System::IO::DeviceIoControl;

    /// Identificador de dispositivo aberto SEM permissão de leitura ou escrita.
    pub struct QueryHandle(*mut c_void);

    impl QueryHandle {
        /// Abre `path` (ex.: `\\.\PhysicalDrive1`, `\\.\D:`) com acesso 0.
        pub fn open(path: &str) -> Option<Self> {
            let p = wide(path);
            // Acesso 0: permite apenas consultas de propriedades; nenhum dado é lido ou gravado.
            let h = unsafe { CreateFileW(p.as_ptr(), 0, FILE_SHARE_READ | FILE_SHARE_WRITE, std::ptr::null(), OPEN_EXISTING, 0, std::ptr::null_mut()) };
            (h != INVALID_HANDLE_VALUE && !h.is_null()).then_some(Self(h))
        }

        /// Consulta DeviceIoControl; devolve os bytes retornados.
        pub fn ioctl(&self, code: u32, input: Option<&[u8]>, out_len: usize) -> Option<Vec<u8>> {
            self.ioctl_result(code, input, out_len).ok()
        }

        /// Como `ioctl`, mas preserva o código de erro do Windows (GetLastError) em caso de falha,
        /// para distinguir "não suportado" de "acesso negado" (A6).
        pub fn ioctl_result(&self, code: u32, input: Option<&[u8]>, out_len: usize) -> Result<Vec<u8>, u32> {
            let mut out = vec![0u8; out_len];
            let mut returned: u32 = 0;
            let (in_ptr, in_len) = match input {
                Some(i) => (i.as_ptr().cast(), i.len() as u32),
                None => (std::ptr::null(), 0),
            };
            let ok = unsafe {
                DeviceIoControl(self.0, code, in_ptr, in_len, out.as_mut_ptr().cast(), out.len() as u32, &mut returned, std::ptr::null_mut())
            };
            if ok == 0 {
                return Err(unsafe { windows_sys::Win32::Foundation::GetLastError() });
            }
            out.truncate(returned as usize);
            Ok(out)
        }
    }

    impl Drop for QueryHandle {
        fn drop(&mut self) {
            unsafe { CloseHandle(self.0) };
        }
    }
}

#[cfg(windows)]
pub fn probe_disks() -> Vec<DiskProbe> {
    use super::parse::{parse_disk_size, parse_removable, parse_seek_penalty, parse_serial, parse_storage_descriptor, parse_vendor};
    use device::QueryHandle;

    const IOCTL_STORAGE_QUERY_PROPERTY: u32 = 0x002D_1400;
    const IOCTL_DISK_GET_DRIVE_GEOMETRY_EX: u32 = 0x0007_00A0;
    const STORAGE_DEVICE_PROPERTY: u32 = 0;
    const STORAGE_DEVICE_SEEK_PENALTY_PROPERTY: u32 = 7;
    const MAX_DISKS: u32 = 32;

    /// STORAGE_PROPERTY_QUERY { PropertyId: u32, QueryType: u32 (0 = standard), AdditionalParameters }.
    fn query(property: u32) -> [u8; 12] {
        let mut q = [0u8; 12];
        q[0..4].copy_from_slice(&property.to_le_bytes());
        q
    }

    let mut disks = Vec::new();
    for n in 0..MAX_DISKS {
        let Some(h) = QueryHandle::open(&format!(r"\\.\PhysicalDrive{n}")) else { continue };
        let raw_descriptor = h.ioctl(IOCTL_STORAGE_QUERY_PROPERTY, Some(&query(STORAGE_DEVICE_PROPERTY)), 1024);
        let descriptor = raw_descriptor.as_deref().and_then(parse_storage_descriptor);
        let removable = raw_descriptor.as_deref().and_then(parse_removable);
        let serial = raw_descriptor.as_deref().and_then(parse_serial);
        let vendor = raw_descriptor.as_deref().and_then(parse_vendor);
        let seek_penalty = h
            .ioctl(IOCTL_STORAGE_QUERY_PROPERTY, Some(&query(STORAGE_DEVICE_SEEK_PENALTY_PROPERTY)), 12)
            .and_then(|b| parse_seek_penalty(&b));
        let size = h.ioctl(IOCTL_DISK_GET_DRIVE_GEOMETRY_EX, None, 256).and_then(|b| parse_disk_size(&b));
        drop(h);

        let Some(size_bytes) = size else { continue }; // sem mídia (ex.: leitor de cartão vazio)
        let (model, bus_code) = descriptor.unwrap_or((None, 0));
        disks.push(DiskProbe { number: n, model, bus_code, removable, seek_penalty, size_bytes, serial, vendor });
    }
    disks
}

#[cfg(not(windows))]
pub fn probe_disks() -> Vec<DiskProbe> {
    Vec::new()
}

pub fn read_disks() -> Result<Vec<PhysicalDisk>, String> {
    let disks: Vec<PhysicalDisk> = probe_disks()
        .into_iter()
        .map(|d| PhysicalDisk {
            id: d.number.to_string(),
            model: d.model,
            media_type: media_type_from_seek_penalty(d.seek_penalty),
            bus_type: bus_type_name(d.bus_code).map(str::to_string),
            size_bytes: d.size_bytes,
        })
        .collect();
    if disks.is_empty() {
        return Err("Nenhum disco físico pôde ser consultado.".into());
    }
    Ok(disks)
}
