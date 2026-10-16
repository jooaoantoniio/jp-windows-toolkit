//! Identificação da unidade onde o Windows está instalado (somente leitura).
//!
//! Usa `GetSystemWindowsDirectoryW`, que devolve a pasta do Windows compartilhada
//! pelo sistema (ex.: `D:\Windows`). Não usa `%SystemDrive%`, que pode ser
//! alterada pelo processo pai. Não exige administrador e não altera nada.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemDriveInfo {
    /// Letra da unidade no formato "X:".
    pub drive: String,
    /// Pasta do Windows, ex.: "D:\\Windows".
    pub windows_dir: String,
}

/// Extrai a unidade ("X:") de um caminho absoluto do Windows.
/// Retorna `None` para caminhos de rede, relativos ou em formato inesperado.
pub fn drive_from_windows_dir(path: &str) -> Option<String> {
    let p = path.strip_prefix(r"\\?\").unwrap_or(path);
    let b = p.as_bytes();
    let has_drive = b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':';
    let rooted = b.len() == 2 || matches!(b.get(2), Some(b'\\') | Some(b'/'));
    if has_drive && rooted {
        Some(format!("{}:", (b[0] as char).to_ascii_uppercase()))
    } else {
        None
    }
}

#[cfg(windows)]
fn system_windows_dir() -> Result<String, String> {
    use windows_sys::Win32::System::SystemInformation::GetSystemWindowsDirectoryW;

    let mut buf = vec![0u16; 260];
    for _ in 0..2 {
        // SAFETY: o ponteiro e o tamanho correspondem ao buffer alocado acima.
        let len = unsafe { GetSystemWindowsDirectoryW(buf.as_mut_ptr(), buf.len() as u32) } as usize;
        if len == 0 {
            return Err("O Windows não informou a pasta do sistema.".into());
        }
        if len < buf.len() {
            return Ok(String::from_utf16_lossy(&buf[..len]));
        }
        // Buffer pequeno: `len` é o tamanho necessário (com o terminador).
        buf.resize(len, 0);
    }
    Err("Caminho da pasta do sistema excede o tamanho esperado.".into())
}

#[cfg(not(windows))]
fn system_windows_dir() -> Result<String, String> {
    Err("Disponível apenas no Windows.".into())
}

/// Lê a pasta do Windows e extrai a unidade. Erros voltam como texto para a interface.
pub fn read_system_drive() -> Result<SystemDriveInfo, String> {
    let windows_dir = system_windows_dir()?;
    let drive = drive_from_windows_dir(&windows_dir)
        .ok_or_else(|| format!("Formato inesperado para a pasta do Windows: {windows_dir}"))?;
    Ok(SystemDriveInfo { drive, windows_dir })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extrai_unidade_c() {
        assert_eq!(drive_from_windows_dir(r"C:\Windows").as_deref(), Some("C:"));
    }

    #[test]
    fn extrai_unidade_d_e_normaliza_minuscula() {
        assert_eq!(drive_from_windows_dir(r"d:\Windows").as_deref(), Some("D:"));
    }

    #[test]
    fn aceita_prefixo_de_caminho_longo() {
        assert_eq!(drive_from_windows_dir(r"\\?\E:\Windows").as_deref(), Some("E:"));
    }

    #[test]
    fn aceita_raiz_sem_barra() {
        assert_eq!(drive_from_windows_dir("F:").as_deref(), Some("F:"));
    }

    #[test]
    fn recusa_caminho_de_rede() {
        assert_eq!(drive_from_windows_dir(r"\\servidor\Windows"), None);
    }

    #[test]
    fn recusa_caminho_relativo_a_unidade() {
        assert_eq!(drive_from_windows_dir("C:Windows"), None);
    }

    #[test]
    fn recusa_vazio_e_lixo() {
        assert_eq!(drive_from_windows_dir(""), None);
        assert_eq!(drive_from_windows_dir("Windows"), None);
        assert_eq!(drive_from_windows_dir("1:\\Windows"), None);
    }

    #[cfg(windows)]
    #[test]
    fn leitura_real_retorna_unidade_valida() {
        let info = read_system_drive().expect("deveria ler a pasta do Windows");
        assert_eq!(info.drive.len(), 2);
        assert!(info.windows_dir.to_uppercase().starts_with(&info.drive));
    }
}
