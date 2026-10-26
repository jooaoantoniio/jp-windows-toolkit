//! D2 — Rufus: localiza o Rufus, confere a assinatura digital e o abre. O app NÃO grava pendrives.
//!
//! - O Rufus é procurado só em locais fixos (pacote do winget, a pasta de downloads do app e a pasta
//!   Downloads do usuário); a interface não envia caminho nenhum.
//! - Antes de abrir, o arquivo precisa ter assinatura digital VÁLIDA de "Akeo Consulting" (o autor do
//!   Rufus). Um arquivo com outro nome, sem assinatura ou adulterado nunca é aberto.
//! - Escolher o pendrive e gravar é feito pelo técnico, dentro do próprio Rufus: o app nunca escolhe,
//!   formata ou grava dispositivos.
//! - Para instalar o Rufus (quando não existe), a interface usa o mesmo caminho do D1 (winget).

use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::AppHandle;

const SIGNER: &str = "Akeo Consulting";
const TIMEOUT: Duration = Duration::from_secs(60);

/// Script fixo. O arquivo chega pela variável de ambiente `JP_FILE` (nunca interpolado no texto).
const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
$f = $env:JP_FILE
$sig = Get-AuthenticodeSignature -LiteralPath $f
$subject = $null
if ($sig.SignerCertificate) { $subject = [string]$sig.SignerCertificate.Subject }
$ver = (Get-Item -LiteralPath $f).VersionInfo.FileVersion
ConvertTo-Json -InputObject ([pscustomobject]@{ status = [string]$sig.Status; subject = $subject; version = $ver }) -Compress
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
"#;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RufusCheck {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    /// "winget" | "app-downloads" | "downloads"
    pub location: Option<&'static str>,
    /// Assinatura digital válida do autor do Rufus.
    pub trusted: bool,
    /// Por que o arquivo encontrado não é confiável (quando `trusted` é falso).
    pub reason: Option<String>,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// `rufus*.exe` de uma pasta, do nome mais "novo" para o mais antigo (rufus-4.15.exe antes de rufus-4.9.exe).
fn rufus_exes(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut found: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe"))
                && p.file_name().is_some_and(|n| n.to_string_lossy().to_ascii_lowercase().starts_with("rufus"))
        })
        .collect();
    found.sort_by(|a, b| version_key(b).cmp(&version_key(a)).then_with(|| b.cmp(a)));
    found
}

/// Números do nome do arquivo ("rufus-4.15p.exe" → [4, 15]) para ordenar por versão e não por texto.
fn version_key(p: &Path) -> Vec<u32> {
    let name = p.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    name.split(|c: char| !c.is_ascii_digit()).filter(|s| !s.is_empty()).filter_map(|s| s.parse().ok()).collect()
}

/// Locais fixos, em ordem de preferência. Nada vem da interface.
pub(crate) fn candidates(local_app_data: &Path, user_profile: &Path) -> Vec<(PathBuf, &'static str)> {
    let winget = local_app_data.join("Microsoft").join("WinGet");
    let mut out: Vec<(PathBuf, &'static str)> = Vec::new();
    out.extend(rufus_exes(&winget.join("Links")).into_iter().map(|p| (p, "winget")));
    if let Ok(pkgs) = std::fs::read_dir(winget.join("Packages")) {
        let mut dirs: Vec<PathBuf> = pkgs.flatten().map(|e| e.path()).filter(|p| p.is_dir() && p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("Rufus.Rufus_"))).collect();
        dirs.sort();
        for d in dirs {
            out.extend(rufus_exes(&d).into_iter().map(|p| (p, "winget")));
        }
    }
    let downloads = user_profile.join("Downloads");
    out.extend(rufus_exes(&downloads.join("JP Windows Toolkit")).into_iter().map(|p| (p, "app-downloads")));
    out.extend(rufus_exes(&downloads).into_iter().map(|p| (p, "downloads")));
    out
}

fn env_dir(name: &str) -> Result<PathBuf, OpError> {
    std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from).ok_or_else(|| op_error("READ_FAILED", "Não foi possível localizar as pastas do usuário.", false))
}

/// Resultado da conferência de assinatura de um arquivo.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Verdict {
    pub trusted: bool,
    pub version: Option<String>,
    pub reason: Option<String>,
}

/// Interpreta a resposta do script: só "Valid" com o assinante esperado é confiável.
pub(crate) fn judge(json: &str) -> Verdict {
    let Ok(v) = serde_json::from_str::<Value>(json.trim().trim_start_matches('\u{feff}')) else {
        return Verdict { trusted: false, version: None, reason: Some("Não foi possível conferir a assinatura do arquivo.".into()) };
    };
    let version = v["version"].as_str().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let status = v["status"].as_str().unwrap_or("");
    if status != "Valid" {
        return Verdict { trusted: false, version, reason: Some(format!("A assinatura digital do arquivo não é válida (situação: {status}).")) };
    }
    if !v["subject"].as_str().is_some_and(|s| crate::ps::subject_has_signer(s, SIGNER)) {
        return Verdict { trusted: false, version, reason: Some(format!("O arquivo não foi assinado por \"{SIGNER}\", o autor do Rufus.")) };
    }
    Verdict { trusted: true, version, reason: None }
}

fn verify(path: &Path) -> Verdict {
    let file = path.to_string_lossy().into_owned();
    match crate::ps::run_powershell(SCRIPT, TIMEOUT, &[("JP_FILE", file.as_str())]) {
        Ok(out) => judge(&out),
        Err(e) => Verdict { trusted: false, version: None, reason: Some(e.message) },
    }
}

/// Primeiro candidato com assinatura confiável; se nenhum for confiável, devolve o primeiro com o motivo.
fn locate() -> Result<RufusCheck, OpError> {
    let list = candidates(&env_dir("LOCALAPPDATA")?, &env_dir("USERPROFILE")?);
    let mut first_untrusted: Option<RufusCheck> = None;
    for (path, location) in list {
        let v = verify(&path);
        let check = RufusCheck { found: true, path: Some(path.to_string_lossy().into_owned()), version: v.version, location: Some(location), trusted: v.trusted, reason: v.reason };
        if v.trusted {
            return Ok(check);
        }
        first_untrusted.get_or_insert(check);
    }
    Ok(first_untrusted.unwrap_or(RufusCheck { found: false, path: None, version: None, location: None, trusted: false, reason: None }))
}

/// Procura o Rufus nos locais fixos e confere a assinatura (somente leitura).
#[tauri::command]
pub async fn check_rufus() -> Result<RufusCheck, OpError> {
    tauri::async_runtime::spawn_blocking(locate)
        .await
        .map_err(|e| op_error("READ_FAILED", format!("Falha ao procurar o Rufus: {e}"), false))?
}

/// Abre o Rufus (só com assinatura válida do autor). O pendrive é escolhido pelo técnico dentro do Rufus.
#[tauri::command]
pub async fn launch_rufus(app: AppHandle) -> Result<RufusCheck, OpError> {
    let check = tauri::async_runtime::spawn_blocking(locate).await.map_err(|e| op_error("READ_FAILED", format!("Falha ao procurar o Rufus: {e}"), false))??;
    let Some(path) = check.path.clone().filter(|_| check.found) else {
        return Err(op_error("NOT_FOUND", "O Rufus não foi encontrado. Instale-o pelo botão \"Instalar o Rufus\" ou baixe na página oficial.", true));
    };
    if !check.trusted {
        return Err(op_error("UNTRUSTED", check.reason.clone().unwrap_or_else(|| "A assinatura do Rufus não pôde ser confirmada.".into()) + " Por segurança, o arquivo não foi aberto.", false));
    }
    let exe = PathBuf::from(&path);
    let mut cmd = std::process::Command::new(&exe);
    if let Some(dir) = exe.parent() {
        cmd.current_dir(dir);
    }
    cmd.spawn().map_err(|e| op_error("LAUNCH_FAILED", format!("Não foi possível abrir o Rufus: {e}"), true))?;
    let _ = emit_log(&app, LogLevel::Info, format!("[D2] Rufus aberto ({}). A escolha do pendrive é feita dentro do Rufus.", check.version.as_deref().unwrap_or("versão não informada")), Some("rufus"));
    Ok(check)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("jp-rufus-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn ordem_de_busca_e_versao_mais_nova_primeiro() {
        let root = tmp("ordem");
        let (local, profile) = (root.join("local"), root.join("profile"));
        let dl = profile.join("Downloads");
        fs::create_dir_all(dl.join("JP Windows Toolkit")).unwrap();
        fs::create_dir_all(local.join("Microsoft").join("WinGet").join("Packages").join("Rufus.Rufus_x")).unwrap();
        fs::write(local.join("Microsoft").join("WinGet").join("Packages").join("Rufus.Rufus_x").join("rufus.exe"), b"x").unwrap();
        fs::write(dl.join("rufus-4.9.exe"), b"x").unwrap();
        fs::write(dl.join("rufus-4.15.exe"), b"x").unwrap();
        fs::write(dl.join("JP Windows Toolkit").join("rufus-4.1.exe"), b"x").unwrap();
        fs::write(dl.join("outro.exe"), b"x").unwrap();
        fs::write(dl.join("rufus-notas.txt"), b"x").unwrap();
        let names: Vec<(String, &str)> = candidates(&local, &profile).into_iter().map(|(p, l)| (p.file_name().unwrap().to_string_lossy().into_owned(), l)).collect();
        assert_eq!(names, vec![("rufus.exe".into(), "winget"), ("rufus-4.1.exe".into(), "app-downloads"), ("rufus-4.15.exe".into(), "downloads"), ("rufus-4.9.exe".into(), "downloads")]);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn sem_pastas_nao_ha_candidatos() {
        let root = tmp("vazio");
        assert!(candidates(&root.join("a"), &root.join("b")).is_empty());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn so_assinatura_valida_do_autor_e_confiavel() {
        let ok = r#"{"status":"Valid","subject":"CN=Akeo Consulting, O=Akeo Consulting, S=Donegal, C=IE","version":"4.15.2300"}"#;
        let v = judge(ok);
        assert!(v.trusted && v.version.as_deref() == Some("4.15.2300") && v.reason.is_none());
        for json in [
            r#"{"status":"NotSigned","subject":null,"version":"4.15"}"#,
            r#"{"status":"HashMismatch","subject":"CN=Akeo Consulting","version":"4.15"}"#,
            r#"{"status":"Valid","subject":"CN=Outra Empresa","version":"4.15"}"#,
            r#"{"status":"Valid","subject":"CN=Akeo Consulting Evil","version":"4.15"}"#,
            r#"{"status":"Valid","subject":null,"version":null}"#,
            "não é json",
        ] {
            let v = judge(json);
            assert!(!v.trusted && v.reason.is_some(), "{json}");
        }
    }

    #[test]
    fn script_e_fixo_e_so_le() {
        assert!(SCRIPT.contains("$env:JP_FILE"));
        for bad in ["Start-Process", "Invoke-Expression", "Invoke-WebRequest", "Remove-Item", "Set-", "New-Item", "Out-File", "& $"] {
            assert!(!SCRIPT.contains(bad), "script contém {bad}");
        }
    }

    #[test]
    fn o_app_nunca_grava_nem_formata_dispositivos() {
        let fonte = include_str!("mod.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        for bad in ["Format-Volume", "diskpart", "Clear-Disk", "DeviceIoControl", "CreateFile", "\\\\.\\PhysicalDrive", "fs::write", "remove_file"] {
            assert!(!codigo.contains(bad), "código contém {bad}");
        }
        assert_eq!(codigo.matches("Command::new").count(), 1, "só abre o Rufus");
        assert!(codigo.contains("if !check.trusted"), "só abre com assinatura confiável");
    }

    /// Procura o Rufus de verdade neste computador (somente leitura): `cargo test --lib localiza_rufus_real -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn localiza_rufus_real() {
        let c = locate().unwrap();
        println!("{c:#?}");
    }
}
