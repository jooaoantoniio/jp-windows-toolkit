//! B10 — AnyDesk: baixa o instalador OFICIAL e confere a assinatura digital. Não instala nem executa nada.
//!
//! - O endereço é fixo (`download.anydesk.com`, HTTPS) e o destino é calculado pelo backend (pasta Downloads do
//!   usuário, subpasta "JP Windows Toolkit"); a interface não envia caminho, endereço nem opção.
//! - O download vai para um arquivo temporário. Só vira `AnyDesk.exe` se a assinatura Authenticode for
//!   válida e o assinante for exatamente "AnyDesk Software GmbH"; caso contrário o arquivo é apagado
//!   (a lógica comum está em `installer_download`).
//! - O app nunca executa o instalador, nunca lê, define ou mostra senhas e nunca altera o AnyDesk.

use crate::drivers::OpError;
use crate::installer_download::{self, DownloadState, Downloaded, Spec};
use crate::logging::{emit_log, LogLevel};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{AppHandle, Manager};

const SIGNER: &str = "AnyDesk Software GmbH";

/// Instalador oficial. O tamanho real é de cerca de 8 MB.
const SPEC: Spec = Spec {
    url: "https://download.anydesk.com/AnyDesk.exe",
    signers: &[SIGNER],
    final_name: "AnyDesk.exe",
    temp_name: "AnyDesk.download.exe",
    min_bytes: 1_000_000,
    max_bytes: 100_000_000,
    timeout: Duration::from_secs(5 * 60),
};

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Baixa o instalador oficial do AnyDesk e confere a assinatura. Um download por vez.
#[tauri::command]
pub async fn download_anydesk(app: AppHandle, state: tauri::State<'_, DownloadState>) -> Result<Downloaded, OpError> {
    if state.running.swap(true, Ordering::SeqCst) {
        return Err(op_error("BUSY", "Já existe um download em andamento.", true));
    }
    let _ = emit_log(&app, LogLevel::Info, "[B10] Baixando o instalador oficial do AnyDesk (download.anydesk.com)…", Some("anydesk"));
    let result = tauri::async_runtime::spawn_blocking(|| installer_download::download(&SPEC)).await;
    app.state::<DownloadState>().running.store(false, Ordering::SeqCst);
    let result = result.map_err(|e| op_error("FAILED", format!("Falha ao baixar o AnyDesk: {e}"), true))?;
    match &result {
        Ok(d) => {
            let _ = emit_log(&app, LogLevel::Success, format!("[B10] Download concluído e assinatura válida ({}). Salvo em: {}", d.signer, d.path), Some("anydesk"));
        }
        Err(e) => {
            let _ = emit_log(&app, LogLevel::Error, format!("[B10] {}", e.message), Some("anydesk"));
        }
    }
    result
}

/// Abre no Explorador a pasta do instalador (a pasta é fixa; a interface não envia caminho).
#[tauri::command]
pub fn open_anydesk_folder(app: AppHandle) -> Result<String, OpError> {
    use tauri_plugin_opener::OpenerExt;
    let folder = installer_download::target_folder()?;
    if !folder.is_dir() {
        return Err(op_error("NOT_FOUND", "A pasta do instalador ainda não existe. Baixe o AnyDesk primeiro.", true));
    }
    let shown = folder.to_string_lossy().into_owned();
    app.opener().open_path(shown.clone(), None::<&str>).map_err(|e| op_error("OPEN_FAILED", format!("Não foi possível abrir a pasta: {e}"), true))?;
    Ok(shown)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endereco_e_assinante_sao_fixos() {
        assert!(SPEC.url.starts_with("https://download.anydesk.com/"));
        assert_eq!(SPEC.signers, ["AnyDesk Software GmbH"]);
        assert_eq!(SPEC.final_name, "AnyDesk.exe");
    }

    #[test]
    fn o_codigo_nunca_executa_o_instalador() {
        let fonte = include_str!("mod.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        assert!(!codigo.contains("Command::new"), "o app não executa o instalador");
    }

    /// Download REAL (usa a internet e grava em Downloads\JP Windows Toolkit; apaga o arquivo no fim):
    /// `cargo test --lib download_real -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn download_real() {
        let d = installer_download::download(&SPEC).expect("o download oficial deve funcionar e a assinatura deve ser válida");
        println!("{d:#?}");
        let path = std::path::PathBuf::from(&d.path);
        assert!(path.is_file() && path.metadata().unwrap().len() == d.bytes);
        assert!(!path.with_file_name(SPEC.temp_name).exists(), "o temporário não pode sobrar");
        let _ = std::fs::remove_file(&path);
    }
}
