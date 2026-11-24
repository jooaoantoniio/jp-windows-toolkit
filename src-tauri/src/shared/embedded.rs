//! Programas INCLUÍDOS no app (AnyDesk e 3DP Chip): não dependem de download nem de pasta.
//!
//! - Os executáveis ficam dentro do próprio binário (`include_bytes!`, arquivos em `src-tauri/embedded`).
//! - A interface envia apenas o `id` de uma lista fixa; o destino é calculado aqui
//!   (`Downloads\JP Windows Toolkit`), nunca vem da interface.
//! - Antes de abrir, o arquivo é gravado, a assinatura digital é conferida (Authenticode "Valid" e assinante
//!   exato) e, só então, ele é aberto. Arquivo que não passa é apagado e nunca é aberto.
//! - Se já existe uma cópia idêntica e confiável no destino, ela é reaproveitada.
//! - O app abre o programa sem argumentos; o que o programa faz depois é responsabilidade dele.

use crate::drivers::OpError;
use crate::installer_download;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::path::Path;
use tauri::AppHandle;

/// Um programa incluído no app.
struct Program {
    id: &'static str,
    name: &'static str,
    /// Nome do arquivo gravado no destino (termina em .exe).
    file_name: &'static str,
    /// Assinantes aceitos (nome exato do certificado).
    signers: &'static [&'static str],
    bytes: &'static [u8],
}

/// Bytes dos programas. Só entram no binário com a feature `embedded-programs` (padrão: app completo e módulo
/// Manutenção, os únicos que usam). Nos .exe dos outros módulos ficam vazios e o app fica ~14 MB menor.
#[cfg(feature = "embedded-programs")]
mod files {
    pub const ANYDESK: &[u8] = include_bytes!("../../embedded/AnyDesk-6.0.6.exe");
    pub const CHIP_3DP: &[u8] = include_bytes!("../../embedded/3DP_Chip_v2609.exe");
}
#[cfg(not(feature = "embedded-programs"))]
mod files {
    pub const ANYDESK: &[u8] = &[];
    pub const CHIP_3DP: &[u8] = &[];
}

static PROGRAMS: [Program; 2] = [
    Program {
        id: "anydesk",
        name: "AnyDesk",
        file_name: "AnyDesk-6.0.6.exe",
        // "philandro Software GmbH" é o nome atual da empresa do AnyDesk (certificado desta versão).
        signers: &["philandro Software GmbH"],
        bytes: files::ANYDESK,
    },
    Program {
        id: "3dp-chip",
        name: "3DP Chip",
        file_name: "3DP_Chip_v2609.exe",
        signers: &["3DP"],
        bytes: files::CHIP_3DP,
    },
];

fn program_for(id: &str) -> Option<&'static Program> {
    PROGRAMS.iter().find(|p| p.id == id)
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    pub id: &'static str,
    pub name: &'static str,
    pub path: String,
    pub bytes: u64,
    pub signer: &'static str,
    pub version: Option<String>,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Grava (ou reaproveita) a cópia no destino e confere a assinatura. Devolve o caminho confiável.
fn prepare(p: &'static Program, folder: &Path) -> Result<Opened, OpError> {
    std::fs::create_dir_all(folder).map_err(|e| op_error("WRITE_FAILED", format!("Não foi possível criar a pasta {}: {e}", folder.display()), true))?;
    let finalp = folder.join(p.file_name);

    // Reaproveita uma cópia idêntica (mesmos bytes) que continua com assinatura válida.
    if std::fs::read(&finalp).is_ok_and(|b| b == p.bytes) {
        let v = crate::ps::verify_signature(&finalp, p.signers);
        if v.trusted {
            return Ok(opened(p, &finalp, v.version));
        }
    }

    let temp = folder.join(format!("{}.partial.exe", p.file_name.trim_end_matches(".exe")));
    let _ = std::fs::remove_file(&temp);
    std::fs::write(&temp, p.bytes).map_err(|e| op_error("WRITE_FAILED", format!("Não foi possível gravar {}: {e}", p.name), true))?;

    let v = crate::ps::verify_signature(&temp, p.signers);
    if !v.trusted {
        let _ = std::fs::remove_file(&temp);
        let why = v.reason.unwrap_or_else(|| "A assinatura digital não pôde ser confirmada.".into());
        return Err(op_error("VERIFICATION_FAILED", format!("{why} Por segurança, {} não foi aberto.", p.name), false));
    }

    let _ = std::fs::remove_file(&finalp);
    std::fs::rename(&temp, &finalp).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        op_error("WRITE_FAILED", format!("Não foi possível salvar {} (feche o programa se ele estiver aberto): {e}", p.name), true)
    })?;
    Ok(opened(p, &finalp, v.version))
}

fn opened(p: &'static Program, path: &Path, version: Option<String>) -> Opened {
    Opened { id: p.id, name: p.name, path: path.to_string_lossy().into_owned(), bytes: p.bytes.len() as u64, signer: p.signers[0], version }
}

/// Grava a cópia incluída, confere a assinatura e abre o programa (sem argumentos).
#[tauri::command]
pub async fn open_embedded_program(app: AppHandle, id: String) -> Result<Opened, OpError> {
    use tauri_plugin_opener::OpenerExt;
    let p = program_for(&id).ok_or_else(|| op_error("INVALID_REQUEST", format!("Programa desconhecido: {id}"), false))?;
    if p.bytes.is_empty() {
        return Err(op_error("NOT_INCLUDED", format!("O {} não está incluído nesta versão do app. Use o Toolkit Técnico completo ou o módulo Manutenção.", p.name), false));
    }
    let folder = installer_download::target_folder()?;
    let _ = emit_log(&app, LogLevel::Info, format!("[Incluídos] Preparando {} (cópia incluída no app) e conferindo a assinatura…", p.name), Some(p.id));
    let result = tauri::async_runtime::spawn_blocking(move || prepare(p, &folder))
        .await
        .map_err(|e| op_error("FAILED", format!("Falha ao preparar {}: {e}", p.name), true))?;
    let opened = match result {
        Ok(o) => o,
        Err(e) => {
            let _ = emit_log(&app, LogLevel::Error, format!("[Incluídos] {}", e.message), Some(p.id));
            return Err(e);
        }
    };
    app.opener().open_path(opened.path.clone(), None::<&str>).map_err(|e| op_error("LAUNCH_FAILED", format!("Não foi possível abrir {}: {e}", p.name), true))?;
    let _ = emit_log(&app, LogLevel::Success, format!("[Incluídos] {} aberto (assinado por {}). Cópia em: {}", p.name, opened.signer, opened.path), Some(p.id));
    Ok(opened)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lista_fixa_de_programas() {
        assert_eq!(PROGRAMS.iter().map(|p| p.id).collect::<Vec<_>>(), ["anydesk", "3dp-chip"]);
        for id in ["", "cmd", "../anydesk", "AnyDesk", "rufus"] {
            assert!(program_for(id).is_none(), "{id}");
        }
    }

    #[test]
    fn os_executaveis_estao_embutidos_e_sao_pe() {
        for p in &PROGRAMS {
            assert!(p.bytes.len() > 1_000_000, "{} deveria ter mais de 1 MB", p.id);
            assert_eq!(&p.bytes[..2], b"MZ", "{} não é um executável do Windows", p.id);
            assert!(p.file_name.ends_with(".exe") && !p.file_name.contains(['/', '\\']), "{}", p.id);
            assert!(!p.signers.is_empty());
        }
    }

    #[test]
    fn so_abre_depois_de_conferir_a_assinatura() {
        let fonte = include_str!("embedded.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        assert!(!codigo.contains("Command::new") && !codigo.contains("powershell"), "só abre pelo opener, sem argumentos");
        assert_eq!(codigo.matches("open_path(").count(), 1);
        assert!(codigo.find("if !v.trusted").unwrap() < codigo.find("rename(").unwrap(), "confere a assinatura antes de guardar o arquivo final");
        assert!(codigo.find("prepare(p, &folder)").unwrap() < codigo.find("open_path(").unwrap(), "prepara e confere antes de abrir");
    }

    /// Prepara de verdade (grava em uma pasta temporária e confere a assinatura): `cargo test --lib prepara_de_verdade -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn prepara_de_verdade() {
        let dir = std::env::temp_dir().join(format!("jp-embedded-test-{}", std::process::id()));
        for p in &PROGRAMS {
            let o = prepare(p, &dir).expect("a cópia incluída deve ter assinatura válida");
            println!("{o:#?}");
            assert!(Path::new(&o.path).is_file());
            // Segunda chamada reaproveita a cópia.
            assert_eq!(prepare(p, &dir).unwrap().path, o.path);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
