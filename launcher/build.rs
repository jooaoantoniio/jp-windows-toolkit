//! Embute o ícone e os dados de versão do app no .exe e pede administrador (UAC), igual ao app.
//! O filho herda a elevação: o Windows só pergunta UMA vez.
//! Os arquivos embutidos (app e WebView2) NÃO ficam no código: o script `build-portable.ps1` os anexa ao final do .exe.

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=../src-tauri/icons/icon.ico");
    // Edição (.exe de um módulo): definidas pelo build-portable.ps1 -Edition. Sem elas, é o app completo.
    println!("cargo:rerun-if-env-changed=JP_EDITION_NAME");
    println!("cargo:rerun-if-env-changed=JP_EDITION_FILE");
    // Versões leves: WebView2 pelo instalador pequeno (baixa da Microsoft) -> cfg(webview2_online) no main.rs.
    println!("cargo:rerun-if-env-changed=JP_WEBVIEW2_ONLINE");
    println!("cargo::rustc-check-cfg=cfg(webview2_online)");
    if std::env::var("JP_WEBVIEW2_ONLINE").as_deref() == Ok("1") {
        println!("cargo:rustc-cfg=webview2_online");
    }
    let edition = std::env::var("JP_EDITION_NAME").ok().filter(|s| !s.trim().is_empty());
    let file = std::env::var("JP_EDITION_FILE").ok().filter(|s| !s.trim().is_empty());

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let description = match &edition {
            Some(name) => format!("Toolkit Técnico — {name}"),
            None => "Toolkit Técnico".to_string(),
        };
        let mut res = tauri_winres::WindowsResource::new();
        res.set_icon("../src-tauri/icons/icon.ico");
        res.set("ProductName", "Toolkit Técnico");
        res.set("CompanyName", "JP Tecnologia");
        res.set("LegalCopyright", "© JP Tecnologia");
        res.set("FileDescription", &description);
        res.set("InternalName", &description);
        res.set("OriginalFilename", &format!("{}.exe", file.as_deref().unwrap_or("Toolkit Técnico")));
        res.compile().expect("falha ao embutir o ícone no executável");
    }

    // Só na versão final (release): o programa de teste (`cargo test`) não pode exigir administrador (erro 740).
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") && std::env::var("PROFILE").as_deref() == Ok("release") {
        println!("cargo:rustc-link-arg-bins=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg-bins=/MANIFESTUAC:level='requireAdministrator' uiAccess='false'");
    }
}
