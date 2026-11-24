//! A6 — interpretação de respostas S.M.A.R.T. (ATA) e do log de saúde NVMe. Funções puras, testadas.
//!
//! Regra central: um valor só é preenchido quando o dispositivo realmente o informou.
//! Atributo ausente vira `None` (nunca 0), e nada aqui conclui que um disco está saudável.

use serde::Serialize;

/// Maior inteiro representável sem perda em JavaScript (2^53 − 1).
const JS_SAFE_MAX: u64 = 9_007_199_254_740_991;

/// Atributo da tabela S.M.A.R.T. (formato ATA: 30 entradas de 12 bytes).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartAttribute {
    pub id: u8,
    /// Nome comum do atributo (os significados exatos variam por fabricante).
    pub name: Option<&'static str>,
    /// Valor normalizado atual e pior valor registrado (escala do fabricante).
    pub current: u8,
    pub worst: u8,
    /// Valor bruto (6 bytes, little-endian).
    pub raw: u64,
}

/// Indicadores extraídos. Cada campo é `None` quando o disco não informa o dado.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthMetrics {
    pub temperature_c: Option<i32>,
    pub power_on_hours: Option<u64>,
    pub power_cycles: Option<u64>,
    pub reallocated_sectors: Option<u64>,
    pub pending_sectors: Option<u64>,
    pub uncorrectable_sectors: Option<u64>,
    pub reported_uncorrectable: Option<u64>,
    pub crc_errors: Option<u64>,
    /// NVMe: erros de mídia e integridade de dados.
    pub media_errors: Option<u64>,
    /// NVMe: desligamentos inseguros.
    pub unsafe_shutdowns: Option<u64>,
    /// NVMe: percentual estimado de vida útil consumida (pode passar de 100).
    pub percentage_used: Option<u64>,
    /// NVMe: reserva disponível (%).
    pub available_spare: Option<u64>,
    /// NVMe: byte "Critical Warning" (0 = nenhum aviso).
    pub critical_warning: Option<u64>,
}

/// Nome comum de atributos ATA conhecidos. Outros IDs são específicos do fabricante.
pub fn attribute_name(id: u8) -> Option<&'static str> {
    Some(match id {
        1 => "Taxa de erros de leitura",
        5 => "Setores realocados",
        9 => "Horas ligado",
        10 => "Tentativas de rotação",
        12 => "Ciclos de liga/desliga",
        177 => "Nivelamento de desgaste",
        187 => "Erros incorrigíveis relatados",
        188 => "Comandos expirados",
        190 => "Temperatura do fluxo de ar",
        192 => "Desligamentos abruptos",
        194 => "Temperatura",
        196 => "Eventos de realocação",
        197 => "Setores pendentes",
        198 => "Setores incorrigíveis (offline)",
        199 => "Erros de CRC (interface)",
        231 => "Vida útil restante (SSD)",
        233 => "Desgaste da mídia",
        241 => "Total gravado",
        242 => "Total lido",
        _ => return None,
    })
}

/// IOCTL_STORAGE_PREDICT_FAILURE → `(PredictFailure, atributos)`.
///
/// Formato: ULONG PredictFailure + 512 bytes VendorSpecific. Em discos ATA o VendorSpecific
/// contém os dados S.M.A.R.T.: 2 bytes de revisão e 30 atributos de 12 bytes
/// (id, flags[2], atual, pior, bruto[6], reservado). Entradas com id 0 são vagas.
/// `None` se a resposta não tiver nem o indicador (menos de 4 bytes).
pub fn parse_predict_failure(buf: &[u8]) -> Option<(bool, Vec<SmartAttribute>)> {
    let flag = u32::from_le_bytes(buf.get(0..4)?.try_into().ok()?);
    let mut attrs: Vec<SmartAttribute> = Vec::new();
    for i in 0..30 {
        let off = 4 + 2 + i * 12;
        let Some(e) = buf.get(off..off + 12) else { break }; // resposta incompleta: para no que veio
        let id = e[0];
        if id == 0 || attrs.iter().any(|a| a.id == id) {
            continue;
        }
        let mut raw = 0u64;
        for k in (0..6).rev() {
            raw = (raw << 8) | e[5 + k] as u64;
        }
        attrs.push(SmartAttribute { id, name: attribute_name(id), current: e[3], worst: e[4], raw });
    }
    Some((flag != 0, attrs))
}

/// Indicadores a partir dos atributos ATA. Só usa atributos presentes.
pub fn ata_metrics(attrs: &[SmartAttribute]) -> HealthMetrics {
    let raw = |id: u8| attrs.iter().find(|a| a.id == id).map(|a| a.raw);
    let low32 = |id: u8| raw(id).map(|r| r & 0xFFFF_FFFF);
    // Temperatura: byte menos significativo do valor bruto (194; senão 190). Fora de 1..=125 °C é descartada.
    let temp = [194u8, 190]
        .iter()
        .filter_map(|&id| raw(id).map(|r| (r & 0xFF) as i32))
        .find(|t| (1..=125).contains(t));
    HealthMetrics {
        temperature_c: temp,
        power_on_hours: low32(9),
        power_cycles: low32(12),
        reallocated_sectors: low32(5),
        pending_sectors: low32(197),
        uncorrectable_sectors: low32(198),
        reported_uncorrectable: low32(187),
        crc_errors: low32(199),
        ..HealthMetrics::default()
    }
}

/// Campo de 128 bits do NVMe: só os 64 bits baixos e apenas se representáveis no JavaScript.
fn u128_low(buf: &[u8], off: usize) -> Option<u64> {
    let b = buf.get(off..off + 16)?;
    if b[8..].iter().any(|&x| x != 0) {
        return None; // acima de 2^64: não exibimos um valor truncado
    }
    let v = u64::from_le_bytes(b[0..8].try_into().ok()?);
    (v <= JS_SAFE_MAX).then_some(v)
}

/// Log de saúde NVMe (Log Identifier 02h, 512 bytes) → indicadores.
/// `None` se a resposta tiver menos de 512 bytes (incompleta).
pub fn parse_nvme_health(buf: &[u8]) -> Option<HealthMetrics> {
    if buf.len() < 512 {
        return None;
    }
    let kelvin = u16::from_le_bytes([buf[1], buf[2]]) as i32;
    let temp = (kelvin > 0).then(|| kelvin - 273).filter(|t| (1..=125).contains(t));
    Some(HealthMetrics {
        critical_warning: Some(buf[0] as u64),
        temperature_c: temp,
        available_spare: Some(buf[3] as u64),
        percentage_used: Some(buf[5] as u64),
        power_cycles: u128_low(buf, 112),
        power_on_hours: u128_low(buf, 128),
        unsafe_shutdowns: u128_low(buf, 144),
        media_errors: u128_low(buf, 160),
        ..HealthMetrics::default()
    })
}

/// Consulta IOCTL_STORAGE_QUERY_PROPERTY do log de saúde NVMe:
/// STORAGE_PROPERTY_QUERY { StorageDeviceProtocolSpecificProperty (50), PropertyStandardQuery }
/// seguido de STORAGE_PROTOCOL_SPECIFIC_DATA { ProtocolTypeNvme, NVMeDataTypeLogPage, log 02h, ... }.
pub const NVME_QUERY_LEN: usize = 8 + 40 + 512;
pub fn nvme_health_query() -> Vec<u8> {
    let mut q = vec![0u8; NVME_QUERY_LEN];
    let put = |q: &mut Vec<u8>, off: usize, v: u32| q[off..off + 4].copy_from_slice(&v.to_le_bytes());
    put(&mut q, 0, 50); // PropertyId
    put(&mut q, 4, 0); // QueryType = PropertyStandardQuery
    put(&mut q, 8, 3); // ProtocolType = ProtocolTypeNvme
    put(&mut q, 12, 2); // DataType = NVMeDataTypeLogPage
    put(&mut q, 16, 2); // ProtocolDataRequestValue = log 02h (SMART / Health Information)
    put(&mut q, 20, 0); // ProtocolDataRequestSubValue
    put(&mut q, 24, 40); // ProtocolDataOffset (a partir de ProtocolSpecificData)
    put(&mut q, 28, 512); // ProtocolDataLength
    q
}

/// STORAGE_PROTOCOL_DATA_DESCRIPTOR { Version, Size, ProtocolSpecificData } → bytes do log.
pub fn nvme_protocol_data(out: &[u8]) -> Option<&[u8]> {
    let rd = |off: usize| out.get(off..off + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    let offset = rd(8 + 16)?;
    let len = rd(8 + 20)?;
    out.get(8 + offset..8 + offset + len)
}

/// Classificação de uma falha do Windows ao consultar o S.M.A.R.T.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QueryFailure {
    /// O dispositivo, o driver ou a interface (ex.: ponte USB) não oferece o dado.
    Unsupported,
    /// O Windows negou o acesso: exigiria privilégio que o app não tem.
    NeedsAdmin,
    /// Qualquer outra falha.
    Error,
}

pub fn classify_failure(code: u32) -> QueryFailure {
    match code {
        5 => QueryFailure::NeedsAdmin, // ERROR_ACCESS_DENIED
        // ERROR_INVALID_FUNCTION, ERROR_NOT_SUPPORTED, ERROR_INVALID_PARAMETER, ERROR_IO_DEVICE
        // (o último é como o driver de disco responde a consultas que o dispositivo não implementa).
        1 | 50 | 87 | 1117 => QueryFailure::Unsupported,
        _ => QueryFailure::Error,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Resposta PREDICT_FAILURE sintética: indicador + atributos (id, atual, pior, bruto).
    fn predict(flag: u32, attrs: &[(u8, u8, u8, u64)]) -> Vec<u8> {
        let mut b = vec![0u8; 516];
        b[0..4].copy_from_slice(&flag.to_le_bytes());
        for (i, &(id, cur, worst, raw)) in attrs.iter().enumerate() {
            let o = 6 + i * 12;
            b[o] = id;
            b[o + 3] = cur;
            b[o + 4] = worst;
            b[o + 5..o + 11].copy_from_slice(&raw.to_le_bytes()[..6]);
        }
        b
    }

    #[test]
    fn tabela_ata_valida_com_valores_reais_de_um_ssd_sata() {
        // Mesmo formato observado no SSD SATA deste computador (valores sintéticos equivalentes).
        let b = predict(0, &[(1, 100, 100, 100), (9, 100, 100, 945), (12, 100, 100, 20), (187, 100, 100, 0), (194, 32, 51, 0x000B_0033_0020), (199, 100, 100, 0)]);
        let (fail, attrs) = parse_predict_failure(&b).unwrap();
        assert!(!fail);
        assert_eq!(attrs.len(), 6);
        assert_eq!(attrs[1], SmartAttribute { id: 9, name: Some("Horas ligado"), current: 100, worst: 100, raw: 945 });
        let m = ata_metrics(&attrs);
        assert_eq!(m.temperature_c, Some(32)); // byte baixo de 0x0B00330020
        assert_eq!(m.power_on_hours, Some(945));
        assert_eq!(m.power_cycles, Some(20));
        assert_eq!(m.reported_uncorrectable, Some(0));
        assert_eq!(m.crc_errors, Some(0));
        // Atributos ausentes NÃO viram zero.
        assert_eq!(m.reallocated_sectors, None);
        assert_eq!(m.pending_sectors, None);
        assert_eq!(m.uncorrectable_sectors, None);
        assert_eq!(m.media_errors, None);
    }

    #[test]
    fn falha_prevista_e_reconhecida() {
        let (fail, _) = parse_predict_failure(&predict(1, &[(5, 1, 1, 812)])).unwrap();
        assert!(fail);
        assert_eq!(ata_metrics(&parse_predict_failure(&predict(1, &[(5, 1, 1, 812)])).unwrap().1).reallocated_sectors, Some(812));
    }

    #[test]
    fn resposta_vazia_ou_curta_demais() {
        assert_eq!(parse_predict_failure(&[]), None);
        assert_eq!(parse_predict_failure(&[0, 0, 0]), None);
        // Só o indicador, sem tabela: sem atributos e sem indicadores.
        let (fail, attrs) = parse_predict_failure(&[0, 0, 0, 0]).unwrap();
        assert!(!fail && attrs.is_empty());
        assert_eq!(ata_metrics(&attrs), HealthMetrics::default());
    }

    #[test]
    fn resposta_incompleta_usa_so_as_entradas_inteiras() {
        let full = predict(0, &[(9, 100, 100, 10), (12, 100, 100, 3), (194, 30, 40, 30)]);
        let cut = &full[..6 + 12 * 2 + 5]; // 3ª entrada cortada ao meio
        let (_, attrs) = parse_predict_failure(cut).unwrap();
        assert_eq!(attrs.iter().map(|a| a.id).collect::<Vec<_>>(), vec![9, 12]);
        assert_eq!(ata_metrics(&attrs).temperature_c, None);
    }

    #[test]
    fn tabela_zerada_nao_inventa_atributos() {
        let (_, attrs) = parse_predict_failure(&vec![0u8; 516]).unwrap();
        assert!(attrs.is_empty());
    }

    #[test]
    fn ids_duplicados_e_temperatura_implausivel() {
        let (_, attrs) = parse_predict_failure(&predict(0, &[(194, 1, 1, 0), (194, 30, 30, 30), (190, 60, 60, 45)])).unwrap();
        assert_eq!(attrs.iter().filter(|a| a.id == 194).count(), 1, "só a primeira ocorrência");
        // 194 com byte baixo 0 é descartado; usa 190.
        assert_eq!(ata_metrics(&attrs).temperature_c, Some(45));
        let (_, hot) = parse_predict_failure(&predict(0, &[(194, 1, 1, 200)])).unwrap();
        assert_eq!(ata_metrics(&hot).temperature_c, None, "200 °C não é plausível");
    }

    #[test]
    fn horas_usam_apenas_os_32_bits_baixos() {
        let (_, attrs) = parse_predict_failure(&predict(0, &[(9, 100, 100, 0x0000_1234_0000_03E8)])).unwrap();
        assert_eq!(ata_metrics(&attrs).power_on_hours, Some(1000));
    }

    fn nvme_log() -> Vec<u8> {
        let mut b = vec![0u8; 512];
        b[0] = 0; // sem aviso crítico
        b[1..3].copy_from_slice(&(273u16 + 41).to_le_bytes()); // 41 °C
        b[3] = 100; // reserva
        b[5] = 3; // 3% usado
        b[112..120].copy_from_slice(&150u64.to_le_bytes()); // ciclos
        b[128..136].copy_from_slice(&2_400u64.to_le_bytes()); // horas
        b[144..152].copy_from_slice(&12u64.to_le_bytes()); // desligamentos inseguros
        b
    }

    #[test]
    fn log_nvme_valido() {
        let m = parse_nvme_health(&nvme_log()).unwrap();
        assert_eq!(m.temperature_c, Some(41));
        assert_eq!(m.power_cycles, Some(150));
        assert_eq!(m.power_on_hours, Some(2400));
        assert_eq!(m.unsafe_shutdowns, Some(12));
        assert_eq!(m.media_errors, Some(0), "no NVMe o campo existe no log: 0 é um valor real");
        assert_eq!(m.percentage_used, Some(3));
        assert_eq!(m.available_spare, Some(100));
        assert_eq!(m.critical_warning, Some(0));
        assert_eq!(m.reallocated_sectors, None, "conceito ATA, ausente no NVMe");
    }

    #[test]
    fn log_nvme_incompleto_ou_com_valores_enormes() {
        assert_eq!(parse_nvme_health(&nvme_log()[..511]), None);
        assert_eq!(parse_nvme_health(&[]), None);
        let mut b = nvme_log();
        b[136] = 1; // horas acima de 2^64
        b[1] = 0;
        b[2] = 0; // temperatura 0 K = não informada
        let m = parse_nvme_health(&b).unwrap();
        assert_eq!(m.power_on_hours, None);
        assert_eq!(m.temperature_c, None);
    }

    #[test]
    fn consulta_e_extracao_do_log_nvme() {
        let q = nvme_health_query();
        assert_eq!(q.len(), NVME_QUERY_LEN);
        assert_eq!(u32::from_le_bytes(q[0..4].try_into().unwrap()), 50);
        assert_eq!(u32::from_le_bytes(q[8..12].try_into().unwrap()), 3);
        assert_eq!(u32::from_le_bytes(q[16..20].try_into().unwrap()), 2);
        // Descritor de resposta: Version, Size, depois a estrutura com offset 40 / tamanho 512.
        let mut out = vec![0u8; 8 + 40 + 512];
        out[8 + 16..8 + 20].copy_from_slice(&40u32.to_le_bytes());
        out[8 + 20..8 + 24].copy_from_slice(&512u32.to_le_bytes());
        out[8 + 40] = 0xAB;
        let data = nvme_protocol_data(&out).unwrap();
        assert_eq!(data.len(), 512);
        assert_eq!(data[0], 0xAB);
        assert_eq!(nvme_protocol_data(&out[..100]), None, "resposta truncada");
    }

    #[test]
    fn classificacao_das_falhas() {
        assert_eq!(classify_failure(5), QueryFailure::NeedsAdmin);
        for c in [1, 50, 87, 1117] {
            assert_eq!(classify_failure(c), QueryFailure::Unsupported, "erro {c}");
        }
        assert_eq!(classify_failure(21), QueryFailure::Error); // ERROR_NOT_READY
        assert_eq!(classify_failure(31), QueryFailure::Error);
    }
}
