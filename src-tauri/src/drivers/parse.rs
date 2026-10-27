//! A4 — funções puras (sem acesso ao sistema): leitura da saída do DISM, validação do texto do
//! destino, nome da pasta do backup e interpretação do código de saída.

/// Uma linha de progresso do DISM: "Exporting 3 of 19 - oem2.inf: The driver package successfully exported."
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Progress {
    pub current: u32,
    pub total: u32,
    pub inf: Option<String>,
}

/// Reconhece "<palavra> N <palavra> M - nome.inf..." sem depender do idioma da mensagem.
pub fn parse_progress(line: &str) -> Option<Progress> {
    let t: Vec<&str> = line.split_whitespace().collect();
    for i in 0..t.len().saturating_sub(3) {
        let (Ok(current), Ok(total)) = (t[i].parse::<u32>(), t[i + 2].parse::<u32>()) else { continue };
        if t[i + 3] != "-" || total == 0 || current == 0 || current > total {
            continue;
        }
        let inf = t
            .get(i + 4)
            .map(|s| s.trim_end_matches(':'))
            .filter(|s| s.to_ascii_lowercase().ends_with(".inf"))
            .map(str::to_string);
        return Some(Progress { current, total, inf });
    }
    None
}

/// Pastas onde um backup nunca deve ser gravado (primeiro nível de qualquer unidade).
const PROTECTED_FOLDERS: [&str; 4] = ["windows", "program files", "program files (x86)", "programdata"];
/// Limite menor que MAX_PATH: o DISM cria subpastas e arquivos dentro do destino.
pub const MAX_DESTINATION_LEN: usize = 200;

/// Valida o TEXTO do destino (o backend nunca confia só na validação da interface).
/// `windows_dir` é a pasta real do Windows (ex.: "D:\\Windows"), quando conhecida.
pub fn check_destination_text(path: &str, windows_dir: Option<&str>) -> Result<(), String> {
    let p = path.trim();
    if p.is_empty() {
        return Err("Informe uma pasta de destino.".into());
    }
    if p.starts_with(r"\\?\") || p.starts_with(r"\\.\") {
        return Err("Caminhos de dispositivo (\\\\?\\ ou \\\\.\\) não são aceitos.".into());
    }
    let b = p.as_bytes();
    let drive = b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\';
    let unc = p.starts_with(r"\\") && p[2..].split('\\').filter(|s| !s.is_empty()).count() >= 2;
    if !drive && !unc {
        return Err("Use um caminho absoluto, no formato E:\\Pasta ou \\\\servidor\\compartilhamento.".into());
    }
    if p.chars().count() > MAX_DESTINATION_LEN {
        return Err(format!("Caminho longo demais (máximo de {MAX_DESTINATION_LEN} caracteres)."));
    }
    let rest = if drive { &p[3..] } else { &p[2..] };
    if rest.chars().any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '/') || c.is_control()) {
        return Err("O caminho contém caracteres inválidos.".into());
    }
    let segments: Vec<&str> = rest.split('\\').filter(|s| !s.is_empty()).collect();
    if segments.iter().any(|s| *s == "." || *s == ".." || s.ends_with(' ') || s.ends_with('.')) {
        return Err("O caminho contém um nome de pasta inválido.".into());
    }
    if drive {
        if let Some(first) = segments.first() {
            if PROTECTED_FOLDERS.contains(&first.to_lowercase().as_str()) {
                return Err(format!("Não use \"{first}\" como destino: é uma pasta do sistema."));
            }
        }
    }
    if let Some(win) = windows_dir {
        let (lp, lw) = (p.trim_end_matches('\\').to_lowercase(), win.trim_end_matches('\\').to_lowercase());
        if lp == lw || lp.starts_with(&format!("{lw}\\")) {
            return Err("Não use a pasta do Windows como destino.".into());
        }
    }
    Ok(())
}

/// Nome de subpasta com data: "<Prefixo>_<PC>_<AAAA-MM-DD_HHMM>" (PC só com letras, números, '-' e '_').
pub fn stamped_name(prefix: &str, computer: Option<&str>, (y, mo, d, h, mi): (u16, u16, u16, u16, u16)) -> String {
    let pc: String = computer.unwrap_or("").chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').take(32).collect();
    let pc = if pc.is_empty() { "PC".to_string() } else { pc };
    format!("{prefix}_{pc}_{y:04}-{mo:02}-{d:02}_{h:02}{mi:02}")
}

/// Nome da subpasta criada para o backup: "Drivers_<PC>_<AAAA-MM-DD_HHMM>".
pub fn backup_folder_name(computer: Option<&str>, (y, mo, d, h, mi): (u16, u16, u16, u16, u16)) -> String {
    let pc: String = computer
        .unwrap_or("")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(32)
        .collect();
    let pc = if pc.is_empty() { "PC".to_string() } else { pc };
    format!("Drivers_{pc}_{y:04}-{mo:02}-{d:02}_{h:02}{mi:02}")
}

/// Espaço exigido para iniciar: estimativa + 10% + 64 MiB de folga.
pub fn required_bytes(estimate: u64) -> u64 {
    estimate.saturating_add(estimate / 10).saturating_add(64 << 20)
}

/// Erro do DISM conhecido pelo código de saída.
pub fn dism_exit_message(code: i32) -> (&'static str, String) {
    let shown = if (0..=0xFFFF).contains(&code) { code.to_string() } else { format!("0x{:08X}", code as u32) };
    match code {
        740 => (
            "ELEVATION_REQUIRED",
            "O DISM exige privilégios de administrador (código 740). Feche o app e abra-o com \"Executar como administrador\".".into(),
        ),
        5 => ("ACCESS_DENIED", format!("Acesso negado ao destino ou ao repositório de drivers (código {shown}).")),
        3 | 2 => ("DESTINATION_NOT_FOUND", format!("O DISM não encontrou o caminho de destino (código {shown}).")),
        112 => ("INSUFFICIENT_SPACE", format!("Espaço insuficiente no destino (código {shown}).")),
        _ => ("DISM_FAILED", format!("O DISM terminou com erro (código {shown}).")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progresso_em_ingles_e_portugues() {
        let en = parse_progress("Exporting 3 of 19 - oem2.inf: The driver package successfully exported.").unwrap();
        assert_eq!(en, Progress { current: 3, total: 19, inf: Some("oem2.inf".into()) });
        let pt = parse_progress("Exportando 1 de 19 - oem10.inf: o pacote de driver foi exportado com êxito.").unwrap();
        assert_eq!((pt.current, pt.total, pt.inf.as_deref()), (1, 19, Some("oem10.inf")));
    }

    #[test]
    fn linhas_que_nao_sao_progresso() {
        for l in [
            "",
            "Deployment Image Servicing and Management tool",
            "Version: 10.0.26100.1",
            "The operation completed successfully.",
            "Exporting 0 of 0 - x.inf",
            "Exporting 5 of 3 - oem1.inf",
            "Error: 740",
        ] {
            assert_eq!(parse_progress(l), None, "{l:?}");
        }
        // Sem nome .inf: ainda é progresso, sem o nome.
        assert_eq!(parse_progress("Exporting 2 of 4 - pacote").unwrap().inf, None);
    }

    #[test]
    fn destinos_aceitos() {
        for p in [r"E:\Backup", r"E:\", r"D:\Clientes\Joao Silva\Drivers", r"\\servidor\backup", r"\\nas\share\pasta"] {
            assert_eq!(check_destination_text(p, Some(r"C:\Windows")), Ok(()), "{p}");
        }
    }

    #[test]
    fn destinos_recusados() {
        for p in [
            "",
            "   ",
            r"Backup\Drivers",
            r"E:Backup",
            "E:/Backup",
            r"E:\Back|up",
            "E:\\Bac\"kup",
            r"E:\Backup\..\Windows",
            r"E:\Backup.",
            r"\\?\E:\Backup",
            r"\\.\PhysicalDrive0",
            r"\\servidor",
            r"C:\Windows",
            r"C:\Windows\System32",
            r"c:\windows\",
            r"E:\Program Files\X",
            r"E:\ProgramData",
        ] {
            assert!(check_destination_text(p, Some(r"C:\Windows")).is_err(), "{p}");
        }
        let longo = format!(r"E:\{}", "a".repeat(MAX_DESTINATION_LEN));
        assert!(check_destination_text(&longo, None).is_err());
        // Pasta do Windows em outra unidade também é recusada.
        assert!(check_destination_text(r"D:\Windows\Temp", Some(r"D:\Windows")).is_err());
        assert!(check_destination_text(r"D:\WindowsBackup", Some(r"D:\Windows")).is_ok());
    }

    #[test]
    fn nome_da_pasta() {
        assert_eq!(backup_folder_name(Some("PC-LOJA 01"), (2026, 10, 6, 9, 5)), "Drivers_PC-LOJA01_2026-10-06_0905");
        assert_eq!(backup_folder_name(None, (2026, 1, 2, 23, 59)), "Drivers_PC_2026-01-02_2359");
        assert_eq!(backup_folder_name(Some("Ção"), (2026, 1, 2, 3, 4)), "Drivers_o_2026-01-02_0304");
    }

    #[test]
    fn codigos_de_saida() {
        assert_eq!(dism_exit_message(740).0, "ELEVATION_REQUIRED");
        assert_eq!(dism_exit_message(5).0, "ACCESS_DENIED");
        assert_eq!(dism_exit_message(87).0, "DISM_FAILED");
        assert!(dism_exit_message(0x800F_081Fu32 as i32).1.contains("0x800F081F"));
    }

    #[test]
    fn espaco_exigido_tem_folga() {
        assert_eq!(required_bytes(0), 64 << 20);
        assert_eq!(required_bytes(1_000_000_000), 1_100_000_000 + (64 << 20));
        assert_eq!(required_bytes(u64::MAX), u64::MAX);
    }
}
