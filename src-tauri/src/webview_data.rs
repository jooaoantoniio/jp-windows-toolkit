//! Pasta de dados do WebView2 (o motor que desenha a janela do app), com plano B.
//!
//! Por padrão o WebView2 grava em `%LOCALAPPDATA%\com.jp.windowstoolkit\EBWebView`. Em alguns computadores essa
//! pasta não aceita gravação (perfil incompleto, permissão negada, o app elevado com a conta de OUTRO administrador,
//! redirecionamento de pastas) e o Windows mostra "Não foi possível criar o diretório de dados".
//!
//! Aqui o app TESTA, na ordem, onde consegue gravar e usa o primeiro local que funciona:
//! 1. `%LOCALAPPDATA%\com.jp.windowstoolkit\EBWebView` (o padrão);
//! 2. `%ProgramData%\JP Windows Toolkit\EBWebView`;
//! 3. `%TEMP%\JP Windows Toolkit\EBWebView`;
//! 4. ao lado do executável.
//!
//! A interface não participa: nenhum caminho vem dela.

use std::path::{Path, PathBuf};

/// Cria a pasta (se preciso) e confere que dá para gravar e apagar um arquivo nela.
fn writable(dir: &Path) -> bool {
    if std::fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(".jp-teste-gravacao");
    let ok = std::fs::write(&probe, b"ok").is_ok();
    let _ = std::fs::remove_file(&probe);
    ok
}

/// Primeiro candidato em que se consegue gravar.
pub(crate) fn first_writable(candidates: &[PathBuf]) -> Option<&PathBuf> {
    candidates.iter().find(|d| writable(d))
}

fn env_dir(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// Locais candidatos, em ordem de preferência.
pub(crate) fn candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(p) = env_dir("LOCALAPPDATA") {
        out.push(p.join("com.jp.windowstoolkit").join("EBWebView"));
    }
    if let Some(p) = env_dir("ProgramData") {
        out.push(p.join("JP Windows Toolkit").join("EBWebView"));
    }
    if let Some(p) = env_dir("TEMP") {
        out.push(p.join("JP Windows Toolkit").join("EBWebView"));
    }
    if let Some(dir) = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf)) {
        out.push(dir.join("JP Windows Toolkit (dados)").join("EBWebView"));
    }
    out
}

/// Pasta de dados a usar, ou `None` se nenhuma aceitar gravação (aí vale o padrão do Tauri).
pub(crate) fn pick() -> Option<PathBuf> {
    first_writable(&candidates()).cloned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("jp-webview-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn usa_o_primeiro_local_que_aceita_gravacao() {
        let root = tmp("ok");
        let (a, b) = (root.join("a").join("EBWebView"), root.join("b").join("EBWebView"));
        let list = vec![a.clone(), b];
        assert_eq!(first_writable(&list), Some(&a));
        assert!(a.is_dir(), "a pasta é criada");
        assert!(!a.join(".jp-teste-gravacao").exists(), "o arquivo de teste não sobra");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn pula_o_local_que_nao_aceita_gravacao() {
        let root = tmp("pula");
        // Um ARQUIVO no lugar da pasta impede a criação (simula o perfil que não aceita gravação).
        let blocked = root.join("bloqueado");
        std::fs::write(&blocked, b"x").unwrap();
        let (bad, good) = (blocked.join("EBWebView"), root.join("bom").join("EBWebView"));
        let list = vec![bad, good.clone()];
        assert_eq!(first_writable(&list), Some(&good));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn sem_nenhum_local_gravavel_nao_inventa_caminho() {
        let root = tmp("nenhum");
        let blocked = root.join("bloqueado");
        std::fs::write(&blocked, b"x").unwrap();
        assert_eq!(first_writable(&[blocked.join("a"), blocked.join("b")]), None);
        assert_eq!(first_writable(&[]), None);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_ordem_comeca_pelo_padrao_e_termina_ao_lado_do_exe() {
        let c = candidates();
        assert!(!c.is_empty());
        if std::env::var_os("LOCALAPPDATA").is_some() {
            assert!(c[0].ends_with("com.jp.windowstoolkit/EBWebView") || c[0].ends_with("com.jp.windowstoolkit\\EBWebView"));
        }
        assert!(c.iter().all(|p| p.file_name().is_some_and(|n| n == "EBWebView")));
    }
}
