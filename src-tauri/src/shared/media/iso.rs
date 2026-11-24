//! A2 — seleção e inspeção de arquivos ISO (somente leitura).

use super::parse::{has_iso_extension, iso_format, parse_iso_header, HEADER_LEN, HEADER_OFFSET, SECTOR};
use super::IsoInfo;
use std::io::{Read, Seek, SeekFrom};

/// Abre o seletor de arquivos nativo do Windows. `Ok(None)` = cancelado.
/// `owner` é a janela do app (o seletor fica modal sobre ela).
#[cfg(windows)]
pub fn pick_file(owner: Option<isize>) -> Result<Option<String>, String> {
    use crate::system::win::{from_wide, wide};
    use windows_sys::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows_sys::Win32::UI::Controls::Dialogs::{
        CommDlgExtendedError, GetOpenFileNameW, OFN_DONTADDTORECENT, OFN_EXPLORER, OFN_FILEMUSTEXIST, OFN_HIDEREADONLY,
        OFN_NOCHANGEDIR, OFN_PATHMUSTEXIST, OPENFILENAMEW,
    };

    let filter: Vec<u16> = "Imagem ISO (*.iso)\0*.iso\0\0".encode_utf16().collect();
    let title = wide("Selecionar imagem ISO");
    let mut file_buf = vec![0u16; 32_768];

    let mut ofn: OPENFILENAMEW = unsafe { std::mem::zeroed() };
    ofn.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
    ofn.hwndOwner = owner.unwrap_or(0) as _;
    ofn.lpstrFilter = filter.as_ptr();
    ofn.nFilterIndex = 1;
    ofn.lpstrFile = file_buf.as_mut_ptr();
    ofn.nMaxFile = file_buf.len() as u32;
    ofn.lpstrTitle = title.as_ptr();
    ofn.Flags = OFN_EXPLORER | OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_HIDEREADONLY | OFN_DONTADDTORECENT;

    // O seletor moderno do Windows requer COM em modo STA nesta thread.
    let com = unsafe { CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as _) };
    let ok = unsafe { GetOpenFileNameW(&mut ofn) };
    if com >= 0 {
        unsafe { CoUninitialize() };
    }

    if ok == 0 {
        let code = unsafe { CommDlgExtendedError() };
        return if code == 0 { Ok(None) } else { Err(format!("Falha no seletor de arquivos (código {code}).")) };
    }
    Ok(Some(from_wide(&file_buf)))
}

#[cfg(not(windows))]
pub fn pick_file(_owner: Option<isize>) -> Result<Option<String>, String> {
    Err("Disponível apenas no Windows.".into())
}

/// Valida extensão, tamanho e assinatura. Abre o arquivo SOMENTE para leitura e
/// lê apenas os setores 16 a 20 (10 KB).
pub fn inspect(path: &str) -> Result<IsoInfo, String> {
    if !has_iso_extension(path) {
        return Err("O arquivo selecionado não tem a extensão .iso.".into());
    }
    let meta = std::fs::metadata(path).map_err(|e| format!("Não foi possível ler o arquivo: {e}"))?;
    if !meta.is_file() {
        return Err("O caminho selecionado não é um arquivo.".into());
    }
    let size_bytes = meta.len();
    if size_bytes < HEADER_OFFSET + SECTOR as u64 {
        return Err("Arquivo pequeno demais para ser uma imagem ISO.".into());
    }

    let mut file = std::fs::File::open(path).map_err(|e| format!("Não foi possível abrir o arquivo para leitura: {e}"))?;
    file.seek(SeekFrom::Start(HEADER_OFFSET)).map_err(|e| format!("Falha ao ler o arquivo: {e}"))?;
    let mut buf = Vec::with_capacity(HEADER_LEN);
    file.take(HEADER_LEN as u64)
        .read_to_end(&mut buf)
        .map_err(|e| format!("Falha ao ler o arquivo: {e}"))?;

    let sig = parse_iso_header(&buf);
    let format = iso_format(&sig)
        .ok_or("Assinatura ISO 9660/UDF não encontrada: o arquivo não é uma imagem ISO válida.")?;

    let file_name = std::path::Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string());

    Ok(IsoInfo {
        file_name,
        size_bytes,
        format,
        volume_label: sig.volume_label,
        drive: crate::system_drive::drive_from_windows_dir(path),
    })
}
