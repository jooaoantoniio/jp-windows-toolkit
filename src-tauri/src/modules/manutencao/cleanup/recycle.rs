//! Lixeira de todas as unidades, pela API do Shell (`SHQueryRecycleBinW` / `SHEmptyRecycleBinW`).
//!
//! O app nunca apaga arquivos da pasta `$Recycle.Bin` diretamente: quem esvazia é o próprio Windows.
//! Esvaziar só acontece pela categoria `lixeira`, que a interface só envia com autorização explícita.

/// Tamanho (bytes) e quantidade de itens na Lixeira. `None` se o Windows não informou.
#[cfg(windows)]
pub(crate) fn query() -> Option<(u64, u64)> {
    use windows_sys::Win32::UI::Shell::{SHQueryRecycleBinW, SHQUERYRBINFO};
    let mut info = SHQUERYRBINFO { cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32, i64Size: 0, i64NumItems: 0 };
    let hr = unsafe { SHQueryRecycleBinW(std::ptr::null(), &mut info) };
    (hr >= 0).then(|| (info.i64Size.max(0) as u64, info.i64NumItems.max(0) as u64))
}

#[cfg(not(windows))]
pub(crate) fn query() -> Option<(u64, u64)> {
    None
}

/// Esvazia a Lixeira de todas as unidades, sem janela de confirmação, progresso ou som.
/// Lixeira já vazia não é erro.
#[cfg(windows)]
pub(crate) fn empty() -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::{SHEmptyRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND};
    let hr = unsafe { SHEmptyRecycleBinW(std::ptr::null_mut(), std::ptr::null(), SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND) };
    // E_UNEXPECTED (0x8000FFFF) é devolvido quando a Lixeira já está vazia.
    if hr >= 0 || hr as u32 == 0x8000_FFFF {
        Ok(())
    } else {
        Err(format!("O Windows não esvaziou a Lixeira (código 0x{:08X}).", hr as u32))
    }
}

#[cfg(not(windows))]
pub(crate) fn empty() -> Result<(), String> {
    Err("Disponível apenas no Windows.".into())
}
