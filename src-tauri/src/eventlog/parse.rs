//! B6 — funções puras (sem acesso ao sistema): consulta XPath, conversão de datas e limpeza das
//! mensagens (remove o nome do usuário dos caminhos e limita o tamanho).

/// Períodos aceitos (dias). A interface só escolhe entre estes valores.
pub const ALLOWED_DAYS: [u32; 3] = [1, 7, 30];

pub fn days_allowed(days: u32) -> bool {
    ALLOWED_DAYS.contains(&days)
}

/// Consulta XPath do Log de Eventos: Crítico (1) e Erro (2) — e Aviso (3), se pedido — nos últimos `days` dias.
pub fn build_query(days: u32, warnings: bool) -> String {
    let ms = days as u64 * 24 * 60 * 60 * 1000;
    let levels = if warnings { "Level=1 or Level=2 or Level=3" } else { "Level=1 or Level=2" };
    format!("*[System[({levels}) and TimeCreated[timediff(@SystemTime) <= {ms}]]]")
}

const FILETIME_UNIX_EPOCH_MS: u64 = 11_644_473_600_000;

/// FILETIME (100 ns desde 1601) → milissegundos desde 1970. `None` para valores antes de 1970 ou zero.
pub fn filetime_to_unix_ms(ft: u64) -> Option<u64> {
    (ft / 10_000).checked_sub(FILETIME_UNIX_EPOCH_MS).filter(|&ms| ms > 0)
}

/// Pastas de perfil que não identificam uma pessoa.
const GENERIC_PROFILES: [&str; 5] = ["public", "default", "default user", "all users", "defaultuser0"];

/// Troca o nome do usuário em caminhos `...\Users\<nome>\...` por `<usuário>`.
pub fn redact_user_paths(text: &str) -> String {
    let lower = text.to_ascii_lowercase();
    let mut out = String::with_capacity(text.len());
    let mut pos = 0;
    while let Some(found) = lower[pos..].find("\\users\\") {
        let name_start = pos + found + "\\users\\".len();
        out.push_str(&text[pos..name_start]);
        let rest = &text[name_start..];
        let name_len = rest.find(|c: char| matches!(c, '\\' | '/' | '"' | '\'' | '<' | '>' | '|' | '\r' | '\n' | '\t')).unwrap_or(rest.len());
        let name = &rest[..name_len];
        if name.is_empty() || GENERIC_PROFILES.contains(&name.to_lowercase().as_str()) {
            out.push_str(name);
        } else {
            out.push_str("<usuário>");
        }
        pos = name_start + name_len;
    }
    out.push_str(&text[pos..]);
    out
}

/// Mensagem pronta para exibir: sem nome de usuário, espaços normalizados, no máximo `max` caracteres.
pub fn clean_message(raw: &str, max: usize) -> Option<String> {
    let redacted = redact_user_paths(raw);
    let t: String = redacted.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.is_empty() {
        return None;
    }
    if t.chars().count() <= max {
        return Some(t);
    }
    let cut: String = t.chars().take(max).collect();
    Some(format!("{}…", cut.trim_end()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn periodos_aceitos() {
        assert!(days_allowed(1) && days_allowed(7) && days_allowed(30));
        assert!(!days_allowed(0) && !days_allowed(365) && !days_allowed(u32::MAX));
    }

    #[test]
    fn consulta_xpath() {
        assert_eq!(build_query(1, false), "*[System[(Level=1 or Level=2) and TimeCreated[timediff(@SystemTime) <= 86400000]]]");
        assert!(build_query(7, true).contains("Level=3"));
        assert!(build_query(7, true).contains("604800000"));
        assert!(!build_query(7, false).contains("Level=3"));
    }

    #[test]
    fn datas() {
        // 2026-10-23 00:00:00 UTC = 1792713600000 ms.
        let ft = (1_792_713_600_000u64 + FILETIME_UNIX_EPOCH_MS) * 10_000;
        assert_eq!(filetime_to_unix_ms(ft), Some(1_792_713_600_000));
        assert_eq!(filetime_to_unix_ms(0), None);
        assert_eq!(filetime_to_unix_ms(10_000), None, "antes de 1970");
    }

    #[test]
    fn usuario_e_removido_dos_caminhos() {
        assert_eq!(redact_user_paths(r"Falha em C:\Users\joao.silva\AppData\Local\app.exe"), r"Falha em C:\Users\<usuário>\AppData\Local\app.exe");
        assert_eq!(redact_user_paths(r"c:\USERS\Maria\Desktop e D:\users\Pedro"), r"c:\USERS\<usuário>\Desktop e D:\users\<usuário>");
        assert_eq!(redact_user_paths(r"C:\Users\Public\x C:\Users\Default\y"), r"C:\Users\Public\x C:\Users\Default\y");
        assert_eq!(redact_user_paths("sem caminho"), "sem caminho");
        assert_eq!(redact_user_paths(r#"Arquivo "C:\Users\Ana Lima\a.txt""#), r#"Arquivo "C:\Users\<usuário>\a.txt""#);
        assert_eq!(redact_user_paths(r"C:\Users\"), r"C:\Users\");
        assert!(!redact_user_paths(r"\\?\C:\Users\carlos\x").contains("carlos"));
    }

    #[test]
    fn mensagem_limpa_e_limitada() {
        assert_eq!(clean_message("  linha 1\r\n\r\n  linha 2  ", 100).as_deref(), Some("linha 1 linha 2"));
        assert_eq!(clean_message("   \r\n ", 10), None);
        assert_eq!(clean_message("abcdefghij", 4).as_deref(), Some("abcd…"));
        assert_eq!(clean_message(r"C:\Users\joao\x", 50).as_deref(), Some(r"C:\Users\<usuário>\x"));
    }
}
