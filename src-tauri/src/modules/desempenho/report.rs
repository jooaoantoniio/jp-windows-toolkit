//! F8 — grava o relatório de desempenho (TXT e HTML) numa pasta escolhida pelo técnico.
//!
//! O conteúdo é montado pela interface a partir de leituras reais (diagnóstico, otimização e histórico).
//! Aqui: a pasta é conferida (existência, pastas do sistema), os nomes são gerados pelo backend e nenhum
//! arquivo existente é sobrescrito.

use super::{blocking, op_error};
use crate::drivers::OpError;
use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

const MAX_BYTES: usize = 4 * 1024 * 1024;

/// Arquivos gravados nesta sessão (os únicos que podem ser abertos por `perf_open_report`).
#[derive(Default)]
pub struct ReportState(Mutex<Vec<PathBuf>>);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedReport {
    pub txt_path: String,
    pub html_path: String,
}

/// Nome seguro para arquivo: letras, números, `-` e `_`.
pub fn safe_part(s: &str) -> String {
    let t: String = s.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' }).take(40).collect();
    if t.trim_matches('-').is_empty() {
        "PC".into()
    } else {
        t
    }
}

/// Cria o arquivo SEM sobrescrever: se o nome existir, acrescenta (2), (3)...
fn create_new(dir: &Path, base: &str, ext: &str, bytes: &[u8]) -> Result<PathBuf, OpError> {
    for i in 1..100 {
        let name = if i == 1 { format!("{base}.{ext}") } else { format!("{base} ({i}).{ext}") };
        let path = dir.join(name);
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                f.write_all(bytes).map_err(|e| op_error("WRITE_FAILED", format!("Não foi possível gravar {}: {e}", path.display()), true))?;
                return Ok(path);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(op_error("WRITE_FAILED", format!("Não foi possível criar o arquivo na pasta: {e}"), true)),
        }
    }
    Err(op_error("WRITE_FAILED", "Já existem muitos relatórios com este nome na pasta.", true))
}

#[tauri::command]
pub async fn perf_save_report(app: AppHandle, destination: String, computer: String, txt: String, html: String) -> Result<SavedReport, OpError> {
    if txt.trim().is_empty() || html.trim().is_empty() {
        return Err(op_error("INVALID_INPUT", "O relatório está vazio.", false));
    }
    if txt.len() > MAX_BYTES || html.len() > MAX_BYTES {
        return Err(op_error("INVALID_INPUT", "O relatório é grande demais.", false));
    }
    if !html.trim_start().starts_with("<!DOCTYPE html>") {
        return Err(op_error("INVALID_INPUT", "Relatório HTML inválido.", false));
    }
    let saved = blocking(move || {
        let win = crate::system_drive::read_system_drive().ok().map(|i| i.windows_dir);
        let check = crate::drivers::check_destination(&destination, win.as_deref());
        if check.status != "ok" {
            return Err(op_error("INVALID_DESTINATION", check.detail.unwrap_or_else(|| "Pasta inválida.".into()), false));
        }
        let dir = PathBuf::from(destination.trim());
        let base = format!("Relatorio-Desempenho_{}_{}", safe_part(&computer), super::stamp());
        let mut t = vec![0xEF, 0xBB, 0xBF];
        t.extend_from_slice(txt.replace("\r\n", "\n").replace('\n', "\r\n").as_bytes());
        let txt_path = create_new(&dir, &base, "txt", &t)?;
        let html_path = create_new(&dir, &base, "html", html.as_bytes())?;
        Ok((txt_path, html_path))
    })
    .await?;
    let state = app.state::<ReportState>();
    let mut list = state.0.lock().unwrap_or_else(|e| e.into_inner());
    list.push(saved.0.clone());
    list.push(saved.1.clone());
    drop(list);
    Ok(SavedReport { txt_path: saved.0.to_string_lossy().into_owned(), html_path: saved.1.to_string_lossy().into_owned() })
}

/// Abre um relatório gravado nesta sessão (no programa padrão do Windows).
#[tauri::command]
pub fn perf_open_report(app: AppHandle, path: String) -> Result<(), OpError> {
    use tauri_plugin_opener::OpenerExt;
    let state = app.state::<ReportState>();
    let known = state.0.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|p| p.to_string_lossy() == path);
    if !known {
        return Err(op_error("INVALID_INPUT", "Só é possível abrir relatórios gravados nesta sessão.", false));
    }
    app.opener().open_path(&path, None::<&str>).map_err(|e| op_error("OPEN_FAILED", format!("Não foi possível abrir o relatório: {e}"), true))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nome_de_arquivo_seguro() {
        assert_eq!(safe_part("PC-01"), "PC-01");
        assert_eq!(safe_part("..\\x:y"), "---x-y");
        assert_eq!(safe_part(""), "PC");
    }

    #[test]
    fn nao_sobrescreve() {
        let dir = std::env::temp_dir().join(format!("jp-perf-report-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let a = create_new(&dir, "r", "txt", b"1").unwrap();
        let b = create_new(&dir, "r", "txt", b"2").unwrap();
        assert_ne!(a, b);
        assert_eq!(std::fs::read(&a).unwrap(), b"1");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
