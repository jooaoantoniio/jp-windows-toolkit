//! Abertura das páginas oficiais (programas da aba D, A1 e drivers do C5) no navegador padrão.
//!
//! Segurança:
//! - a interface envia apenas um IDENTIFICADOR; o endereço vem desta tabela fixa;
//! - cada endereço é revalidado antes de abrir (HTTPS, domínio exato, sem
//!   credenciais, sem porta, sem caracteres de controle);
//! - o link é aberto pela API Rust do plugin opener, sempre no navegador padrão
//!   (`with = None`). A interface não tem permissão para chamar o plugin.
//!
//! A tabela deve ser igual a `officialUrl` em `src/data/appCatalog.ts` (aba D)
//! e a `url` em `src/data/windowsIsos.ts` (A1), verificado por
//! `tests/links-desktop.test.ts`. São PÁGINAS oficiais, nunca arquivos ISO.

/// Identificador → página oficial.
pub const OFFICIAL_LINKS: &[(&str, &str)] = &[
    // A1 — páginas de download da Microsoft (o download é feito pela própria página).
    ("win11-x64", "https://www.microsoft.com/pt-br/software-download/windows11"),
    ("win11-arm64", "https://www.microsoft.com/pt-br/software-download/windows11arm64"),
    ("win10", "https://www.microsoft.com/pt-br/software-download/windows10"),
    // Aba D — programas.
    ("chrome", "https://www.google.com/chrome/"),
    ("firefox", "https://www.firefox.com/pt-BR/"),
    ("foxit", "https://www.foxit.com/pdf-reader/"),
    ("ccleaner", "https://www.ccleaner.com/ccleaner"),
    ("rufus", "https://rufus.ie/pt_BR/"),
    ("cpuz", "https://www.cpuid.com/softwares/cpu-z.html"),
    ("hwmonitor", "https://www.cpuid.com/softwares/hwmonitor.html"),
    ("easybcd", "https://neosmart.net/EasyBCD/"),
    // C5 — páginas oficiais de drivers dos fabricantes (somente abrir a página; nada é baixado pelo app).
    ("drv-intel", "https://www.intel.com.br/content/www/br/pt/download-center/home.html"),
    ("drv-amd", "https://www.amd.com/pt/support/download/drivers.html"),
    ("drv-nvidia", "https://www.nvidia.com/pt-br/drivers/"),
    ("drv-realtek", "https://www.realtek.com/Download"),
    ("drv-dell", "https://www.dell.com/support/home/pt-br"),
    ("drv-hp", "https://support.hp.com/br-pt/drivers"),
    ("drv-lenovo", "https://support.lenovo.com/br/pt"),
    ("drv-asus", "https://www.asus.com/br/support/download-center/"),
    // C3 — página oficial de download do AnyDesk (alternativa ao download feito pelo app).
    ("anydesk-site", "https://anydesk.com/pt/downloads/windows"),
];

/// Domínios aceitos (comparação exata, sem curingas).
pub const ALLOWED_HOSTS: &[&str] = &[
    "www.microsoft.com",
    "www.google.com",
    "www.firefox.com",
    "www.foxit.com",
    "www.ccleaner.com",
    "rufus.ie",
    "www.cpuid.com",
    "neosmart.net",
    "www.intel.com.br",
    "www.amd.com",
    "www.nvidia.com",
    "www.realtek.com",
    "www.dell.com",
    "support.hp.com",
    "support.lenovo.com",
    "www.asus.com",
    "anydesk.com",
];

/// Endereço oficial de um identificador conhecido. Qualquer outro valor → `None`.
pub fn resolve(id: &str) -> Option<&'static str> {
    OFFICIAL_LINKS.iter().find(|(key, _)| *key == id).map(|(_, url)| *url)
}

/// Valida um endereço: apenas `https://<domínio permitido>/...`.
pub fn validate_url(url: &str) -> Result<(), String> {
    if url.chars().any(|c| c.is_control() || c.is_whitespace() || c == '\\') {
        return Err("Endereço contém caracteres não permitidos.".into());
    }
    let rest = url
        .strip_prefix("https://")
        .ok_or("Somente endereços HTTPS são permitidos.")?;
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains('@') {
        return Err("Endereços com credenciais não são permitidos.".into());
    }
    if authority.contains(':') {
        return Err("Endereços com porta explícita não são permitidos.".into());
    }
    let host = authority.to_ascii_lowercase();
    if !ALLOWED_HOSTS.contains(&host.as_str()) {
        return Err(format!("Domínio fora da lista permitida: {host}"));
    }
    Ok(())
}

/// Resolve e valida o endereço de um identificador (sem abrir nada).
pub fn checked_url(id: &str) -> Result<&'static str, String> {
    let url = resolve(id).ok_or("Link fora da lista permitida.")?;
    validate_url(url)?;
    Ok(url)
}

/// Comando chamado pela interface. Retorna o endereço aberto.
#[tauri::command]
pub fn open_official_link(app: tauri::AppHandle, id: String) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    let url = checked_url(&id)?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Não foi possível abrir o navegador padrão: {e}"))?;
    Ok(url.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn todos_os_enderecos_da_tabela_sao_validos() {
        for (id, url) in OFFICIAL_LINKS {
            assert!(validate_url(url).is_ok(), "{id}: {url}");
        }
    }

    #[test]
    fn identificadores_sao_unicos() {
        let mut ids: Vec<_> = OFFICIAL_LINKS.iter().map(|(id, _)| *id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), OFFICIAL_LINKS.len());
    }

    #[test]
    fn resolve_identificadores_conhecidos() {
        assert_eq!(checked_url("rufus"), Ok("https://rufus.ie/pt_BR/"));
        assert_eq!(checked_url("firefox"), Ok("https://www.firefox.com/pt-BR/"));
        assert_eq!(checked_url("win11-x64"), Ok("https://www.microsoft.com/pt-br/software-download/windows11"));
    }

    #[test]
    fn links_da_microsoft_sao_paginas_e_nao_arquivos() {
        for (id, url) in OFFICIAL_LINKS.iter().filter(|(id, _)| id.starts_with("win")) {
            assert!(url.contains("/software-download/"), "{id}");
            assert!(!url.to_lowercase().ends_with(".iso"), "{id}: não pode apontar para arquivo ISO");
        }
    }

    #[test]
    fn recusa_dominios_parecidos_com_microsoft() {
        for url in [
            "https://microsoft.com/pt-br/software-download/windows11",
            "https://www.microsoft.com.exemplo.net/",
            "https://software.download.prss.microsoft.com/arquivo.iso",
        ] {
            assert!(validate_url(url).is_err(), "deveria recusar {url:?}");
        }
    }

    #[test]
    fn recusa_identificadores_desconhecidos_ou_maliciosos() {
        for id in [
            "",
            "cmd.exe",
            "powershell",
            "../rufus",
            "RUFUS",
            "rufus ",
            "toString",
            "__proto__",
            "https://rufus.ie/pt_BR/",
            "file:///C:/Windows/System32/cmd.exe",
        ] {
            assert!(checked_url(id).is_err(), "deveria recusar {id:?}");
        }
    }

    #[test]
    fn recusa_esquemas_e_enderecos_perigosos() {
        for url in [
            "http://rufus.ie/",
            "file:///C:/Windows/System32/cmd.exe",
            "javascript:alert(1)",
            "data:text/html,oi",
            "ms-settings:activation",
            "C:\\Windows\\System32\\cmd.exe",
            "\\\\servidor\\compartilhamento",
            "https://rufus.ie.exemplo.com/",
            "https://exemplo.com/rufus.ie",
            "https://user:senha@rufus.ie/",
            "https://rufus.ie:8443/",
            "https://rufus.ie/ espaço",
            "https://rufus.ie\\..\\x",
            "HTTPS://evil.com/",
            "",
        ] {
            assert!(validate_url(url).is_err(), "deveria recusar {url:?}");
        }
    }

    #[test]
    fn dominio_e_comparado_sem_diferenciar_maiusculas() {
        assert!(validate_url("https://RUFUS.IE/pt_BR/").is_ok());
    }
}
