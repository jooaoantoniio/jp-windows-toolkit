//! A5 — funções puras (sem acesso ao sistema): lista fixa de pastas, nome da pasta do backup,
//! relação entre caminhos e espaço necessário.

/// Pastas do usuário que podem ser copiadas: (id usado pela interface, nome exibido, nome da subpasta).
/// A interface só envia os ids; os caminhos reais vêm do Windows (pastas conhecidas).
pub const USER_FOLDERS: [(&str, &str, &str); 5] = [
    ("desktop", "Área de Trabalho", "Desktop"),
    ("documents", "Documentos", "Documents"),
    ("downloads", "Downloads", "Downloads"),
    ("pictures", "Imagens", "Pictures"),
    ("videos", "Vídeos", "Videos"),
];

/// (nome exibido, nome da subpasta) de um id conhecido.
pub fn folder_def(id: &str) -> Option<(&'static str, &'static str)> {
    USER_FOLDERS.iter().find(|f| f.0 == id).map(|f| (f.1, f.2))
}

/// Remove repetições e ids desconhecidos; `Err` com o primeiro id inválido.
pub fn normalize_ids(ids: &[String]) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = Vec::new();
    for id in ids {
        if folder_def(id).is_none() {
            return Err(format!("Pasta desconhecida: \"{id}\"."));
        }
        if !out.contains(id) {
            out.push(id.clone());
        }
    }
    Ok(out)
}

/// Nome da subpasta criada para o backup: "Usuario_<PC>_<AAAA-MM-DD_HHMM>".
pub fn backup_folder_name(computer: Option<&str>, (y, mo, d, h, mi): (u16, u16, u16, u16, u16)) -> String {
    let pc: String = computer
        .unwrap_or("")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(32)
        .collect();
    let pc = if pc.is_empty() { "PC".to_string() } else { pc };
    format!("Usuario_{pc}_{y:04}-{mo:02}-{d:02}_{h:02}{mi:02}")
}

fn normalize(p: &str) -> String {
    p.trim().replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

/// `path` é a própria `base` ou está dentro dela? (sem diferenciar maiúsculas, como no Windows)
pub fn is_inside(path: &str, base: &str) -> bool {
    let (p, b) = (normalize(path), normalize(base));
    !b.is_empty() && (p == b || p.starts_with(&format!("{b}\\")))
}

/// Espaço exigido no destino para iniciar: total + 5% + 64 MiB de folga.
pub fn required_bytes(total: u64) -> u64 {
    total.saturating_add(total / 20).saturating_add(64 << 20)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_conhecidos_e_sem_repeticao() {
        let ids = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(normalize_ids(&ids(&["documents", "desktop", "documents"])).unwrap(), ids(&["documents", "desktop"]));
        assert!(normalize_ids(&ids(&["documents", "..\\Windows"])).is_err());
        assert!(normalize_ids(&[]).unwrap().is_empty());
    }

    #[test]
    fn nome_da_pasta_do_backup() {
        assert_eq!(backup_folder_name(Some("PC-JOAO"), (2026, 10, 22, 9, 5)), "Usuario_PC-JOAO_2026-10-22_0905");
        assert_eq!(backup_folder_name(Some("a b/c"), (2026, 1, 2, 3, 4)), "Usuario_abc_2026-01-02_0304");
        assert_eq!(backup_folder_name(None, (2026, 1, 2, 3, 4)), "Usuario_PC_2026-01-02_0304");
    }

    #[test]
    fn destino_dentro_da_origem() {
        assert!(is_inside(r"C:\Users\A\Documents\bkp", r"C:\Users\A\Documents"));
        assert!(is_inside(r"c:\users\a\DOCUMENTS", r"C:\Users\A\Documents\"));
        assert!(!is_inside(r"C:\Users\A\Documents2", r"C:\Users\A\Documents"));
        assert!(!is_inside(r"E:\Backup", r"C:\Users\A\Documents"));
        assert!(!is_inside(r"E:\Backup", ""));
    }

    #[test]
    fn espaco_necessario_tem_folga() {
        assert_eq!(required_bytes(0), 64 << 20);
        assert_eq!(required_bytes(1000 << 20), (1000 << 20) + (50 << 20) + (64 << 20));
    }
}
