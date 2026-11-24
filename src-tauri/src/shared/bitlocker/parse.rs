//! C2 — funções puras (sem acesso ao sistema): codificação do script, interpretação da saída (JSON) e
//! tradução dos códigos do BitLocker.

use serde_json::Value;

/// Base64 (alfabeto padrão, com preenchimento) para `powershell -EncodedCommand`.
pub fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

/// Texto → UTF-16 little-endian → Base64 (formato do `-EncodedCommand`).
pub fn encode_command(script: &str) -> String {
    base64(&script.encode_utf16().flat_map(|u| u.to_le_bytes()).collect::<Vec<u8>>())
}

/// `ProtectionStatus` do Windows: 0 desativada, 1 ativada, outro = desconhecido.
pub fn protection(code: Option<i64>) -> &'static str {
    match code {
        Some(1) => "on",
        Some(0) => "off",
        _ => "unknown",
    }
}

/// `ConversionStatus` do Windows.
pub fn conversion(code: Option<i64>) -> &'static str {
    match code {
        Some(0) => "decrypted",
        Some(1) => "encrypted",
        Some(2) => "encrypting",
        Some(3) => "decrypting",
        Some(4) => "encrypting-paused",
        Some(5) => "decrypting-paused",
        _ => "unknown",
    }
}

/// `EncryptionMethod` do Windows → nome do algoritmo. `None` = sem criptografia ou desconhecido.
pub fn method(code: Option<i64>) -> Option<&'static str> {
    match code? {
        1 => Some("AES-128 com difusor"),
        2 => Some("AES-256 com difusor"),
        3 => Some("AES-128"),
        4 => Some("AES-256"),
        5 => Some("Criptografia de hardware"),
        6 => Some("XTS-AES-128"),
        7 => Some("XTS-AES-256"),
        _ => None,
    }
}

/// `KeyProtectorType` do Windows → tipo (NUNCA o valor do protetor).
pub fn protector(code: i64) -> &'static str {
    match code {
        1 => "tpm",
        2 => "external-key",
        3 => "recovery-password",
        4 => "tpm-pin",
        5 => "tpm-key",
        6 => "tpm-pin-key",
        7 => "public-key",
        8 => "password",
        9 => "tpm-certificate",
        10 => "cng",
        _ => "unknown",
    }
}

/// Uma unidade lida da saída do PowerShell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawVolume {
    pub drive: String,
    pub protection: &'static str,
    pub conversion: &'static str,
    pub percent: Option<u8>,
    pub method: Option<&'static str>,
    /// "unlocked" | "locked"
    pub lock: Option<&'static str>,
    pub protectors: Vec<&'static str>,
}

fn int(v: &Value) -> Option<i64> {
    v.as_i64().or_else(|| v.as_f64().map(|f| f as i64))
}

/// `C:` a partir de "C:" ou "C". Qualquer outra coisa (inclusive sem letra) → `None`.
pub fn drive_letter(raw: &str) -> Option<String> {
    let t = raw.trim().trim_end_matches('\\');
    let mut chars = t.chars();
    let letter = chars.next()?;
    let rest: String = chars.collect();
    (letter.is_ascii_alphabetic() && (rest.is_empty() || rest == ":")).then(|| format!("{}:", letter.to_ascii_uppercase()))
}

/// Interpreta a saída JSON do script. Retorna (unidades, quantas falharam individualmente).
/// Aceita lista ou objeto único. Itens sem letra de unidade válida são ignorados.
pub fn parse_output(json: &str) -> Result<(Vec<RawVolume>, u32), String> {
    let text = json.trim().trim_start_matches('\u{feff}');
    if text.is_empty() {
        return Ok((vec![], 0));
    }
    let value: Value = serde_json::from_str(text).map_err(|e| format!("Resposta do Windows em formato inesperado ({e})."))?;
    let items: Vec<&Value> = match &value {
        Value::Array(a) => a.iter().collect(),
        Value::Object(_) => vec![&value],
        Value::Null => vec![],
        _ => return Err("Resposta do Windows em formato inesperado.".into()),
    };
    let (mut out, mut failed) = (Vec::new(), 0u32);
    for it in items {
        let Some(drive) = it.get("drive").and_then(Value::as_str).and_then(drive_letter) else { continue };
        if it.get("failed").and_then(Value::as_bool) == Some(true) {
            failed += 1;
            continue;
        }
        let get = |k: &str| it.get(k).and_then(int);
        let protectors = match it.get("protectors") {
            Some(Value::Array(a)) => a.iter().filter_map(int).map(protector).collect(),
            Some(v) => int(v).map(protector).into_iter().collect(),
            None => vec![],
        };
        out.push(RawVolume {
            drive,
            protection: protection(get("protection")),
            conversion: conversion(get("conversion")),
            percent: get("percent").filter(|p| (0..=100).contains(p)).map(|p| p as u8),
            method: method(get("method")),
            lock: match get("lock") {
                Some(0) => Some("unlocked"),
                Some(1) => Some("locked"),
                _ => None,
            },
            protectors,
        });
    }
    out.sort_by(|a, b| a.drive.cmp(&b.drive));
    out.dedup_by(|a, b| a.drive == b.drive);
    Ok((out, failed))
}

/// O PowerShell mistura o texto do erro com blocos XML (CLIXML) de progresso quando usa -EncodedCommand.
/// Mantém só o texto legível.
pub fn clean_stderr(raw: &str) -> String {
    let before_xml = raw.split("<Objs").next().unwrap_or("");
    before_xml.lines().filter(|l| !l.trim_start().starts_with("#< CLIXML")).collect::<Vec<_>>().join(" ").split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Traduz a mensagem de erro do PowerShell/WMI em um código estável.
pub fn classify_error(stderr: &str) -> &'static str {
    let s = stderr.to_lowercase();
    if s.contains("0x80041003") || s.contains("acesso negado") || s.contains("access denied") || s.contains("access is denied") {
        "ELEVATION_REQUIRED"
    } else if s.contains("0x8004100e") || s.contains("namespace") || s.contains("espaço de nomes") || s.contains("0x80041010") || s.contains("classe inválida") || s.contains("invalid class") {
        "NOT_SUPPORTED"
    } else {
        "READ_FAILED"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_confere_com_valores_conhecidos() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn comando_codificado_em_utf16le() {
        // "A" em UTF-16LE = 41 00 → "QQA=".
        assert_eq!(encode_command("A"), "QQA=");
        assert_eq!(encode_command("é"), base64(&[0xE9, 0x00]));
    }

    #[test]
    fn codigos_do_bitlocker() {
        assert_eq!((protection(Some(1)), protection(Some(0)), protection(Some(2)), protection(None)), ("on", "off", "unknown", "unknown"));
        assert_eq!(conversion(Some(0)), "decrypted");
        assert_eq!(conversion(Some(1)), "encrypted");
        assert_eq!(conversion(Some(2)), "encrypting");
        assert_eq!(conversion(Some(5)), "decrypting-paused");
        assert_eq!(conversion(Some(9)), "unknown");
        assert_eq!(method(Some(7)), Some("XTS-AES-256"));
        assert_eq!(method(Some(0)), None);
        assert_eq!(protector(1), "tpm");
        assert_eq!(protector(3), "recovery-password");
        assert_eq!(protector(99), "unknown");
    }

    #[test]
    fn letra_da_unidade() {
        assert_eq!(drive_letter("c:").as_deref(), Some("C:"));
        assert_eq!(drive_letter("D").as_deref(), Some("D:"));
        assert_eq!(drive_letter("E:\\").as_deref(), Some("E:"));
        assert_eq!(drive_letter(""), None);
        assert_eq!(drive_letter("\\\\?\\Volume{abc}"), None);
        assert_eq!(drive_letter("1:"), None);
    }

    #[test]
    fn saida_com_duas_unidades() {
        let json = r#"[
          {"drive":"C:","protection":1,"conversion":1,"percent":100,"method":7,"lock":0,"protectors":[1,3]},
          {"drive":"D:","protection":0,"conversion":0,"percent":0,"method":0,"lock":0,"protectors":[]}
        ]"#;
        let (v, failed) = parse_output(json).unwrap();
        assert_eq!(failed, 0);
        assert_eq!(v.len(), 2);
        assert_eq!((v[0].protection, v[0].conversion, v[0].method, v[0].lock), ("on", "encrypted", Some("XTS-AES-256"), Some("unlocked")));
        assert_eq!(v[0].protectors, vec!["tpm", "recovery-password"]);
        assert_eq!((v[1].protection, v[1].conversion, v[1].method), ("off", "decrypted", None));
    }

    #[test]
    fn objeto_unico_lista_vazia_e_lixo() {
        assert_eq!(parse_output(r#"{"drive":"C:","protection":1,"conversion":2,"percent":37,"protectors":3}"#).unwrap().0[0].percent, Some(37));
        assert_eq!(parse_output("[]").unwrap().0.len(), 0);
        assert_eq!(parse_output("  \n").unwrap().0.len(), 0);
        assert_eq!(parse_output("null").unwrap().0.len(), 0);
        assert!(parse_output("isto não é json").is_err());
        assert!(parse_output("42").is_err());
    }

    #[test]
    fn itens_invalidos_e_falhas() {
        let json = r#"[{"drive":"C:","failed":true},{"drive":"???","protection":1},{"drive":"E:","protection":7,"percent":250,"lock":1}]"#;
        let (v, failed) = parse_output(json).unwrap();
        assert_eq!(failed, 1);
        assert_eq!(v.len(), 1);
        assert_eq!((v[0].drive.as_str(), v[0].protection, v[0].percent, v[0].lock), ("E:", "unknown", None, Some("locked")));
    }

    #[test]
    fn erro_sem_o_xml_do_powershell() {
        let raw = "#< CLIXML
Acesso negado 
<Objs Version=\"1.1.0.1\"><Obj S=\"progress\">Preparando módulos</Obj></Objs>";
        assert_eq!(clean_stderr(raw), "Acesso negado");
        assert_eq!(clean_stderr("#< CLIXML
<Objs></Objs>"), "");
        assert_eq!(clean_stderr("erro simples"), "erro simples");
    }

    #[test]
    fn erros_conhecidos() {
        assert_eq!(classify_error("Get-CimInstance : Acesso negado"), "ELEVATION_REQUIRED");
        assert_eq!(classify_error("HRESULT 0x80041003"), "ELEVATION_REQUIRED");
        assert_eq!(classify_error("Access is denied."), "ELEVATION_REQUIRED");
        assert_eq!(classify_error("HRESULT 0x8004100E, Invalid namespace"), "NOT_SUPPORTED");
        assert_eq!(classify_error("algo inesperado"), "READ_FAILED");
    }
}
