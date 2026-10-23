//! B3 — funções puras (sem acesso ao sistema): classificação das entradas de "Programas e
//! Recursos" e normalização de campos.

/// Valores lidos de uma subchave de Uninstall (já como texto/número, sem acesso ao registro).
#[derive(Debug, Clone, Default)]
pub struct RawEntry {
    pub name: String,
    pub version: Option<String>,
    pub publisher: Option<String>,
    /// "AAAAMMDD" (ou número), como gravado pelo instalador.
    pub install_date: Option<String>,
    pub size_kb: Option<u32>,
    pub system_component: bool,
    /// Tem `ParentKeyName`: é uma atualização/patch de outro programa.
    pub has_parent: bool,
    pub release_type: Option<String>,
}

/// "app" = programa instalado; "update" = atualização/patch; "system" = componente do sistema
/// (marcado como SystemComponent, ocultado pelo Windows em "Programas e Recursos").
pub fn classify(e: &RawEntry) -> &'static str {
    if e.system_component {
        return "system";
    }
    let release = e.release_type.as_deref().unwrap_or("").to_lowercase();
    let is_update_release = ["update", "hotfix", "security update", "service pack"].iter().any(|r| release == *r);
    if e.has_parent || is_update_release || is_kb_name(&e.name) {
        return "update";
    }
    "app"
}

/// "KB5034123" ou "Update for ... (KB5034123)".
fn is_kb_name(name: &str) -> bool {
    let n = name.trim();
    let starts_kb = n.len() > 3 && n[..2].eq_ignore_ascii_case("kb") && n[2..].chars().take_while(|c| c.is_ascii_digit()).count() >= 6;
    starts_kb || (n.ends_with(')') && n.contains("(KB") && n.to_lowercase().contains("update"))
}

/// "20250314" → "2025-03-14". Datas impossíveis viram `None` (nunca são inventadas).
pub fn normalize_date(raw: &str) -> Option<String> {
    let t = raw.trim();
    if t.len() != 8 || !t.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let (y, m, d): (u32, u32, u32) = (t[0..4].parse().ok()?, t[4..6].parse().ok()?, t[6..8].parse().ok()?);
    let days = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 => 29,
        2 => 28,
        _ => return None,
    };
    ((1990..=2100).contains(&y) && (1..=days).contains(&d)).then(|| format!("{y:04}-{m:02}-{d:02}"))
}

/// Remove espaços/controles repetidos e limita o tamanho. Vazio vira `None`.
pub fn clean(s: &str, max: usize) -> Option<String> {
    let t: String = s.chars().filter(|c| !c.is_control()).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ");
    (!t.is_empty()).then(|| t.chars().take(max).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(name: &str) -> RawEntry {
        RawEntry { name: name.into(), ..Default::default() }
    }

    #[test]
    fn programa_comum_e_app() {
        assert_eq!(classify(&entry("7-Zip 24.08 (x64)")), "app");
    }

    #[test]
    fn componente_de_sistema() {
        let e = RawEntry { system_component: true, ..entry("Microsoft Visual C++ Runtime") };
        assert_eq!(classify(&e), "system");
    }

    #[test]
    fn atualizacoes_sao_reconhecidas() {
        assert_eq!(classify(&RawEntry { has_parent: true, ..entry("Update for X") }), "update");
        assert_eq!(classify(&RawEntry { release_type: Some("Security Update".into()), ..entry("Y") }), "update");
        assert_eq!(classify(&entry("KB5034123")), "update");
        assert_eq!(classify(&entry("Update for Microsoft Office (KB5002345)")), "update");
        assert_eq!(classify(&entry("KBase Notes")), "app", "nome que só começa com 'KB' não é atualização");
    }

    #[test]
    fn datas() {
        assert_eq!(normalize_date("20250314").as_deref(), Some("2025-03-14"));
        assert_eq!(normalize_date("20240229").as_deref(), Some("2024-02-29"));
        assert_eq!(normalize_date("20230229"), None);
        assert_eq!(normalize_date("20251301"), None);
        assert_eq!(normalize_date("2025-03-14"), None);
        assert_eq!(normalize_date(""), None);
    }

    #[test]
    fn limpeza_de_texto() {
        assert_eq!(clean("  Google   Chrome\u{0}\n", 50).as_deref(), Some("Google Chrome"));
        assert_eq!(clean("   ", 10), None);
        assert_eq!(clean("abcdefghij", 4).as_deref(), Some("abcd"));
    }
}
