//! Interpretação dos dados brutos do Windows. Funções puras, cobertas por testes.

/// O registro do Windows 11 ainda informa "Windows 10" em ProductName.
/// A partir do build 22000 o sistema é Windows 11.
pub fn normalize_product_name(name: &str, build: Option<u32>) -> String {
    let name = name.trim();
    match build {
        Some(b) if b >= 22000 && name.starts_with("Windows 10") => name.replacen("Windows 10", "Windows 11", 1),
        _ => name.to_string(),
    }
}

/// "26100" + UBR 4351 → "26100.4351".
pub fn format_build(current_build: Option<&str>, ubr: Option<u32>) -> Option<String> {
    let b = current_build?.trim();
    if b.is_empty() || !b.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    Some(match ubr {
        Some(u) => format!("{b}.{u}"),
        None => b.to_string(),
    })
}

/// Valor de PROCESSOR_ARCHITECTURE → rótulo exibido.
pub fn map_architecture(raw: &str) -> Option<String> {
    match raw.trim().to_ascii_uppercase().as_str() {
        "AMD64" => Some("x64".into()),
        "ARM64" => Some("ARM64".into()),
        "X86" => Some("x86".into()),
        "" => None,
        other => Some(other.to_string()),
    }
}

/// STORAGE_BUS_TYPE → nome legível. Valores desconhecidos retornam `None`.
pub fn bus_type_name(code: u32) -> Option<&'static str> {
    Some(match code {
        1 => "SCSI",
        3 => "ATA",
        7 => "USB",
        8 => "RAID",
        10 => "SAS",
        11 => "SATA",
        12 => "SD",
        13 => "MMC",
        14 | 15 => "Virtual",
        16 => "Storage Spaces",
        17 => "NVMe",
        _ => return None,
    })
}

fn read_u32(buf: &[u8], offset: usize) -> Option<u32> {
    buf.get(offset..offset + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

/// Lê uma string ASCII terminada em zero a partir de `offset` (0 = ausente).
fn read_cstr(buf: &[u8], offset: u32) -> Option<String> {
    if offset == 0 {
        return None;
    }
    let start = offset as usize;
    let rest = buf.get(start..)?;
    let end = rest.iter().position(|&c| c == 0).unwrap_or(rest.len());
    let s = String::from_utf8_lossy(&rest[..end]).trim().to_string();
    (!s.is_empty()).then_some(s)
}

/// Interpreta STORAGE_DEVICE_DESCRIPTOR: (modelo, código do barramento).
/// O número de série (offset 24) é deliberadamente ignorado.
pub fn parse_storage_descriptor(buf: &[u8]) -> Option<(Option<String>, u32)> {
    if buf.len() < 36 {
        return None;
    }
    let vendor = read_cstr(buf, read_u32(buf, 12)?);
    let product = read_cstr(buf, read_u32(buf, 16)?);
    let bus = read_u32(buf, 28)?;
    let model = match (vendor, product) {
        (Some(v), Some(p)) if p.to_lowercase().starts_with(&v.to_lowercase()) => Some(p),
        (Some(v), Some(p)) => Some(format!("{v} {p}")),
        (None, p) => p,
        (v, None) => v,
    };
    Some((model, bus))
}

/// STORAGE_DEVICE_DESCRIPTOR: fabricante (VendorIdOffset no offset 12). Usado pela A6.
/// "ATA" é um marcador genérico (disco SATA atrás de tradução SCSI), não um fabricante.
pub fn parse_vendor(buf: &[u8]) -> Option<String> {
    if buf.len() < 36 {
        return None;
    }
    let v = read_cstr(buf, read_u32(buf, 12)?)?;
    let v = v.trim().to_string();
    (!v.is_empty() && !v.eq_ignore_ascii_case("ATA")).then_some(v)
}

/// STORAGE_DEVICE_DESCRIPTOR: número de série (SerialNumberOffset no offset 24).
/// Usado SOMENTE pela A2 (identidade do dispositivo); a aba B não o expõe.
/// Retorna `None` se ausente, vazio ou sem caracteres imprimíveis.
pub fn parse_serial(buf: &[u8]) -> Option<String> {
    if buf.len() < 36 {
        return None;
    }
    let s = read_cstr(buf, read_u32(buf, 24)?)?;
    let s: String = s.chars().filter(|c| c.is_ascii_graphic()).collect();
    (!s.is_empty()).then_some(s)
}

/// STORAGE_DEVICE_DESCRIPTOR: indicador RemovableMedia (BOOLEAN no offset 10).
pub fn parse_removable(buf: &[u8]) -> Option<bool> {
    if buf.len() < 36 {
        return None;
    }
    Some(buf[10] != 0)
}

/// DEVICE_SEEK_PENALTY_DESCRIPTOR: `true` = disco mecânico (HDD).
pub fn parse_seek_penalty(buf: &[u8]) -> Option<bool> {
    if buf.len() < 9 {
        return None;
    }
    Some(buf[8] != 0)
}

pub fn media_type_from_seek_penalty(seek_penalty: Option<bool>) -> &'static str {
    match seek_penalty {
        Some(true) => "HDD",
        Some(false) => "SSD",
        None => "Desconhecido",
    }
}

/// DISK_GEOMETRY_EX: DiskSize (i64) no offset 24.
pub fn parse_disk_size(buf: &[u8]) -> Option<u64> {
    let b = buf.get(24..32)?;
    let size = i64::from_le_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]);
    (size > 0).then_some(size as u64)
}

/// Conta entradas RelationProcessorCore (0) em SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX.
pub fn count_processor_cores(buf: &[u8]) -> Option<u32> {
    let mut offset = 0usize;
    let mut cores = 0u32;
    while offset + 8 <= buf.len() {
        let relationship = read_u32(buf, offset)?;
        let size = read_u32(buf, offset + 4)? as usize;
        if size == 0 {
            break;
        }
        if relationship == 0 {
            cores += 1;
        }
        offset += size;
    }
    (cores > 0).then_some(cores)
}

/// Classifica o adaptador pelo IfType (IANA) e pela descrição.
/// `None` = ignorar (loopback, túneis).
pub fn classify_network(if_type: u32, description: &str) -> Option<&'static str> {
    const ETHERNET: u32 = 6;
    const LOOPBACK: u32 = 24;
    const WIFI: u32 = 71;
    const TUNNEL: u32 = 131;
    if if_type == LOOPBACK || if_type == TUNNEL {
        return None;
    }
    let d = description.to_lowercase();
    let virtual_hints = ["virtual", "hyper-v", "vmware", "virtualbox", "tap-", "wan miniport", "vpn", "loopback"];
    if virtual_hints.iter().any(|h| d.contains(h)) {
        return Some("virtual");
    }
    Some(match if_type {
        ETHERNET => "ethernet",
        WIFI => "wifi",
        _ => "outro",
    })
}

pub fn ipv4_to_string(b: [u8; 4]) -> String {
    format!("{}.{}.{}.{}", b[0], b[1], b[2], b[3])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_11_corrigido_pelo_build() {
        assert_eq!(normalize_product_name("Windows 10 Pro", Some(26100)), "Windows 11 Pro");
        assert_eq!(normalize_product_name("Windows 10 Pro", Some(19045)), "Windows 10 Pro");
        assert_eq!(normalize_product_name("Windows 10 Pro", None), "Windows 10 Pro");
        assert_eq!(normalize_product_name("Windows 11 Home", Some(22631)), "Windows 11 Home");
    }

    #[test]
    fn build_formatado() {
        assert_eq!(format_build(Some("26100"), Some(4351)).as_deref(), Some("26100.4351"));
        assert_eq!(format_build(Some("19045"), None).as_deref(), Some("19045"));
        assert_eq!(format_build(Some(""), Some(1)), None);
        assert_eq!(format_build(Some("abc"), None), None);
        assert_eq!(format_build(None, Some(1)), None);
    }

    #[test]
    fn arquitetura() {
        assert_eq!(map_architecture("AMD64").as_deref(), Some("x64"));
        assert_eq!(map_architecture("ARM64").as_deref(), Some("ARM64"));
        assert_eq!(map_architecture("x86").as_deref(), Some("x86"));
        assert_eq!(map_architecture(""), None);
    }

    #[test]
    fn barramentos() {
        assert_eq!(bus_type_name(17), Some("NVMe"));
        assert_eq!(bus_type_name(11), Some("SATA"));
        assert_eq!(bus_type_name(7), Some("USB"));
        assert_eq!(bus_type_name(999), None);
    }

    /// Monta um STORAGE_DEVICE_DESCRIPTOR sintético.
    fn descriptor(vendor: Option<&str>, product: Option<&str>, serial: &str, bus: u32) -> Vec<u8> {
        let mut buf = vec![0u8; 40];
        let mut strings = Vec::new();
        let mut put = |s: &str, buf: &mut Vec<u8>, field: usize| {
            let off = 40 + strings.len();
            strings.extend_from_slice(s.as_bytes());
            strings.push(0);
            buf[field..field + 4].copy_from_slice(&(off as u32).to_le_bytes());
        };
        if let Some(v) = vendor {
            put(v, &mut buf, 12);
        }
        if let Some(p) = product {
            put(p, &mut buf, 16);
        }
        put(serial, &mut buf, 24);
        buf[28..32].copy_from_slice(&bus.to_le_bytes());
        buf.extend_from_slice(&strings);
        buf
    }

    #[test]
    fn descritor_de_disco_sem_numero_de_serie() {
        let d = descriptor(None, Some("Samsung SSD 980 1TB  "), "S6XXSERIAL", 17);
        let (model, bus) = parse_storage_descriptor(&d).unwrap();
        assert_eq!(model.as_deref(), Some("Samsung SSD 980 1TB"));
        assert_eq!(bus, 17);
        assert!(!format!("{model:?}").contains("SERIAL"));
    }

    #[test]
    fn descritor_combina_fabricante_e_produto() {
        let d = descriptor(Some("WDC"), Some("WD10EZEX"), "X", 11);
        assert_eq!(parse_storage_descriptor(&d).unwrap().0.as_deref(), Some("WDC WD10EZEX"));
        let d = descriptor(Some("KINGSTON"), Some("KINGSTON SA400"), "X", 11);
        assert_eq!(parse_storage_descriptor(&d).unwrap().0.as_deref(), Some("KINGSTON SA400"));
    }

    #[test]
    fn descritor_curto_ou_offset_invalido() {
        assert!(parse_storage_descriptor(&[0u8; 10]).is_none());
        let mut d = descriptor(None, None, "X", 11);
        d[16..20].copy_from_slice(&9999u32.to_le_bytes()); // offset fora do buffer
        assert_eq!(parse_storage_descriptor(&d).unwrap().0, None);
    }

    #[test]
    fn numero_de_serie() {
        let d = descriptor(None, Some("Cruzer Fit"), "  4C530001231108  ", 7);
        assert_eq!(parse_serial(&d).as_deref(), Some("4C530001231108"));
        let mut sem = descriptor(None, Some("X"), "X", 7);
        sem[24..28].copy_from_slice(&0u32.to_le_bytes()); // offset 0 = ausente
        assert_eq!(parse_serial(&sem), None);
        let vazio = descriptor(None, Some("X"), "   ", 7);
        assert_eq!(parse_serial(&vazio), None);
        assert_eq!(parse_serial(&[0u8; 10]), None);
    }

    #[test]
    fn indicador_de_midia_removivel() {
        let mut d = descriptor(None, Some("Pendrive"), "X", 7);
        d[10] = 1;
        assert_eq!(parse_removable(&d), Some(true));
        d[10] = 0;
        assert_eq!(parse_removable(&d), Some(false));
        assert_eq!(parse_removable(&[0u8; 12]), None);
    }

    #[test]
    fn tipo_de_midia() {
        let mut b = vec![0u8; 12];
        b[8] = 1;
        assert_eq!(media_type_from_seek_penalty(parse_seek_penalty(&b)), "HDD");
        b[8] = 0;
        assert_eq!(media_type_from_seek_penalty(parse_seek_penalty(&b)), "SSD");
        assert_eq!(media_type_from_seek_penalty(parse_seek_penalty(&[0u8; 4])), "Desconhecido");
    }

    #[test]
    fn tamanho_do_disco() {
        let mut b = vec![0u8; 32];
        b[24..32].copy_from_slice(&512_110_190_592i64.to_le_bytes());
        assert_eq!(parse_disk_size(&b), Some(512_110_190_592));
        assert_eq!(parse_disk_size(&[0u8; 32]), None);
        assert_eq!(parse_disk_size(&[0u8; 10]), None);
    }

    #[test]
    fn contagem_de_nucleos() {
        // 3 entradas: núcleo (48 bytes), cache (40), núcleo (48).
        let mut b = Vec::new();
        for (rel, size) in [(0u32, 48u32), (2, 40), (0, 48)] {
            let mut e = vec![0u8; size as usize];
            e[0..4].copy_from_slice(&rel.to_le_bytes());
            e[4..8].copy_from_slice(&size.to_le_bytes());
            b.extend(e);
        }
        assert_eq!(count_processor_cores(&b), Some(2));
        assert_eq!(count_processor_cores(&[]), None);
        // Entrada com tamanho 0 não pode causar laço infinito.
        assert_eq!(count_processor_cores(&[0u8; 16]), None);
    }

    #[test]
    fn classificacao_de_rede() {
        assert_eq!(classify_network(6, "Realtek PCIe GbE"), Some("ethernet"));
        assert_eq!(classify_network(71, "Intel Wi-Fi 6 AX201"), Some("wifi"));
        assert_eq!(classify_network(6, "Hyper-V Virtual Ethernet Adapter"), Some("virtual"));
        assert_eq!(classify_network(24, "Loopback"), None);
        assert_eq!(classify_network(131, "Teredo"), None);
        assert_eq!(classify_network(23, "PPP"), Some("outro"));
    }

    #[test]
    fn ipv4() {
        assert_eq!(ipv4_to_string([192, 168, 0, 10]), "192.168.0.10");
    }
}
