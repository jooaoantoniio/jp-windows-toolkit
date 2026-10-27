//! D4 (CPU-Z), D5 (HWMonitor) e D7 (EasyBCD): localiza o programa, confere a assinatura digital e o abre.
//! O app só abre o programa: as informações e as alterações ficam por conta do próprio programa.
//!
//! - O programa é procurado só em locais fixos (pastas de instalação padrão, Downloads\JP Windows Toolkit e
//!   Downloads); a interface envia apenas o `id` de uma lista fixa, nunca caminho nem argumentos.
//! - Antes de abrir, o arquivo precisa ter assinatura digital VÁLIDA do fabricante. Um arquivo sem assinatura,
//!   adulterado ou de outro nome nunca é aberto.
//! - Para instalar (CPU-Z e HWMonitor), a interface usa o mesmo caminho do D1 (winget); o EasyBCD não está no
//!   winget e é instalado pelo técnico a partir da página oficial.

use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

/// Pastas conhecidas do usuário e do sistema (injetadas para permitir testes).
pub(crate) struct Roots {
    pub program_files: Option<PathBuf>,
    pub program_files_x86: Option<PathBuf>,
    pub user_profile: Option<PathBuf>,
}

impl Roots {
    fn from_env() -> Roots {
        let dir = |n: &str| std::env::var_os(n).filter(|v| !v.is_empty()).map(PathBuf::from);
        Roots { program_files: dir("ProgramFiles"), program_files_x86: dir("ProgramFiles(x86)"), user_profile: dir("USERPROFILE") }
    }
}

/// Um programa da lista fixa.
pub(crate) struct AppSpec {
    pub id: &'static str,
    /// Nome do programa nas mensagens.
    pub name: &'static str,
    /// Assinantes aceitos (nome exato do certificado).
    pub signers: &'static [&'static str],
    /// Subpastas (dentro de Program Files e Program Files (x86)) onde o instalador padrão coloca o programa.
    pub install_dirs: &'static [&'static str],
    /// Reconhece o executável do PROGRAMA pelo nome do arquivo (minúsculo); instaladores não devem passar.
    pub is_app: fn(&str) -> bool,
}

fn is_cpuz(n: &str) -> bool {
    n.ends_with(".exe") && n.starts_with("cpuz")
}

/// `hwmonitor.exe` / `hwmonitor_x64.exe` são o programa; `hwmonitor_1.68.exe` é o instalador.
fn is_hwmonitor(n: &str) -> bool {
    n.ends_with(".exe") && n.starts_with("hwmonitor") && !n.strip_prefix("hwmonitor_").is_some_and(|r| r.chars().next().is_some_and(|c| c.is_ascii_digit()))
}

fn is_easybcd(n: &str) -> bool {
    n == "easybcd.exe"
}

pub(crate) const SPECS: [AppSpec; 3] = [
    AppSpec { id: "cpuz", name: "CPU-Z", signers: &["CPUID"], install_dirs: &["CPUID\\CPU-Z"], is_app: is_cpuz },
    AppSpec { id: "hwmonitor", name: "HWMonitor", signers: &["CPUID"], install_dirs: &["CPUID\\HWMonitor"], is_app: is_hwmonitor },
    // O EasyBCD não está no winget; o nome do assinante é o publicado pela NeoSmart (variações do nome da empresa).
    AppSpec { id: "easybcd", name: "EasyBCD", signers: &["NeoSmart Technologies", "NeoSmart Technologies LLC", "NeoSmart Technologies Inc."], install_dirs: &["NeoSmart Technologies\\EasyBCD"], is_app: is_easybcd },
];

pub(crate) fn spec_for(id: &str) -> Option<&'static AppSpec> {
    SPECS.iter().find(|s| s.id == id)
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppCheck {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    /// "program-files" | "app-downloads" | "downloads"
    pub location: Option<&'static str>,
    /// Assinatura digital válida do fabricante.
    pub trusted: bool,
    /// Por que o arquivo encontrado não é confiável (quando `trusted` é falso).
    pub reason: Option<String>,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Executáveis do programa em uma pasta (só o nível dela), da versão mais nova para a mais antiga.
fn exes_in(dir: &Path, is_app: fn(&str) -> bool) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut found: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.file_name().is_some_and(|n| is_app(&n.to_string_lossy().to_ascii_lowercase())))
        .collect();
    found.sort_by(|a, b| crate::rufus::version_key(b).cmp(&crate::rufus::version_key(a)).then_with(|| b.cmp(a)));
    found
}

/// Locais fixos, em ordem de preferência: instalação padrão, Downloads do app e Downloads do usuário.
pub(crate) fn candidates(spec: &AppSpec, roots: &Roots) -> Vec<(PathBuf, &'static str)> {
    let mut out: Vec<(PathBuf, &'static str)> = Vec::new();
    for root in [roots.program_files.as_deref(), roots.program_files_x86.as_deref()].into_iter().flatten() {
        for sub in spec.install_dirs {
            out.extend(exes_in(&root.join(sub), spec.is_app).into_iter().map(|p| (p, "program-files")));
        }
    }
    if let Some(profile) = roots.user_profile.as_deref() {
        let downloads = profile.join("Downloads");
        out.extend(exes_in(&downloads.join("JP Windows Toolkit"), spec.is_app).into_iter().map(|p| (p, "app-downloads")));
        out.extend(exes_in(&downloads, spec.is_app).into_iter().map(|p| (p, "downloads")));
    }
    out
}

/// Primeiro candidato com assinatura confiável; se nenhum for confiável, devolve o primeiro com o motivo.
fn locate(spec: &AppSpec, roots: &Roots) -> AppCheck {
    let mut first_untrusted: Option<AppCheck> = None;
    for (path, location) in candidates(spec, roots) {
        let v = crate::ps::verify_signature(&path, spec.signers);
        let check = AppCheck { found: true, path: Some(path.to_string_lossy().into_owned()), version: v.version, location: Some(location), trusted: v.trusted, reason: v.reason };
        if v.trusted {
            return check;
        }
        first_untrusted.get_or_insert(check);
    }
    first_untrusted.unwrap_or(AppCheck { found: false, path: None, version: None, location: None, trusted: false, reason: None })
}

fn spec_or_error(id: &str) -> Result<&'static AppSpec, OpError> {
    spec_for(id).ok_or_else(|| op_error("INVALID_REQUEST", format!("Programa desconhecido: {id}"), false))
}

/// Procura o programa nos locais fixos e confere a assinatura (somente leitura).
#[tauri::command]
pub async fn check_app(id: String) -> Result<AppCheck, OpError> {
    let spec = spec_or_error(&id)?;
    tauri::async_runtime::spawn_blocking(move || locate(spec, &Roots::from_env()))
        .await
        .map_err(|e| op_error("READ_FAILED", format!("Falha ao procurar {}: {e}", spec.name), false))
}

/// Abre o programa (só com assinatura válida do fabricante), sem argumentos.
#[tauri::command]
pub async fn launch_app(app: AppHandle, id: String) -> Result<AppCheck, OpError> {
    let spec = spec_or_error(&id)?;
    let check = tauri::async_runtime::spawn_blocking(move || locate(spec, &Roots::from_env()))
        .await
        .map_err(|e| op_error("READ_FAILED", format!("Falha ao procurar {}: {e}", spec.name), false))?;
    let Some(path) = check.path.clone().filter(|_| check.found) else {
        return Err(op_error("NOT_FOUND", format!("{} não foi encontrado neste computador.", spec.name), true));
    };
    if !check.trusted {
        return Err(op_error("UNTRUSTED", check.reason.clone().unwrap_or_else(|| "A assinatura digital não pôde ser confirmada.".into()) + " Por segurança, o arquivo não foi aberto.", false));
    }
    let exe = PathBuf::from(&path);
    let mut cmd = std::process::Command::new(&exe);
    if let Some(dir) = exe.parent() {
        cmd.current_dir(dir);
    }
    cmd.spawn().map_err(|e| op_error("LAUNCH_FAILED", format!("Não foi possível abrir {}: {e}", spec.name), true))?;
    let _ = emit_log(&app, LogLevel::Info, format!("[D] {} aberto ({}).", spec.name, check.version.as_deref().unwrap_or("versão não informada")), Some(spec.id));
    Ok(check)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("jp-appkit-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    fn names(list: Vec<(PathBuf, &'static str)>) -> Vec<(String, &'static str)> {
        list.into_iter().map(|(p, l)| (p.file_name().unwrap().to_string_lossy().into_owned(), l)).collect()
    }

    #[test]
    fn reconhece_o_programa_e_nao_o_instalador() {
        assert!(is_cpuz("cpuz.exe") && is_cpuz("cpuz_x64.exe") && !is_cpuz("cpu-z_3.01-en.exe") && !is_cpuz("cpuz.txt"));
        assert!(is_hwmonitor("hwmonitor.exe") && is_hwmonitor("hwmonitor_x64.exe"));
        assert!(!is_hwmonitor("hwmonitor_1.68.zip") && !is_hwmonitor("leiame.exe"));
        assert!(!is_hwmonitor("hwmonitor_1.68.exe"));
        assert!(is_easybcd("easybcd.exe") && !is_easybcd("easybcd_setup.exe") && !is_easybcd("outro.exe"));
    }

    #[test]
    fn procura_em_instalacao_padrao_depois_downloads() {
        let root = tmp("busca");
        let (pf, pf86, profile) = (root.join("pf"), root.join("pf86"), root.join("user"));
        let dl = profile.join("Downloads");
        fs::create_dir_all(pf.join("CPUID").join("CPU-Z")).unwrap();
        fs::create_dir_all(dl.join("JP Windows Toolkit")).unwrap();
        fs::write(pf.join("CPUID").join("CPU-Z").join("cpuz.exe"), b"x").unwrap();
        fs::write(dl.join("JP Windows Toolkit").join("cpuz_x64.exe"), b"x").unwrap();
        fs::write(dl.join("cpuz_x64.exe"), b"x").unwrap();
        fs::write(dl.join("cpu-z_3.01-en.exe"), b"x").unwrap();
        let roots = Roots { program_files: Some(pf), program_files_x86: Some(pf86), user_profile: Some(profile) };
        assert_eq!(names(candidates(spec_for("cpuz").unwrap(), &roots)), vec![("cpuz.exe".into(), "program-files"), ("cpuz_x64.exe".into(), "app-downloads"), ("cpuz_x64.exe".into(), "downloads")]);
        assert!(candidates(spec_for("easybcd").unwrap(), &roots).is_empty());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn sem_pastas_nao_ha_candidatos() {
        let roots = Roots { program_files: None, program_files_x86: None, user_profile: None };
        for s in &SPECS {
            assert!(candidates(s, &roots).is_empty());
        }
    }

    #[test]
    fn lista_fixa_de_programas_e_assinantes() {
        assert_eq!(SPECS.iter().map(|s| s.id).collect::<Vec<_>>(), ["cpuz", "hwmonitor", "easybcd"]);
        assert_eq!(spec_for("cpuz").unwrap().signers, ["CPUID"]);
        for id in ["", "rufus", "../cpuz", "CPUZ", "cmd"] {
            assert!(spec_for(id).is_none(), "{id}");
            assert!(spec_or_error(id).is_err());
        }
    }

    #[test]
    fn so_assinante_do_fabricante_e_confiavel() {
        let json = |s: &str| format!(r#"{{"status":"Valid","subject":"{s}","version":"3.01"}}"#);
        let cpuid = spec_for("cpuz").unwrap();
        assert!(crate::ps::judge_signature(&json("CN=CPUID, O=CPUID, S=Nord, C=FR"), cpuid.signers).trusted);
        assert!(!crate::ps::judge_signature(&json("CN=CPUID Evil"), cpuid.signers).trusted);
        assert!(!crate::ps::judge_signature(&json("CN=Fake CPUID"), cpuid.signers).trusted);
        assert!(!crate::ps::judge_signature(r#"{"status":"NotSigned","subject":null,"version":null}"#, cpuid.signers).trusted);
    }

    #[test]
    fn o_app_so_abre_o_programa_sem_argumentos() {
        let fonte = include_str!("mod.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        for bad in ["remove_file", "remove_dir", "fs::write", ".arg(", "powershell", "cmd.exe", "bcdedit", "bcdboot"] {
            assert!(!codigo.contains(bad), "código contém {bad}");
        }
        assert_eq!(codigo.matches("Command::new").count(), 1, "só abre o programa");
        assert!(codigo.contains("if !check.trusted"), "só abre com assinatura confiável");
    }

    /// Procura os programas de verdade neste computador (somente leitura): `cargo test --lib localiza_programas_reais -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn localiza_programas_reais() {
        for s in &SPECS {
            println!("{}: {:#?}", s.id, locate(s, &Roots::from_env()));
        }
    }
}
