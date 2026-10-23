//! B6 — leitura do Log de Eventos do Windows (wevtapi). Somente leitura: nenhum evento é
//! apagado, exportado ou gravado, e nenhum log é limpo.

use super::parse::{clean_message, filetime_to_unix_ms};
use super::EventEntry;

/// Quantos eventos no máximo por log (os mais recentes).
pub const LIMIT_PER_CHANNEL: usize = 400;
const MAX_MESSAGE_CHARS: usize = 1200;

#[cfg(windows)]
pub fn read_channel(channel: &str, query: &str) -> Result<(Vec<EventEntry>, bool), String> {
    use crate::system::win::{from_wide, pwstr_to_string, wide};
    use std::collections::HashMap;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::System::EventLog::{
        EvtCreateRenderContext, EvtFormatMessage, EvtNext, EvtOpenPublisherMetadata, EvtQuery, EvtQueryChannelPath, EvtQueryReverseDirection,
        EvtRender, EvtRenderContextSystem, EvtRenderEventValues, EVT_VARIANT, EvtFormatMessageEvent, EvtClose,
    };
    use windows_sys::Win32::Foundation::GetLastError;

    const ERROR_NO_MORE_ITEMS: u32 = 259;
    const ERROR_INSUFFICIENT_BUFFER: u32 = 122;
    // Tipos de EVT_VARIANT usados (EVT_VARIANT_TYPE).
    const T_STRING: u32 = 1;
    const T_BYTE: u32 = 4;
    const T_UINT16: u32 = 6;
    const T_UINT64: u32 = 10;
    const T_FILETIME: u32 = 17;
    // Posições em EVT_SYSTEM_PROPERTY_ID.
    const P_PROVIDER: usize = 0;
    const P_EVENT_ID: usize = 2;
    const P_LEVEL: usize = 4;
    const P_TIME: usize = 8;
    const P_RECORD: usize = 9;

    struct H(isize);
    impl Drop for H {
        fn drop(&mut self) {
            if self.0 != 0 {
                unsafe { EvtClose(self.0) };
            }
        }
    }

    let path = wide(channel);
    let q = wide(query);
    let results = H(unsafe { EvtQuery(0, path.as_ptr(), q.as_ptr(), EvtQueryChannelPath | EvtQueryReverseDirection) });
    if results.0 == 0 {
        let code = unsafe { GetLastError() };
        return Err(match code {
            5 => format!("Acesso negado ao log \"{channel}\"."),
            15007 => format!("O log \"{channel}\" não existe neste computador."),
            _ => format!("Não foi possível consultar o log \"{channel}\" (código {code})."),
        });
    }
    let ctx = H(unsafe { EvtCreateRenderContext(0, null(), EvtRenderContextSystem) });
    if ctx.0 == 0 {
        return Err("Não foi possível preparar a leitura dos eventos.".into());
    }

    let mut publishers: HashMap<String, H> = HashMap::new();
    let mut entries: Vec<EventEntry> = Vec::new();
    let mut truncated = false;

    'outer: loop {
        let mut handles = [0isize; 32];
        let mut returned = 0u32;
        if unsafe { EvtNext(results.0, handles.len() as u32, handles.as_mut_ptr(), 3000, 0, &mut returned) } == 0 {
            let code = unsafe { GetLastError() };
            if code == ERROR_NO_MORE_ITEMS {
                break;
            }
            return Err(format!("Falha ao ler os eventos do log \"{channel}\" (código {code})."));
        }
        for i in 0..returned as usize {
            let ev = H(handles[i]);
            if entries.len() >= LIMIT_PER_CHANNEL {
                truncated = true;
                break 'outer;
            }

            // Propriedades do sistema do evento.
            let (mut used, mut count) = (0u32, 0u32);
            unsafe { EvtRender(ctx.0, ev.0, EvtRenderEventValues, 0, null_mut(), &mut used, &mut count) };
            if unsafe { GetLastError() } != ERROR_INSUFFICIENT_BUFFER || used == 0 {
                continue;
            }
            let mut buf = vec![0u64; (used as usize).div_ceil(8) + 1];
            if unsafe { EvtRender(ctx.0, ev.0, EvtRenderEventValues, used, buf.as_mut_ptr().cast(), &mut used, &mut count) } == 0 || count < 10 {
                continue;
            }
            let v = unsafe { std::slice::from_raw_parts(buf.as_ptr() as *const EVT_VARIANT, count as usize) };
            let provider = if v[P_PROVIDER].Type == T_STRING { unsafe { pwstr_to_string(v[P_PROVIDER].Anonymous.StringVal) } } else { String::new() };
            let event_id = if v[P_EVENT_ID].Type == T_UINT16 { unsafe { v[P_EVENT_ID].Anonymous.UInt16Val as u32 } } else { continue };
            let level = if v[P_LEVEL].Type == T_BYTE { unsafe { v[P_LEVEL].Anonymous.ByteVal } } else { continue };
            let time_ms = if v[P_TIME].Type == T_FILETIME { unsafe { filetime_to_unix_ms(v[P_TIME].Anonymous.FileTimeVal) } } else { None };
            let record_id = if v[P_RECORD].Type == T_UINT64 { unsafe { v[P_RECORD].Anonymous.UInt64Val } } else { 0 };
            let Some(time_ms) = time_ms else { continue };
            if provider.is_empty() || !(1..=3).contains(&level) {
                continue;
            }

            // Mensagem legível (precisa dos metadados do provedor, abertos uma vez por provedor).
            let meta = publishers.entry(provider.clone()).or_insert_with(|| {
                let p = wide(&provider);
                H(unsafe { EvtOpenPublisherMetadata(0, p.as_ptr(), null(), 0, 0) })
            });
            let mut message = None;
            if meta.0 != 0 {
                let mut need = 0u32;
                unsafe { EvtFormatMessage(meta.0, ev.0, 0, 0, null(), EvtFormatMessageEvent, 0, null_mut(), &mut need) };
                if unsafe { GetLastError() } == ERROR_INSUFFICIENT_BUFFER && need > 0 && need < 65_536 {
                    let mut text = vec![0u16; need as usize + 1];
                    if unsafe { EvtFormatMessage(meta.0, ev.0, 0, 0, null(), EvtFormatMessageEvent, text.len() as u32, text.as_mut_ptr(), &mut need) } != 0 {
                        message = clean_message(&from_wide(&text), MAX_MESSAGE_CHARS);
                    }
                }
            }
            entries.push(EventEntry { channel: channel.to_string(), provider, event_id, level, time_ms, record_id, message });
        }
    }
    Ok((entries, truncated))
}

#[cfg(not(windows))]
pub fn read_channel(_channel: &str, _query: &str) -> Result<(Vec<EventEntry>, bool), String> {
    Err("Disponível apenas no Windows.".into())
}
