//! A2 — interpretação de dados brutos e regras de elegibilidade. Funções puras, testadas.

/// Os descritores de volume ISO 9660/UDF começam no setor 16 (setores de 2048 bytes).
pub const SECTOR: usize = 2048;
pub const HEADER_OFFSET: u64 = 16 * SECTOR as u64;
/// Lemos os setores 16 a 20: suficiente para o descritor primário ISO 9660 e a sequência UDF.
pub const HEADER_LEN: usize = 5 * SECTOR;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct IsoSignature {
    pub iso9660: bool,
    pub udf: bool,
    pub volume_label: Option<String>,
}

/// Procura os identificadores padronizados nos setores lidos:
/// "CD001" (ISO 9660) e "NSR02"/"NSR03" (UDF; "BEA01" sozinho não basta).
pub fn parse_iso_header(buf: &[u8]) -> IsoSignature {
    let mut sig = IsoSignature::default();
    for sector in buf.chunks_exact(SECTOR) {
        match &sector[1..6] {
            b"CD001" => {
                sig.iso9660 = true;
                // Descritor primário (tipo 1): identificador do volume nos bytes 40..72.
                if sector[0] == 1 && sig.volume_label.is_none() {
                    sig.volume_label = clean_label(&sector[40..72]);
                }
            }
            b"NSR02" | b"NSR03" => sig.udf = true,
            _ => {}
        }
    }
    sig
}

fn clean_label(raw: &[u8]) -> Option<String> {
    let s: String = raw.iter().map(|&b| if b.is_ascii_graphic() || b == b' ' { b as char } else { ' ' }).collect();
    let s = s.trim().to_string();
    (!s.is_empty()).then_some(s)
}

/// Nome do formato reconhecido, ou `None` se não for uma imagem ISO.
pub fn iso_format(sig: &IsoSignature) -> Option<&'static str> {
    match (sig.iso9660, sig.udf) {
        (true, true) => Some("ISO 9660 + UDF"),
        (false, true) => Some("UDF"),
        (true, false) => Some("ISO 9660"),
        (false, false) => None,
    }
}

pub fn has_iso_extension(path: &str) -> bool {
    path.to_ascii_lowercase().ends_with(".iso")
}

/// STORAGE_DEVICE_NUMBER { DeviceType u32, DeviceNumber u32, PartitionNumber u32 }.
pub fn parse_device_number(buf: &[u8]) -> Option<u32> {
    let b = buf.get(4..8)?;
    if buf.len() < 12 {
        return None;
    }
    Some(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

// ---------------------------------------------------------------- elegibilidade

/// Capacidade mínima (bytes): a Microsoft pede pendrive "de 8 GB ou mais" (GB nominal, decimal);
/// pendrives de 8 GB têm ~7,9 bilhões de bytes. 7.500.000.000 bytes = 6,98 GiB.
pub const MIN_CAPACITY: u64 = 7_500_000_000;
/// Acima disso (59,60 GiB), provavelmente é um HD/SSD externo, não um pendrive.
pub const LARGE_CAPACITY: u64 = 64_000_000_000;

const BUS_USB: u32 = 7;
const BUS_SD: u32 = 12;
const BUS_MMC: u32 = 13;

/// Fatos sobre um disco, coletados somente com leituras.
#[derive(Debug, Clone)]
pub struct DeviceFacts {
    pub bus_code: u32,
    pub bus_name: Option<String>,
    pub removable: Option<bool>,
    pub size_bytes: u64,
    /// Contém a unidade onde o Windows está instalado.
    pub is_system_disk: bool,
    /// Foi possível identificar o disco do sistema?
    pub system_disk_known: bool,
    /// Contém a ISO selecionada.
    pub holds_iso: bool,
    /// Há ISO selecionada em unidade local cujo disco NÃO pôde ser identificado.
    pub iso_disk_unknown: bool,
    pub iso_size: Option<u64>,
    /// Bytes em uso nos volumes deste disco (total − livre).
    pub used_bytes: u64,
    /// Letras dos volumes deste disco.
    pub letters: Vec<String>,
    /// O dispositivo informou número de série ou ID PnP (identidade verificável).
    pub has_stable_id: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Eligibility {
    pub eligible: bool,
    /// Motivos do bloqueio (vazio se elegível).
    pub reasons: Vec<String>,
    /// Alertas para candidatos (nunca liberam nada sozinhos).
    pub warnings: Vec<String>,
}

/// 1 GiB = 2^30 bytes. Os cálculos são sempre em bytes inteiros; GiB serve só para exibir.
pub const GIB: u64 = 1_073_741_824;

/// "7,45 GiB" (duas casas, vírgula decimal, arredondamento inteiro).
pub fn gib(bytes: u64) -> String {
    let hundredths = (bytes as u128 * 100 + GIB as u128 / 2) / GIB as u128;
    format!("{},{:02} GiB", hundredths / 100, hundredths % 100)
}

/// "8.004.304.896 bytes" (separador de milhar brasileiro).
pub fn bytes_text(bytes: u64) -> String {
    let digits = bytes.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(c);
    }
    format!("{out} bytes")
}

/// "7,45 GiB (8.004.304.896 bytes)": o valor exato evita comparações ambíguas após o arredondamento.
pub fn size_text(bytes: u64) -> String {
    format!("{} ({})", gib(bytes), bytes_text(bytes))
}

/// Regras explícitas. Na dúvida, bloqueia.
pub fn evaluate(f: &DeviceFacts) -> Eligibility {
    let mut reasons = Vec::new();
    let mut warnings = Vec::new();

    if !f.system_disk_known {
        reasons.push("Não foi possível identificar o disco do sistema: todos os destinos ficam bloqueados por segurança.".to_string());
    }
    if f.is_system_disk {
        reasons.push("Disco do sistema: contém o Windows.".to_string());
    }
    if f.holds_iso {
        reasons.push("Contém a ISO selecionada (seria apagar a própria origem).".to_string());
    }
    if f.iso_disk_unknown {
        reasons.push("Não foi possível identificar o disco onde está a ISO: todos os destinos ficam bloqueados por segurança.".to_string());
    }
    if !matches!(f.bus_code, BUS_USB | BUS_SD | BUS_MMC) {
        let bus = f.bus_name.clone().unwrap_or_else(|| "não identificado".to_string());
        reasons.push(format!("Barramento {bus}: apenas dispositivos USB ou cartões SD são aceitos."));
    }
    if f.size_bytes < MIN_CAPACITY {
        reasons.push(format!(
            "Capacidade insuficiente: {} — o mínimo aceito é {} (pendrive de 8 GB nominais).",
            size_text(f.size_bytes),
            size_text(MIN_CAPACITY)
        ));
    }
    if let Some(iso) = f.iso_size {
        if f.size_bytes < iso {
            reasons.push(format!(
                "Menor que a ISO selecionada: dispositivo com {} < ISO com {}.",
                size_text(f.size_bytes),
                size_text(iso)
            ));
        }
    }

    if f.size_bytes > LARGE_CAPACITY {
        warnings.push(format!("Capacidade alta: {} — pode ser um HD ou SSD externo, não um pendrive.", size_text(f.size_bytes)));
    }
    if f.removable == Some(false) {
        warnings.push("O dispositivo não se identifica como mídia removível (comum em HDs e SSDs externos).".to_string());
    }
    if f.used_bytes > 0 {
        let letters = if f.letters.is_empty() { String::new() } else { format!(" em {}", f.letters.join(", ")) };
        warnings.push(format!("Contém dados: {} em uso{letters} — TUDO será apagado na gravação.", size_text(f.used_bytes)));
    } else if f.letters.is_empty() {
        warnings.push("Nenhum volume legível: o conteúdo atual não pôde ser verificado.".to_string());
    }
    if !f.has_stable_id {
        warnings.push(
            "Sem identificador estável (número de série e ID PnP não disponíveis): a identidade do dispositivo só pode ser conferida por número do disco, modelo e tamanho."
                .to_string(),
        );
    }

    // Bloqueado: só os motivos importam; alertas como "será apagado" confundiriam.
    if !reasons.is_empty() {
        warnings.clear();
    }
    Eligibility { eligible: reasons.is_empty(), reasons, warnings }
}

// ---------------------------------------------------------------- identidade

/// Identidade de um disco no momento da revisão. A letra da unidade NÃO faz parte
/// da identidade: ela pode mudar sem que o dispositivo mude.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeviceIdentity {
    pub number: u32,
    pub size_bytes: u64,
    pub model: Option<String>,
    pub serial: Option<String>,
    pub pnp_id: Option<String>,
}

/// Conferência que a futura gravação deverá fazer imediatamente antes de agir:
/// o disco `current` (relido agora) precisa ser exatamente o `reviewed`.
/// Exige ao menos um identificador estável na revisão e coincidência de todos
/// os identificadores disponíveis, do número do disco, do tamanho e do modelo.
/// Sem identificador estável, recusa (a gravação nunca pode confiar só no número).
#[allow(dead_code)] // usada apenas pelos testes até a fase de gravação existir
pub fn verify_identity(reviewed: &DeviceIdentity, current: &DeviceIdentity) -> Result<(), String> {
    if reviewed.serial.is_none() && reviewed.pnp_id.is_none() {
        return Err("O dispositivo revisado não tem identificador estável (número de série ou ID PnP).".into());
    }
    if let Some(id) = &reviewed.pnp_id {
        if current.pnp_id.as_ref() != Some(id) {
            return Err("O ID PnP do disco mudou: outro dispositivo pode estar conectado.".into());
        }
    }
    if let Some(sn) = &reviewed.serial {
        if current.serial.as_ref() != Some(sn) {
            return Err("O número de série do disco mudou: outro dispositivo pode estar conectado.".into());
        }
    }
    if current.number != reviewed.number {
        return Err(format!(
            "O dispositivo revisado agora é o Disco {} (era o Disco {}): revise novamente.",
            current.number, reviewed.number
        ));
    }
    if current.size_bytes != reviewed.size_bytes {
        return Err(format!(
            "O tamanho do disco mudou ({} → {}).",
            bytes_text(reviewed.size_bytes),
            bytes_text(current.size_bytes)
        ));
    }
    if current.model != reviewed.model {
        return Err("O modelo informado pelo disco mudou.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sector(id: &[u8; 5], kind: u8, label: &str) -> Vec<u8> {
        let mut s = vec![0u8; SECTOR];
        s[0] = kind;
        s[1..6].copy_from_slice(id);
        let l = label.as_bytes();
        s[40..40 + l.len()].copy_from_slice(l);
        for b in &mut s[40 + l.len()..72] {
            *b = b' ';
        }
        s
    }

    fn header(sectors: &[Vec<u8>]) -> Vec<u8> {
        let mut h: Vec<u8> = sectors.concat();
        h.resize(HEADER_LEN, 0);
        h
    }

    #[test]
    fn iso_do_windows_tem_iso9660_e_udf_e_rotulo() {
        let h = header(&[sector(b"CD001", 1, "CCCOMA_X64FRE_PT-BR_DV9"), sector(b"BEA01", 0, ""), sector(b"NSR02", 0, ""), sector(b"TEA01", 0, "")]);
        let s = parse_iso_header(&h);
        assert_eq!(iso_format(&s), Some("ISO 9660 + UDF"));
        assert_eq!(s.volume_label.as_deref(), Some("CCCOMA_X64FRE_PT-BR_DV9"));
    }

    #[test]
    fn so_iso9660_e_so_udf() {
        assert_eq!(iso_format(&parse_iso_header(&header(&[sector(b"CD001", 1, "X")]))), Some("ISO 9660"));
        assert_eq!(iso_format(&parse_iso_header(&header(&[sector(b"BEA01", 0, ""), sector(b"NSR03", 0, "")]))), Some("UDF"));
    }

    #[test]
    fn bea01_sozinho_nao_e_udf() {
        assert_eq!(iso_format(&parse_iso_header(&header(&[sector(b"BEA01", 0, "")]))), None);
    }

    #[test]
    fn arquivo_comum_nao_e_iso() {
        let texto = b"Isto nao e uma imagem ISO".repeat(500);
        assert_eq!(iso_format(&parse_iso_header(&texto)), None);
        assert_eq!(iso_format(&parse_iso_header(&[])), None);
        assert_eq!(iso_format(&parse_iso_header(&vec![0xFFu8; HEADER_LEN])), None);
    }

    #[test]
    fn rotulo_vazio_ou_com_lixo() {
        let s = parse_iso_header(&header(&[sector(b"CD001", 1, "")]));
        assert_eq!(s.volume_label, None);
        let mut sec = sector(b"CD001", 1, "WIN");
        sec[44] = 0x07; // caractere de controle vira espaço
        assert_eq!(parse_iso_header(&header(&[sec])).volume_label.as_deref(), Some("WIN"));
    }

    #[test]
    fn extensao_iso() {
        assert!(has_iso_extension(r"C:\Downloads\Win11.ISO"));
        assert!(!has_iso_extension(r"C:\Downloads\Win11.iso.txt"));
        assert!(!has_iso_extension(r"C:\Downloads\nota.txt"));
    }

    #[test]
    fn numero_do_disco() {
        let mut b = vec![0u8; 12];
        b[4..8].copy_from_slice(&3u32.to_le_bytes());
        assert_eq!(parse_device_number(&b), Some(3));
        assert_eq!(parse_device_number(&[0u8; 6]), None);
    }

    fn usb(size: u64) -> DeviceFacts {
        DeviceFacts {
            bus_code: 7,
            bus_name: Some("USB".into()),
            removable: Some(true),
            size_bytes: size,
            is_system_disk: false,
            system_disk_known: true,
            holds_iso: false,
            iso_disk_unknown: false,
            iso_size: None,
            used_bytes: 0,
            letters: vec!["E:".into()],
            has_stable_id: true,
        }
    }

    #[test]
    fn pendrive_vazio_de_8gb_e_candidato() {
        let e = evaluate(&usb(7_914_651_648));
        assert!(e.eligible, "{e:?}");
        assert!(e.reasons.is_empty());
    }

    #[test]
    fn pendrive_com_dados_e_candidato_com_aviso() {
        let mut f = usb(7_914_651_648);
        f.used_bytes = 5_086_474_240;
        let e = evaluate(&f);
        assert!(e.eligible);
        assert!(e.warnings.iter().any(|w| w.contains("TUDO será apagado")));
    }

    #[test]
    fn disco_do_sistema_e_bloqueado() {
        let mut f = usb(500_000_000_000);
        f.is_system_disk = true;
        let e = evaluate(&f);
        assert!(!e.eligible);
        assert!(e.reasons.iter().any(|r| r.contains("Disco do sistema")));
    }

    #[test]
    fn bloqueado_nao_mostra_alertas_de_gravacao() {
        let mut f = usb(500_000_000_000);
        f.is_system_disk = true;
        f.used_bytes = 200_000_000_000;
        let e = evaluate(&f);
        assert!(!e.eligible);
        assert!(e.warnings.is_empty(), "{:?}", e.warnings);
    }

    #[test]
    fn disco_da_iso_e_bloqueado() {
        let mut f = usb(32_000_000_000);
        f.holds_iso = true;
        assert!(!evaluate(&f).eligible);
    }

    #[test]
    fn sem_identificar_sistema_ou_disco_da_iso_tudo_bloqueado() {
        let mut f = usb(32_000_000_000);
        f.system_disk_known = false;
        assert!(!evaluate(&f).eligible);
        let mut g = usb(32_000_000_000);
        g.iso_disk_unknown = true;
        assert!(!evaluate(&g).eligible);
    }

    #[test]
    fn discos_internos_sao_bloqueados() {
        for (code, name) in [(11u32, "SATA"), (17, "NVMe"), (3, "ATA"), (8, "RAID"), (0, "")] {
            let mut f = usb(500_000_000_000);
            f.bus_code = code;
            f.bus_name = (!name.is_empty()).then(|| name.to_string());
            let e = evaluate(&f);
            assert!(!e.eligible, "barramento {code}");
            assert!(e.reasons.iter().any(|r| r.contains("Barramento")));
        }
    }

    #[test]
    fn pequeno_demais_ou_menor_que_a_iso() {
        assert!(!evaluate(&usb(4_000_000_000)).eligible);
        let mut f = usb(8_000_000_000);
        f.iso_size = Some(8_500_000_000);
        let e = evaluate(&f);
        assert!(!e.eligible);
        assert!(e.reasons.iter().any(|r| r.contains("Menor que a ISO")));
    }

    #[test]
    fn usb_grande_e_candidato_com_alerta_forte() {
        let mut f = usb(1_000_000_000_000);
        f.removable = Some(false);
        let e = evaluate(&f);
        assert!(e.eligible);
        assert!(e.warnings.iter().any(|w| w.contains("HD ou SSD externo")));
        assert!(e.warnings.iter().any(|w| w.contains("não se identifica como mídia removível")));
    }

    #[test]
    fn cartao_sd_e_aceito() {
        let mut f = usb(16_000_000_000);
        f.bus_code = 12;
        assert!(evaluate(&f).eligible);
    }

    // ------------------------------------------------ unidades (GiB, bytes exatos)

    #[test]
    fn gib_com_duas_casas_e_bytes_exatos() {
        assert_eq!(gib(GIB), "1,00 GiB");
        assert_eq!(gib(0), "0,00 GiB");
        assert_eq!(gib(8_004_304_896), "7,45 GiB"); // SanDisk do teste real
        assert_eq!(gib(8_731_574_272), "8,13 GiB"); // ISO do teste real
        assert_eq!(gib(MIN_CAPACITY), "6,98 GiB");
        assert_eq!(gib(LARGE_CAPACITY), "59,60 GiB");
        assert_eq!(gib(480_103_981_056), "447,13 GiB");
        assert_eq!(bytes_text(8_004_304_896), "8.004.304.896 bytes");
        assert_eq!(bytes_text(999), "999 bytes");
        assert_eq!(bytes_text(1_000), "1.000 bytes");
        assert_eq!(size_text(u64::MAX), "17179869184,00 GiB (18.446.744.073.709.551.615 bytes)");
    }

    #[test]
    fn mensagens_usam_gib_e_valores_coerentes() {
        // Caso real: pendrive de 8.004.304.896 bytes x ISO de 8.731.574.272 bytes.
        let mut f = usb(8_004_304_896);
        f.iso_size = Some(8_731_574_272);
        let e = evaluate(&f);
        assert!(!e.eligible);
        let r = e.reasons.iter().find(|r| r.contains("Menor que a ISO")).unwrap();
        assert_eq!(
            r,
            "Menor que a ISO selecionada: dispositivo com 7,45 GiB (8.004.304.896 bytes) < ISO com 8,13 GiB (8.731.574.272 bytes)."
        );
        let small = evaluate(&usb(4_000_000_000));
        assert!(small
            .reasons
            .iter()
            .any(|r| r.contains("3,73 GiB (4.000.000.000 bytes)") && r.contains("6,98 GiB (7.500.000.000 bytes)")));
        let mut big = usb(1_000_204_886_016);
        big.used_bytes = 5_086_474_240;
        let w = evaluate(&big).warnings;
        assert!(w.iter().any(|x| x.contains("931,51 GiB (1.000.204.886.016 bytes)")), "{w:?}");
        assert!(w.iter().any(|x| x.contains("4,74 GiB (5.086.474.240 bytes) em uso")), "{w:?}");
        // Nenhuma mensagem usa "GB" decimal para valores medidos.
        for m in e.reasons.iter().chain(small.reasons.iter()).chain(w.iter()) {
            assert!(!m.contains(" GB)") && !m.contains(" GB <") && !m.contains(" GB em uso"), "{m}");
        }
    }

    #[test]
    fn comparacao_por_bytes_mesmo_quando_gib_arredondado_e_igual() {
        // 1 byte a menos que a ISO: em GiB os dois aparecem iguais, mas o bloqueio vale.
        let mut f = usb(8_731_574_271);
        f.iso_size = Some(8_731_574_272);
        let e = evaluate(&f);
        assert!(!e.eligible);
        assert!(e.reasons.iter().any(|r| r.contains("8.731.574.271 bytes") && r.contains("8.731.574.272 bytes")));
        // Do mesmo tamanho: não bloqueia por tamanho.
        f.size_bytes = 8_731_574_272;
        assert!(evaluate(&f).eligible);
        // Exatamente no mínimo: aceito; 1 byte abaixo: bloqueado.
        assert!(evaluate(&usb(MIN_CAPACITY)).eligible);
        assert!(!evaluate(&usb(MIN_CAPACITY - 1)).eligible);
    }

    #[test]
    fn sem_identificador_estavel_gera_alerta_visivel() {
        let mut f = usb(16_000_000_000);
        f.has_stable_id = false;
        let e = evaluate(&f);
        assert!(e.eligible, "alerta não bloqueia nesta fase (não há gravação)");
        assert!(e.warnings.iter().any(|w| w.contains("Sem identificador estável")));
        assert!(!evaluate(&usb(16_000_000_000)).warnings.iter().any(|w| w.contains("Sem identificador estável")));
    }

    // ------------------------------------------------ identidade (dados sintéticos)

    const PNP_A: &str = r"USBSTOR\DISK&VEN_SANDISK&PROD_CRUZER_FIT&REV_1.00\4C530001&0";
    const PNP_B: &str = r"USBSTOR\DISK&VEN_SANDISK&PROD_CRUZER_FIT&REV_1.00\4C530099&0";

    fn ident(number: u32, serial: Option<&str>, pnp: Option<&str>) -> DeviceIdentity {
        DeviceIdentity {
            number,
            size_bytes: 8_004_304_896,
            model: Some("SanDisk Cruzer Fit".into()),
            serial: serial.map(str::to_string),
            pnp_id: pnp.map(str::to_string),
        }
    }

    #[test]
    fn identidade_igual_e_aceita() {
        let a = ident(1, Some("4C530001"), Some(PNP_A));
        assert_eq!(verify_identity(&a, &a.clone()), Ok(()));
    }

    #[test]
    fn troca_de_dispositivo_com_mesmo_numero_e_modelo_e_recusada() {
        // Mesmo Disco 1, mesmo modelo e tamanho, outro pendrive.
        let reviewed = ident(1, Some("4C530001"), Some(PNP_A));
        let other = ident(1, Some("4C530099"), Some(PNP_B));
        assert!(verify_identity(&reviewed, &other).unwrap_err().contains("ID PnP"));
        let only_serial = ident(1, Some("4C530001"), None);
        assert!(verify_identity(&only_serial, &ident(1, Some("4C530099"), None)).unwrap_err().contains("número de série"));
    }

    #[test]
    fn mudanca_no_numero_do_disco_e_recusada() {
        let reviewed = ident(1, Some("4C530001"), Some(PNP_A));
        let err = verify_identity(&reviewed, &ident(2, Some("4C530001"), Some(PNP_A))).unwrap_err();
        assert!(err.contains("agora é o Disco 2"), "{err}");
    }

    #[test]
    fn letra_da_unidade_nao_faz_parte_da_identidade() {
        // A letra (D: → E:) não entra na identidade: o mesmo disco continua sendo reconhecido.
        let a = ident(1, Some("4C530001"), Some(PNP_A));
        assert_eq!(verify_identity(&a, &ident(1, Some("4C530001"), Some(PNP_A))), Ok(()));
    }

    #[test]
    fn identificador_ausente_na_revisao_ou_agora_e_recusado() {
        let none = ident(1, None, None);
        assert!(verify_identity(&none, &none.clone()).unwrap_err().contains("não tem identificador estável"));
        let reviewed = ident(1, Some("4C530001"), Some(PNP_A));
        assert!(verify_identity(&reviewed, &ident(1, Some("4C530001"), None)).is_err());
    }

    #[test]
    fn tamanho_ou_modelo_diferente_e_recusado() {
        let a = ident(1, Some("4C530001"), Some(PNP_A));
        let mut b = a.clone();
        b.size_bytes += 512;
        assert!(verify_identity(&a, &b).unwrap_err().contains("tamanho"));
        let mut c = a.clone();
        c.model = Some("Outro".into());
        assert!(verify_identity(&a, &c).unwrap_err().contains("modelo"));
    }
}
