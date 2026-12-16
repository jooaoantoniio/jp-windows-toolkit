//! C10 — Limpeza de arquivos por script (`limpeza.bat`, embutido no app).
//!
//! O script é fixo (nenhum dado da interface entra nele): é gravado em um arquivo temporário e executado em
//! uma janela de console própria, para o usuário acompanhar o progresso. O app espera o script terminar.
//! Atenção: o script encerra navegadores e o Explorer, desativa a hibernação e limpa TODOS os perfis.

use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use tauri::AppHandle;

const SCRIPT: &str = include_str!("limpeza.bat");
const OPERATION: &str = "limpeza-turbo";

fn op_error(code: &'static str, message: impl Into<String>) -> OpError {
    OpError { code, message: message.into(), recoverable: true }
}

#[cfg(windows)]
fn run_script() -> Result<i32, String> {
    use std::os::windows::process::CommandExt;
    let path = std::env::temp_dir().join(format!("jp-limpeza-{}.bat", std::process::id()));
    // O .bat precisa de quebras de linha CRLF.
    std::fs::write(&path, SCRIPT.replace("\r\n", "\n").replace('\n', "\r\n")).map_err(|e| format!("Não foi possível gravar o script temporário: {e}"))?;
    let status = std::process::Command::new("cmd.exe")
        .raw_arg(format!("/C \"\"{}\"\"", path.display()))
        .creation_flags(0x0000_0010) // CREATE_NEW_CONSOLE
        .status();
    let _ = std::fs::remove_file(&path);
    status.map(|s| s.code().unwrap_or(-1)).map_err(|e| format!("Não foi possível executar o script: {e}"))
}

#[cfg(not(windows))]
fn run_script() -> Result<i32, String> {
    Err("Disponível apenas no Windows.".into())
}

/// Executa o script de limpeza e espera o fim (o usuário fecha a janela com uma tecla).
#[tauri::command]
pub async fn run_cleanup_script(app: AppHandle) -> Result<(), OpError> {
    let _ = emit_log(&app, LogLevel::Info, "[C10] Script de limpeza iniciado.".to_string(), Some(OPERATION));
    let code = tauri::async_runtime::spawn_blocking(run_script)
        .await
        .map_err(|e| op_error("FAILED", format!("Falha ao executar o script: {e}")))?
        .map_err(|m| op_error("FAILED", m))?;
    let level = if code == 0 { LogLevel::Success } else { LogLevel::Warning };
    let _ = emit_log(&app, level, format!("[C10] Script de limpeza finalizado (código {code})."), Some(OPERATION));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::SCRIPT;

    #[test]
    fn script_embutido_tem_as_etapas_principais() {
        assert!(SCRIPT.contains(":Clean_System") && SCRIPT.contains(":Clean_User_Profile") && SCRIPT.contains(":Clean_Browser"));
        assert!(SCRIPT.contains(":Clean_Firefox") && SCRIPT.contains(":Close_Programs"));
    }

    /// Linhas de comando (sem comentários `REM`), em minúsculas.
    fn commands() -> Vec<String> {
        SCRIPT.lines().map(|l| l.trim().to_lowercase()).filter(|l| !l.is_empty() && !l.starts_with("rem")).collect()
    }

    #[test]
    fn del_nunca_tem_curinga_no_meio_do_caminho() {
        // `del` só aceita curinga no último nível: "Profiles\*.default\cache2\*" não apaga nada.
        for l in commands().iter().filter(|l| l.starts_with("del ") || l.contains(" del ")) {
            let path = l.split('"').nth(1).unwrap_or("");
            let dirs = path.rsplit_once('\\').map(|p| p.0).unwrap_or("");
            assert!(!dirs.contains('*'), "curinga no meio do caminho: {l}");
        }
    }

    #[test]
    fn variavel_do_for_entre_aspas_usa_til() {
        // `for /d %%P in ("...\Default")` mantém as aspas em %%P: "%%P\Cache" vira ""...\Default"\Cache" e
        // quebra no espaço de "User Data". Dentro de aspas, só %%~P (sem aspas).
        for var in ["%%P", "%%F", "%%U"] {
            assert!(!SCRIPT.contains(&format!("\"{var}\\")), "use {} entre aspas", var.replace("%%", "%%~"));
        }
    }

    #[test]
    fn logs_do_edge_e_dados_dos_navegadores_sao_preservados() {
        let cmds = commands();
        // O modo recursivo em AppData\Local\Microsoft apagaria os *.log do LevelDB do Edge (dados do perfil).
        assert!(!cmds.iter().any(|l| l.contains("/s") && l.contains(r"appdata\local\microsoft\*.log")));
        for file in ["bookmarks", "places.sqlite", "login data", "cookies", "history"] {
            assert!(!cmds.iter().any(|l| l.starts_with("del ") && l.contains(file)), "o script não pode apagar {file}");
        }
        // Navegadores fechados uma única vez (fora do laço dos perfis).
        assert_eq!(cmds.iter().filter(|l| l.contains("taskkill /f /im \"chrome.exe\"")).count(), 1);
    }
}
