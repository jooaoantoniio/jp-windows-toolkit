//! Contrato de logs entre o backend e o console da interface.
//!
//! O frontend escuta o evento `LOG_EVENT` (ver `src/logging/backendBridge.ts`).
//! Ainda não há operações que usem este módulo; ele define o formato que as
//! funcionalidades futuras deverão seguir para reportar progresso e resultados.
#![allow(dead_code)]

use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

/// Nome do evento. Deve ser igual a `BACKEND_LOG_EVENT` no frontend.
pub const LOG_EVENT: &str = "toolkit:log";

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    Info,
    Success,
    Warning,
    Error,
}

#[derive(Debug, Clone, Serialize)]
pub struct LogEvent {
    pub level: LogLevel,
    pub message: String,
    /// Identificador da operação (ex.: "saude-hd"), igual ao `id` do cartão.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub operation: Option<String>,
    /// Milissegundos desde 1970 (UTC).
    pub timestamp: u64,
}

/// Envia um evento de log para a interface.
pub fn emit_log(
    app: &AppHandle,
    level: LogLevel,
    message: impl Into<String>,
    operation: Option<&str>,
) -> tauri::Result<()> {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    app.emit(
        LOG_EVENT,
        LogEvent {
            level,
            message: message.into(),
            operation: operation.map(str::to_owned),
            timestamp,
        },
    )
}
