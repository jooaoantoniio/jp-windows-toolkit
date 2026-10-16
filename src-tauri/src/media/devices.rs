//! A2 — identificação de discos e dispositivos removíveis (somente leitura).
//!
//! Discos e unidades são abertos com acesso 0 (apenas consultas de
//! propriedades). Nenhum dado é lido ou gravado nos dispositivos. Esta camada
//! NÃO contém nenhuma operação de gravação: ela só informa e classifica.

use super::parse::{evaluate, DeviceFacts};
use super::{IsoInfo, MediaDevice, MediaListing, MediaVolume};
use crate::system::parse::bus_type_name;

/// Número do disco físico que contém a unidade `letter` ("D:"), via
/// IOCTL_STORAGE_GET_DEVICE_NUMBER. `None` se não for possível determinar.
#[cfg(windows)]
pub fn disk_of_letter(letter: &str) -> Option<u32> {
    use crate::system::disks::device::QueryHandle;
    const IOCTL_STORAGE_GET_DEVICE_NUMBER: u32 = 0x002D_1080;
    let letter = letter.trim_end_matches('\\');
    let h = QueryHandle::open(&format!(r"\\.\{letter}"))?;
    h.ioctl(IOCTL_STORAGE_GET_DEVICE_NUMBER, None, 12)
        .and_then(|b| super::parse::parse_device_number(&b))
}

#[cfg(not(windows))]
pub fn disk_of_letter(_letter: &str) -> Option<u32> {
    None
}

/// Lista todos os discos com elegibilidade calculada. Nada é selecionado aqui.
pub fn list(iso: Option<&IsoInfo>) -> MediaListing {
    let read_at_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let system_disk = crate::system_drive::read_system_drive().ok().and_then(|i| disk_of_letter(&i.drive));
    let iso_drive = iso.and_then(|i| i.drive.clone());
    let iso_disk = iso_drive.as_deref().and_then(disk_of_letter);
    // ISO em unidade local cujo disco não foi identificado: bloquear tudo.
    let iso_disk_unknown = iso_drive.is_some() && iso_disk.is_none();

    // Volumes locais e removíveis (rótulo, sistema de arquivos, total, livre) mapeados para o disco.
    let volumes: Vec<(u32, MediaVolume)> = crate::system::volumes::read_volumes()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|v| {
            let letter = v.mount_point.trim_end_matches('\\').to_string();
            let disk = disk_of_letter(&letter)?;
            Some((
                disk,
                MediaVolume {
                    letter,
                    label: v.label,
                    file_system: v.file_system,
                    total_bytes: v.total_bytes,
                    free_bytes: v.free_bytes,
                },
            ))
        })
        .collect();

    let pnp_ids = super::pnp::disk_pnp_ids();

    let devices = crate::system::disks::probe_disks()
        .into_iter()
        .map(|d| {
            let pnp_id = pnp_ids.get(&d.number).cloned();
            let vols: Vec<MediaVolume> = volumes.iter().filter(|(n, _)| *n == d.number).map(|(_, v)| v.clone()).collect();
            let used_bytes = vols.iter().map(|v| v.total_bytes.saturating_sub(v.free_bytes)).sum();
            let facts = DeviceFacts {
                bus_code: d.bus_code,
                bus_name: bus_type_name(d.bus_code).map(str::to_string),
                removable: d.removable,
                size_bytes: d.size_bytes,
                is_system_disk: system_disk == Some(d.number),
                system_disk_known: system_disk.is_some(),
                holds_iso: iso_disk == Some(d.number),
                iso_disk_unknown,
                iso_size: iso.map(|i| i.size_bytes),
                used_bytes,
                letters: vols.iter().map(|v| v.letter.clone()).collect(),
                has_stable_id: d.serial.is_some() || pnp_id.is_some(),
            };
            let e = evaluate(&facts);
            MediaDevice {
                number: d.number,
                model: d.model,
                size_bytes: d.size_bytes,
                bus: facts.bus_name,
                removable: d.removable,
                serial_number: d.serial,
                pnp_id,
                volumes: vols,
                is_system_disk: facts.is_system_disk,
                holds_iso: facts.holds_iso,
                eligible: e.eligible,
                reasons: e.reasons,
                warnings: e.warnings,
            }
        })
        .collect();

    MediaListing { read_at_ms, system_disk, iso_disk, devices }
}
