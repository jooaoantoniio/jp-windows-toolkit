//! B4 — funções puras (sem acesso ao sistema): estado de licenciamento e canal da licença.

/// Estado do Windows a partir de `SLLICENSINGSTATUS`:
/// 0 sem licença, 1 licenciado, 2/3/4/6 períodos de carência, 5 notificação (não ativado).
pub fn status_kind(code: u32) -> &'static str {
    match code {
        1 => "licensed",
        0 => "unlicensed",
        2 | 3 | 4 | 6 => "grace",
        5 => "notification",
        _ => "unknown",
    }
}

/// Descrição do SKU, ex.: "Windows(R) Operating System, RETAIL channel" → ("RETAIL", "Varejo (Retail)").
/// A chave de produto NUNCA faz parte desta descrição.
pub fn channel_from_description(desc: &str) -> Option<(String, String)> {
    let before = desc.trim().strip_suffix("channel").or_else(|| desc.trim().strip_suffix("Channel"))?.trim_end();
    let raw: String = before
        .rsplit(|c: char| c == ' ' || c == ',')
        .next()?
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .collect();
    if raw.is_empty() {
        return None;
    }
    let up = raw.to_uppercase();
    let friendly = if up == "RETAIL" {
        "Varejo (Retail)".to_string()
    } else if up.starts_with("OEM") {
        "OEM (vem com o computador)".to_string()
    } else if up.contains("KMS") {
        "Volume (KMS)".to_string()
    } else if up.contains("MAK") {
        "Volume (MAK)".to_string()
    } else if up.starts_with("VOLUME") {
        "Volume (corporativo)".to_string()
    } else if up.contains("TIMEBASED") || up.contains("EVAL") {
        "Avaliação (com prazo)".to_string()
    } else {
        raw.clone()
    };
    Some((raw, friendly))
}

/// `HRESULT` como número sem sinal (para exibir em hexadecimal na interface).
pub fn reason_code(hr: i32) -> Option<u32> {
    (hr != 0).then_some(hr as u32)
}

/// Um item de licenciamento: o melhor candidato é o licenciado; senão o que tem carência/aviso; senão o primeiro.
pub fn best_index(statuses: &[u32]) -> Option<usize> {
    statuses
        .iter()
        .position(|&s| s == 1)
        .or_else(|| statuses.iter().position(|&s| matches!(s, 2..=6)))
        .or(if statuses.is_empty() { None } else { Some(0) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn estados() {
        assert_eq!(status_kind(1), "licensed");
        assert_eq!(status_kind(0), "unlicensed");
        for c in [2, 3, 4, 6] {
            assert_eq!(status_kind(c), "grace");
        }
        assert_eq!(status_kind(5), "notification");
        assert_eq!(status_kind(99), "unknown");
    }

    #[test]
    fn canais() {
        let (raw, f) = channel_from_description("Windows(R) Operating System, RETAIL channel").unwrap();
        assert_eq!((raw.as_str(), f.as_str()), ("RETAIL", "Varejo (Retail)"));
        assert_eq!(channel_from_description("Windows(R), OEM_DM channel").unwrap().1, "OEM (vem com o computador)");
        assert_eq!(channel_from_description("Windows(R), OEM_COA_NSLP channel").unwrap().0, "OEM_COA_NSLP");
        assert_eq!(channel_from_description("Windows(R), VOLUME_KMSCLIENT channel").unwrap().1, "Volume (KMS)");
        assert_eq!(channel_from_description("Windows(R), VOLUME_MAK channel").unwrap().1, "Volume (MAK)");
        assert_eq!(channel_from_description("Windows(R), TIMEBASED_EVAL channel").unwrap().1, "Avaliação (com prazo)");
        assert_eq!(channel_from_description("Windows(R), EXOTICO channel").unwrap().1, "EXOTICO");
        assert_eq!(channel_from_description("sem canal"), None);
        assert_eq!(channel_from_description(""), None);
    }

    #[test]
    fn motivo_zero_nao_e_erro() {
        assert_eq!(reason_code(0), None);
        assert_eq!(reason_code(0xC004F050u32 as i32), Some(0xC004F050));
    }

    #[test]
    fn melhor_item() {
        assert_eq!(best_index(&[0, 0, 1, 5]), Some(2));
        assert_eq!(best_index(&[0, 5, 2]), Some(1));
        assert_eq!(best_index(&[0, 0]), Some(0));
        assert_eq!(best_index(&[]), None);
    }
}
