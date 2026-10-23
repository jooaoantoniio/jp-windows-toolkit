/// Manifesto do Windows do executável final: pede administrador (UAC) sempre que o JP Windows Toolkit abre.
/// Várias funções (BitLocker, BCD, S.M.A.R.T., DISM) só funcionam com administrador. Mantém a dependência
/// do Common-Controls 6, que o Tauri/WebView2 usa nos diálogos nativos.
const ADMIN_MANIFEST: &str = r#"<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency>
    <dependentAssembly>
      <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*" />
    </dependentAssembly>
  </dependency>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="requireAdministrator" uiAccess="false" />
      </requestedPrivileges>
    </security>
  </trustInfo>
</assembly>"#;

fn main() {
    // Só na versão final (release): no modo de desenvolvimento (`tauri dev`, `cargo run`) o Windows não
    // consegue elevar o executável a partir de um terminal comum (erro 740). Lá, use `npm run dev:admin` (abre um terminal elevado).
    let windows = std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows");
    let release = std::env::var("PROFILE").as_deref() == Ok("release");
    if windows && release {
        let windows_attrs = tauri_build::WindowsAttributes::new().app_manifest(ADMIN_MANIFEST);
        tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows_attrs)).expect("falha ao preparar o aplicativo");
    } else {
        tauri_build::build();
    }
}
