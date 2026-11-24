//! B6 — Eventos Críticos: leitura SOMENTE LEITURA dos logs "Sistema" e "Aplicativo".
//!
//! Usa a API nativa do Log de Eventos (a mesma do Visualizador de Eventos), sem programas externos
//! e sem administrador. Lê apenas eventos Críticos, de Erro (e, se pedido, de Aviso) dos últimos
//! 1, 7 ou 30 dias. O log "Segurança" nunca é lido. Nenhum evento é apagado, exportado ou gravado,
//! e nenhum log é limpo. Nomes de usuário em caminhos das mensagens são substituídos por <usuário>.

mod parse;
mod win;

use parse::{build_query, days_allowed};
use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

/// Logs consultados (lista fixa; a interface não escolhe o log).
const CHANNELS: [&str; 2] = ["System", "Application"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventEntry {
    pub channel: String,
    pub provider: String,
    pub event_id: u32,
    /// 1 = Crítico, 2 = Erro, 3 = Aviso.
    pub level: u8,
    /// Milissegundos desde 1970 (UTC).
    pub time_ms: u64,
    pub record_id: u64,
    /// Descrição do evento (sem nome de usuário); `None` se o provedor não tem descrição instalada.
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelError {
    pub channel: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventReport {
    pub read_at_ms: u64,
    pub computer: Option<String>,
    pub days: u32,
    pub warnings: bool,
    /// Do mais recente para o mais antigo (logs mesclados).
    pub events: Vec<EventEntry>,
    /// Logs em que havia mais eventos do que o limite (só os mais recentes foram lidos).
    pub truncated: Vec<String>,
    /// Logs que não puderam ser lidos (os demais continuam válidos).
    pub errors: Vec<ChannelError>,
}

fn collect(days: u32, warnings: bool) -> Result<EventReport, String> {
    let query = build_query(days, warnings);
    let (mut events, mut truncated, mut errors) = (Vec::new(), Vec::new(), Vec::new());
    for channel in CHANNELS {
        match win::read_channel(channel, &query) {
            Ok((list, cut)) => {
                events.extend(list);
                if cut {
                    truncated.push(channel.to_string());
                }
            }
            Err(message) => errors.push(ChannelError { channel: channel.to_string(), message }),
        }
    }
    if errors.len() == CHANNELS.len() {
        return Err(errors.into_iter().map(|e| e.message).collect::<Vec<_>>().join(" "));
    }
    events.sort_by(|a, b| b.time_ms.cmp(&a.time_ms).then(b.record_id.cmp(&a.record_id)));
    Ok(EventReport {
        read_at_ms: SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
        computer: crate::system::identity::read_computer_name().ok(),
        days,
        warnings,
        events,
        truncated,
        errors,
    })
}

/// Lê os eventos críticos/de erro (somente leitura), em uma thread de bloqueio.
#[tauri::command]
pub async fn read_critical_events(days: u32, warnings: bool) -> Result<EventReport, String> {
    if !days_allowed(days) {
        return Err("Período inválido: escolha 1, 7 ou 30 dias.".into());
    }
    tauri::async_runtime::spawn_blocking(move || collect(days, warnings))
        .await
        .map_err(|e| format!("Falha ao ler o Log de Eventos: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn leitura_real_dos_ultimos_30_dias() {
        let r = collect(30, true).expect("o Log de Eventos deve ser legível");
        assert!(r.errors.is_empty(), "{:?}", r.errors);
        let now = r.read_at_ms;
        for e in &r.events {
            assert!((1..=3).contains(&e.level));
            assert!(e.time_ms <= now + 60_000 && e.time_ms + 31 * 86_400_000 >= now, "fora do período: {e:?}");
            assert!(!e.provider.is_empty());
            if let Some(m) = &e.message {
                assert!(m.chars().count() <= 1201);
                assert!(!m.to_lowercase().contains(&format!("\\users\\{}", std::env::var("USERNAME").unwrap_or_default().to_lowercase()))
                    || std::env::var("USERNAME").unwrap_or_default().is_empty());
            }
        }
        assert!(r.events.windows(2).all(|w| w[0].time_ms >= w[1].time_ms), "ordem: mais recente primeiro");
    }

    #[test]
    fn periodo_invalido_e_recusado() {
        assert!(!days_allowed(2));
    }

    /// Conferência manual: `cargo test --lib imprime_eventos -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_eventos() {
        let r = collect(7, false).unwrap();
        println!("{} eventos; truncado: {:?}; erros: {:?}", r.events.len(), r.truncated, r.errors);
        for e in r.events.iter().take(12) {
            println!("L{} {}#{} {} | {:?}", e.level, e.provider, e.event_id, e.channel, e.message.as_deref().map(|m| m.chars().take(100).collect::<String>()));
        }
    }
}
