//! B1 — salvar o resumo do diagnóstico em um arquivo .txt.
//!
//! O texto é montado pela interface; aqui ele só é gravado no local que o TÉCNICO escolhe no
//! diálogo "Salvar como" do Windows. Só aceita arquivos .txt, com tamanho limitado, e pergunta
//! antes de substituir um arquivo existente.

/// Limite do texto do relatório (o diagnóstico real tem poucos KB).
const MAX_REPORT_BYTES: usize = 256 * 1024;

/// Nome sugerido seguro: só letras, números, `.`, `_`, `-`, sempre terminando em `.txt`.
pub(crate) fn suggested_file_name(name: &str) -> String {
    let stem: String = name
        .trim()
        .trim_end_matches(".txt")
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') { c } else { '_' })
        .take(80)
        .collect();
    let stem = stem.trim_matches('.');
    format!("{}.txt", if stem.is_empty() { "Diagnostico" } else { stem })
}

fn has_txt_extension(path: &str) -> bool {
    path.to_lowercase().ends_with(".txt")
}

/// Abre "Salvar como" e grava o relatório. `Ok(None)` = cancelado; `Ok(Some(caminho))` = salvo.
#[tauri::command]
pub async fn save_text_report(window: tauri::WebviewWindow, content: String, suggested_name: String) -> Result<Option<String>, String> {
    if content.trim().is_empty() {
        return Err("O relatório está vazio.".into());
    }
    if content.len() > MAX_REPORT_BYTES {
        return Err("O relatório é grande demais para ser salvo.".into());
    }
    #[cfg(windows)]
    let owner = window.hwnd().ok().map(|h| h.0 as isize);
    #[cfg(not(windows))]
    let owner = {
        let _ = &window;
        None
    };
    let name = suggested_file_name(&suggested_name);
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = pick_save_path(owner, &name)? else { return Ok(None) };
        if !has_txt_extension(&path) {
            return Err("Só é possível salvar o relatório como arquivo .txt.".to_string());
        }
        // UTF-8 com BOM: o Bloco de Notas mostra os acentos corretamente.
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice(content.replace("\r\n", "\n").replace('\n', "\r\n").as_bytes());
        std::fs::write(&path, bytes).map_err(|e| format!("Não foi possível salvar o arquivo: {e}"))?;
        Ok(Some(path))
    })
    .await
    .map_err(|e| format!("Falha ao salvar o relatório: {e}"))?
}

#[cfg(windows)]
fn pick_save_path(owner: Option<isize>, file_name: &str) -> Result<Option<String>, String> {
    use super::win::{from_wide, wide};
    use windows_sys::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows_sys::Win32::UI::Controls::Dialogs::{
        CommDlgExtendedError, GetSaveFileNameW, OFN_DONTADDTORECENT, OFN_EXPLORER, OFN_HIDEREADONLY, OFN_NOCHANGEDIR, OFN_OVERWRITEPROMPT,
        OFN_PATHMUSTEXIST, OPENFILENAMEW,
    };

    let filter: Vec<u16> = "Arquivo de texto (*.txt)\0*.txt\0\0".encode_utf16().collect();
    let title = wide("Salvar resumo do diagnóstico");
    let ext = wide("txt");
    let mut file_buf = vec![0u16; 32_768];
    for (i, c) in file_name.encode_utf16().take(file_buf.len() - 1).enumerate() {
        file_buf[i] = c;
    }

    let mut ofn: OPENFILENAMEW = unsafe { std::mem::zeroed() };
    ofn.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
    ofn.hwndOwner = owner.unwrap_or(0) as _;
    ofn.lpstrFilter = filter.as_ptr();
    ofn.nFilterIndex = 1;
    ofn.lpstrFile = file_buf.as_mut_ptr();
    ofn.nMaxFile = file_buf.len() as u32;
    ofn.lpstrTitle = title.as_ptr();
    ofn.lpstrDefExt = ext.as_ptr();
    ofn.Flags = OFN_EXPLORER | OFN_PATHMUSTEXIST | OFN_OVERWRITEPROMPT | OFN_NOCHANGEDIR | OFN_HIDEREADONLY | OFN_DONTADDTORECENT;

    // O diálogo moderno do Windows requer COM em modo STA nesta thread.
    let com = unsafe { CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as _) };
    let ok = unsafe { GetSaveFileNameW(&mut ofn) };
    if com >= 0 {
        unsafe { CoUninitialize() };
    }
    if ok == 0 {
        let code = unsafe { CommDlgExtendedError() };
        return if code == 0 { Ok(None) } else { Err(format!("Falha no diálogo de salvar (código {code}).")) };
    }
    Ok(Some(from_wide(&file_buf)))
}

#[cfg(not(windows))]
fn pick_save_path(_owner: Option<isize>, _file_name: &str) -> Result<Option<String>, String> {
    Err("Disponível apenas no Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nome_sugerido_e_sempre_seguro() {
        assert_eq!(suggested_file_name("Diagnostico_PC-1_2026-10-22"), "Diagnostico_PC-1_2026-10-22.txt");
        let traversal = suggested_file_name("..\\..\\Windows\\x");
        assert_eq!(traversal, "_.._Windows_x.txt");
        assert!(!traversal.contains(['\\', '/', ':']));
        assert_eq!(suggested_file_name("   "), "Diagnostico.txt");
        assert_eq!(suggested_file_name("a b/c.txt"), "a_b_c.txt");
    }

    #[test]
    fn so_aceita_txt() {
        assert!(has_txt_extension(r"E:\Relatorios\pc.TXT"));
        assert!(!has_txt_extension(r"C:\Windows\System32\x.exe"));
    }
}
