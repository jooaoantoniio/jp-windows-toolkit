//! Embute o ícone e os dados de versão do app no .exe e pede administrador (UAC), igual ao app.
//! O filho herda a elevação: o Windows só pergunta UMA vez.
//! Os arquivos embutidos (app e WebView2) NÃO ficam no código: o script `build-portable.ps1` os anexa ao final do .exe.

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=../src-tauri/icons/icon.ico");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut res = tauri_winres::WindowsResource::new();
        res.set_icon("../src-tauri/icons/icon.ico");
        res.set("ProductName", "JP Windows Toolkit");
        res.set("FileDescription", "JP Windows Toolkit");
        res.set("InternalName", "JP Windows Toolkit");
        res.set("OriginalFilename", "JP Windows Toolkit.exe");
        res.compile().expect("falha ao embutir o ícone no executável");
    }

    // Só na versão final (release): o programa de teste (`cargo test`) não pode exigir administrador (erro 740).
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") && std::env::var("PROFILE").as_deref() == Ok("release") {
        println!("cargo:rustc-link-arg-bins=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg-bins=/MANIFESTUAC:level='requireAdministrator' uiAccess='false'");
    }
}
