//! D1 — Pack Apps: instala programas comuns pelo `winget` (gerenciador de pacotes da Microsoft).
//!
//! Segurança:
//! - a interface envia só `id`s de uma lista fixa de programas (os 4 do D1, o Rufus do D2 e o CPU-Z e o HWMonitor do D4 e D5); cada um tem um identificador de
//!   pacote do winget fixo aqui (nada vindo da interface entra na linha de comando);
//! - o winget baixa o instalador do fabricante e confere o hash dele antes de executar;
//! - exige administrador, um programa por vez, com cancelamento entre um e outro;
//! - nenhum shell é usado: o `winget.exe` é chamado diretamente, com argumentos separados.
//!
//! Alternativa ao winget (só para o CCleaner): quando o catálogo do winget está com o hash antigo do
//! instalador, o winget recusa a instalação. Nesse caso o técnico pode baixar o instalador OFICIAL direto do
//! fabricante: o app confere a assinatura digital (só mantém o arquivo se for válida do fabricante) e só
//! executa o instalador se o técnico pedir e a assinatura continuar válida. A lista é fixa e a interface
//! só envia o `id` do programa.

use crate::drivers::OpError;
use crate::installer_download::{self, DownloadState, Downloaded, Spec};
use crate::logging::{emit_log, LogLevel};
use serde::Serialize;
use std::io::Read;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const OPERATION: &str = "pack-apps";
const TIMEOUT_PER_APP: Duration = Duration::from_secs(20 * 60);
const MAX_MESSAGE: usize = 300;
/// `APPINSTALLER_CLI_ERROR_PACKAGE_ALREADY_INSTALLED` (0x8A150061) como inteiro de 32 bits com sinal.
const ALREADY_INSTALLED_CODE: i32 = -1_978_335_135;
/// `APPINSTALLER_CLI_ERROR_INSTALLER_HASH_MISMATCH` (0x8A150011): o instalador baixado não bate com o hash do catálogo.
const HASH_MISMATCH_CODE: i32 = -1_978_335_215;

/// Programa do catálogo (`src/data/appCatalog.ts`) → pacote do winget. Igual a `WINGET_PACKAGES` em `src/data/packApps.ts`.
pub(crate) const PACKAGES: [(&str, &str); 7] = [
    ("chrome", "Google.Chrome"),
    ("firefox", "Mozilla.Firefox"),
    ("foxit", "Foxit.FoxitReader"),
    ("ccleaner", "Piriform.CCleaner"),
    // D2 — o Rufus (autor: Pete Batard / Akeo); instalado só quando o técnico pede, na tela do D2.
    ("rufus", "Rufus.Rufus"),
    // D4 e D5 — programas da CPUID, instalados só quando o técnico pede, nas telas deles.
    ("cpuz", "CPUID.CPU-Z"),
    ("hwmonitor", "CPUID.HWMonitor"),
];

/// Impede duas instalações simultâneas e guarda o pedido de cancelamento.
#[derive(Default)]
pub struct PackState {
    running: AtomicBool,
    cancel: AtomicBool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppResult {
    pub id: &'static str,
    /// "installed" | "already-installed" | "failed" | "cancelled" | "skipped"
    pub status: &'static str,
    pub exit_code: Option<i32>,
    /// Mensagem curta do winget (texto limpo), quando houve falha.
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackResult {
    pub finished_at_ms: u64,
    pub cancelled: bool,
    pub apps: Vec<AppResult>,
}

fn op_error(code: &'static str, message: impl Into<String>, recoverable: bool) -> OpError {
    OpError { code, message: message.into(), recoverable }
}

/// Assinantes aceitos do CCleaner (nome exato do certificado): a dona atual e o nome antigo.
const CCLEANER_SIGNERS: [&str; 2] = ["Gen Digital Inc.", "Piriform Software Ltd"];

/// Instalador completo oficial do CCleaner (cerca de 85 MB), baixado do site do fabricante.
const CCLEANER_INSTALLER: Spec = Spec {
    url: "https://download.ccleaner.com/ccsetup.exe",
    signers: &CCLEANER_SIGNERS,
    final_name: "ccsetup.exe",
    temp_name: "ccsetup.download.exe",
    min_bytes: 5_000_000,
    max_bytes: 500_000_000,
    timeout: Duration::from_secs(15 * 60),
};

/// Instalador oficial alternativo de um programa da lista fixa; `None` para os demais.
pub(crate) fn installer_for(id: &str) -> Option<&'static Spec> {
    match id {
        "ccleaner" => Some(&CCLEANER_INSTALLER),
        _ => None,
    }
}

fn spec_or_error(id: &str) -> Result<&'static Spec, OpError> {
    installer_for(id).ok_or_else(|| op_error("INVALID_REQUEST", format!("Este programa não tem instalador oficial alternativo: {id}"), false))
}

/// Baixa o instalador oficial do programa (só CCleaner) e confere a assinatura. Um download por vez.
#[tauri::command]
pub async fn download_pack_installer(app: AppHandle, state: tauri::State<'_, DownloadState>, id: String) -> Result<Downloaded, OpError> {
    let spec = spec_or_error(&id)?;
    if state.running.swap(true, Ordering::SeqCst) {
        return Err(op_error("BUSY", "Já existe um download em andamento.", true));
    }
    let _ = emit_log(&app, LogLevel::Info, format!("[D1] Baixando o instalador oficial de {id} (download.ccleaner.com)…"), Some(OPERATION));
    let result = tauri::async_runtime::spawn_blocking(move || installer_download::download(spec)).await;
    app.state::<DownloadState>().running.store(false, Ordering::SeqCst);
    let result = result.map_err(|e| op_error("FAILED", format!("Falha ao baixar o instalador: {e}"), true))?;
    match &result {
        Ok(d) => {
            let _ = emit_log(&app, LogLevel::Success, format!("[D1] Instalador de {id} baixado e assinatura válida ({}). Salvo em: {}", d.signer, d.path), Some(OPERATION));
        }
        Err(e) => {
            let _ = emit_log(&app, LogLevel::Error, format!("[D1] {}", e.message), Some(OPERATION));
        }
    }
    result
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstallerStarted {
    pub started: bool,
    pub path: String,
}

/// Executa o instalador baixado (janela do próprio instalador), só depois de reconferir a assinatura.
#[tauri::command]
pub async fn run_pack_installer(app: AppHandle, id: String) -> Result<InstallerStarted, OpError> {
    let spec = spec_or_error(&id)?;
    let path = installer_download::target_folder()?.join(spec.final_name);
    if !path.is_file() {
        return Err(op_error("NOT_FOUND", "O instalador ainda não foi baixado. Use \"Baixar instalador oficial\" primeiro.", true));
    }
    let verify_path = path.clone();
    let verdict = tauri::async_runtime::spawn_blocking(move || crate::ps::verify_signature(&verify_path, spec.signers))
        .await
        .map_err(|e| op_error("READ_FAILED", format!("Falha ao conferir a assinatura: {e}"), false))?;
    if !verdict.trusted {
        return Err(op_error("UNTRUSTED", verdict.reason.unwrap_or_else(|| "A assinatura do instalador não pôde ser confirmada.".into()) + " Por segurança, o instalador não foi executado.", false));
    }
    std::process::Command::new(&path).spawn().map_err(|e| op_error("LAUNCH_FAILED", format!("Não foi possível abrir o instalador: {e}"), true))?;
    let _ = emit_log(&app, LogLevel::Info, format!("[D1] Instalador de {id} aberto (assinatura conferida). Conclua a instalação na janela dele e use \"Verificar instalados\"."), Some(OPERATION));
    Ok(InstallerStarted { started: true, path: path.to_string_lossy().into_owned() })
}

/// Mantém só ids da lista fixa, sem repetição e na ordem fixa. Qualquer id desconhecido recusa o pedido.
pub(crate) fn normalize_ids(requested: &[String]) -> Result<Vec<(&'static str, &'static str)>, String> {
    if let Some(bad) = requested.iter().find(|r| !PACKAGES.iter().any(|(id, _)| id == r)) {
        return Err(format!("Programa desconhecido: {bad}"));
    }
    let list: Vec<_> = PACKAGES.iter().copied().filter(|(id, _)| requested.iter().any(|r| r == id)).collect();
    if list.is_empty() {
        return Err("Nenhum programa foi selecionado.".into());
    }
    Ok(list)
}

/// Argumentos fixos da instalação: só o pacote muda, e ele vem da tabela fixa.
pub(crate) fn install_args(winget_id: &str) -> Vec<String> {
    ["install", "--id", winget_id, "-e", "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"]
        .iter()
        .map(|s| s.to_string())
        .collect()
}

/// Argumentos fixos para atualizar o catálogo do winget (sem nenhum dado externo).
pub(crate) fn source_update_args() -> Vec<String> {
    ["source", "update", "--disable-interactivity"].iter().map(|s| s.to_string()).collect()
}

/// Mensagem em português para falhas conhecidas; as demais usam o texto do próprio winget.
pub(crate) fn friendly_message(code: Option<i32>, raw: String) -> String {
    match code {
        Some(HASH_MISMATCH_CODE) => "O winget recusou o instalador: o arquivo atual do fabricante não confere com o hash do catálogo (o fabricante atualizou o instalador e o catálogo ainda não). Por segurança o app não ignora essa verificação. Tente de novo mais tarde ou baixe o instalador na página oficial do fabricante.".into(),
        _ => raw,
    }
}

/// Texto legível da saída do winget: sem barras de progresso, caracteres de controle e linhas vazias; limitado.
pub(crate) fn clean_output(raw: &str) -> String {
    let lines: Vec<String> = raw
        .lines()
        .map(|l| l.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string())
        .filter(|l| !l.is_empty() && !l.chars().all(|c| "-\\|/█▒░ ".contains(c)) && !l.contains('█') && !l.contains('▒') && !l.contains("MB /"))
        .collect();
    // O motivo costuma estar nas últimas linhas.
    let tail = lines.iter().rev().take(3).rev().cloned().collect::<Vec<_>>().join(" ");
    tail.chars().take(MAX_MESSAGE).collect()
}

fn status_of(exit_code: Option<i32>) -> &'static str {
    match exit_code {
        Some(0) => "installed",
        Some(ALREADY_INSTALLED_CODE) => "already-installed",
        _ => "failed",
    }
}

fn winget_path() -> Result<PathBuf, OpError> {
    let local = std::env::var_os("LOCALAPPDATA").filter(|v| !v.is_empty()).ok_or_else(|| op_error("READ_FAILED", "Não foi possível localizar a pasta do usuário.", false))?;
    let path = PathBuf::from(local).join("Microsoft").join("WindowsApps").join("winget.exe");
    if path.exists() {
        Ok(path)
    } else {
        Err(op_error(
            "WINGET_MISSING",
            "O winget (Instalador de Aplicativo da Microsoft) não foi encontrado neste Windows. Instale ou atualize o \"Instalador de Aplicativo\" pela Microsoft Store e tente novamente.",
            false,
        ))
    }
}

fn run_winget(winget: &PathBuf, args: &[String], cancel: &AtomicBool) -> (Option<i32>, String, bool) {
    use std::process::{Command, Stdio};
    let mut cmd = Command::new(winget);
    cmd.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let spawned = cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn();
    let mut child = match spawned {
        Ok(c) => c,
        Err(e) => return (None, format!("Não foi possível iniciar o winget: {e}"), false),
    };
    let read = |s: Option<Box<dyn Read + Send>>| {
        std::thread::spawn(move || {
            let mut b = Vec::new();
            if let Some(mut s) = s {
                let _ = s.read_to_end(&mut b);
            }
            b
        })
    };
    let out_t = read(child.stdout.take().map(|s| Box::new(s) as Box<dyn Read + Send>));
    let err_t = read(child.stderr.take().map(|s| Box::new(s) as Box<dyn Read + Send>));
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) if started.elapsed() > TIMEOUT_PER_APP => {
                let _ = child.kill();
                let _ = child.wait();
                return (None, "A instalação demorou demais e foi interrompida.".into(), false);
            }
            Ok(None) if cancel.load(Ordering::Relaxed) => {
                // Cancelar no meio de uma instalação em andamento seria inseguro: espera terminar.
                std::thread::sleep(Duration::from_millis(500));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(300)),
            Err(e) => return (None, format!("Falha ao aguardar o winget: {e}"), false),
        }
    };
    let out = String::from_utf8_lossy(&out_t.join().unwrap_or_default()).into_owned();
    let err = String::from_utf8_lossy(&err_t.join().unwrap_or_default()).into_owned();
    (status.code(), clean_output(&format!("{out}\n{err}")), true)
}

fn install(app: &AppHandle, list: &[(&'static str, &'static str)], cancel: &AtomicBool) -> Result<PackResult, OpError> {
    let winget = winget_path()?;
    // Atualiza o catálogo antes (melhor esforço): evita recusar por hash antigo quando o catálogo já foi corrigido.
    let _ = run_winget(&winget, &source_update_args(), cancel);
    let mut apps = Vec::new();
    for &(id, winget_id) in list {
        if cancel.load(Ordering::Relaxed) {
            apps.push(AppResult { id, status: "cancelled", exit_code: None, message: String::new() });
            continue;
        }
        let _ = emit_log(app, LogLevel::Info, format!("[D1] Instalando {id} pelo winget ({winget_id})…"), Some(OPERATION));
        let (code, raw_message, started) = run_winget(&winget, &install_args(winget_id), cancel);
        let message = friendly_message(code, raw_message);
        let status = if started { status_of(code) } else { "failed" };
        let level = match status {
            "installed" => LogLevel::Success,
            "already-installed" => LogLevel::Info,
            _ => LogLevel::Error,
        };
        let detail = if status == "failed" && !message.is_empty() { format!(" {message}") } else { String::new() };
        let _ = emit_log(app, level, format!("[D1] {id}: {status}{}{detail}", code.map(|c| format!(" (código {c})")).unwrap_or_default()), Some(OPERATION));
        apps.push(AppResult { id, status, exit_code: code, message: if status == "failed" { message } else { String::new() } });
    }
    Ok(PackResult {
        finished_at_ms: SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
        cancelled: cancel.load(Ordering::Relaxed),
        apps,
    })
}

/// Instala os programas escolhidos pelo winget (exige administrador). Um pacote por vez.
#[tauri::command]
pub async fn install_pack(app: AppHandle, state: tauri::State<'_, PackState>, ids: Vec<String>) -> Result<PackResult, OpError> {
    let list = normalize_ids(&ids).map_err(|m| op_error("INVALID_REQUEST", m, false))?;
    if crate::system::identity::read_privileges().map(|p| !p.is_elevated).unwrap_or(false) {
        return Err(op_error("ELEVATION_REQUIRED", "A instalação exige administrador. Abra o app como administrador e tente novamente.", false));
    }
    if state.running.swap(true, Ordering::SeqCst) {
        return Err(op_error("BUSY", "Já existe uma instalação em andamento.", true));
    }
    state.cancel.store(false, Ordering::SeqCst);
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = handle.state::<PackState>();
        install(&handle, &list, &state.cancel)
    })
    .await;
    state.running.store(false, Ordering::SeqCst);
    result.map_err(|e| op_error("FAILED", format!("Falha ao executar a instalação: {e}"), true))?
}

/// Pede o cancelamento: a instalação em andamento termina e os próximos programas não são instalados.
#[tauri::command]
pub fn cancel_pack_install(state: tauri::State<'_, PackState>) {
    state.cancel.store(true, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_sao_validados_contra_a_lista_fixa() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert!(normalize_ids(&s(&["notepad"])).is_err());
        assert!(normalize_ids(&s(&["chrome", "Google.Chrome --source evil"])).is_err());
        assert!(normalize_ids(&[]).is_err());
        let r = normalize_ids(&s(&["ccleaner", "chrome", "chrome"])).unwrap();
        assert_eq!(r, vec![("chrome", "Google.Chrome"), ("ccleaner", "Piriform.CCleaner")]);
    }

    #[test]
    fn argumentos_sao_fixos_e_so_o_pacote_muda() {
        let a = install_args("Google.Chrome");
        assert_eq!(a[..3], ["install", "--id", "Google.Chrome"]);
        for flag in ["-e", "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"] {
            assert!(a.iter().any(|x| x == flag), "falta {flag}");
        }
        for bad in ["--source", "--custom", "--override", "--location", "--force", "--ignore-security-hash", "--uninstall"] {
            assert!(!a.iter().any(|x| x.contains(bad)), "argumento proibido {bad}");
        }
    }

    #[test]
    fn pacotes_sao_identificadores_do_winget_sem_espacos() {
        for (id, w) in PACKAGES {
            assert!(id.chars().all(|c| c.is_ascii_lowercase()), "{id}");
            assert!(w.contains('.') && w.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-'), "{w}");
        }
    }

    #[test]
    fn hash_diferente_tem_mensagem_clara_e_nunca_e_ignorado() {
        let m = friendly_message(Some(0x8A15_0011_u32 as i32), "texto do winget".into());
        assert!(m.contains("hash") && m.contains("não ignora") && !m.contains("texto do winget"));
        assert_eq!(friendly_message(Some(1), "texto do winget".into()), "texto do winget");
        assert_eq!(status_of(Some(0x8A15_0011_u32 as i32)), "failed");
        assert_eq!(source_update_args(), ["source", "update", "--disable-interactivity"]);
    }

    #[test]
    fn codigos_de_saida() {
        assert_eq!(status_of(Some(0)), "installed");
        assert_eq!(status_of(Some(0x8A15_0061_u32 as i32)), "already-installed");
        assert_eq!(status_of(Some(1)), "failed");
        assert_eq!(status_of(None), "failed");
    }

    #[test]
    fn saida_do_winget_e_limpa() {
        let raw = "  ██████▒▒▒▒  45%\r\n-\r\n\\\r\nEncontrado Google Chrome [Google.Chrome]\r\nFalha ao instalar.\r\n\u{0}O instalador retornou o código 1603.\r\n";
        let out = clean_output(raw);
        assert!(out.contains("Falha ao instalar.") && out.contains("1603") && !out.contains('█'));
        assert!(clean_output(&"x".repeat(5000)).chars().count() <= MAX_MESSAGE);
        assert_eq!(clean_output(""), "");
    }

    #[test]
    fn o_codigo_nao_usa_shell_nem_download_proprio() {
        let fonte = include_str!("mod.rs");
        let codigo: String = fonte.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        for bad in ["cmd.exe", "powershell", "Invoke-", "DownloadString", "http://", ".arg(format!", "sh -c"] {
            assert!(!codigo.contains(bad), "código contém {bad}");
        }
        // O único endereço do módulo é o do instalador oficial do fabricante (o download é feito por `installer_download`).
        assert_eq!(codigo.matches("https://").count(), 1);
        assert!(codigo.contains("\"https://download.ccleaner.com/ccsetup.exe\""));
        // Duas chamadas de processo: o winget e o instalador oficial já conferido.
        assert_eq!(codigo.matches("Command::new").count(), 2);
        assert!(codigo.contains("if !verdict.trusted"), "o instalador só roda com assinatura confiável");
    }

    #[test]
    fn instalador_alternativo_so_existe_para_o_ccleaner_e_e_oficial() {
        assert!(installer_for("ccleaner").is_some());
        for id in ["chrome", "firefox", "foxit", "rufus", "notepad", "", "../ccleaner"] {
            assert!(installer_for(id).is_none(), "{id}");
        }
        let spec = installer_for("ccleaner").unwrap();
        assert!(spec.url.starts_with("https://download.ccleaner.com/"));
        assert_eq!(spec.signers, ["Gen Digital Inc.", "Piriform Software Ltd"]);
        assert_eq!(spec.final_name, "ccsetup.exe");
        assert!(spec_or_error("malware").is_err());
    }

    /// Download REAL do instalador (usa a internet, ~85 MB, grava em Downloads\JP Windows Toolkit; apaga no fim):
    /// `cargo test --lib ccleaner_download_real -- --ignored --nocapture`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn ccleaner_download_real() {
        let d = installer_download::download(installer_for("ccleaner").unwrap()).expect("o download oficial deve funcionar e a assinatura deve ser válida");
        println!("{d:#?}");
        let path = std::path::PathBuf::from(&d.path);
        assert!(path.is_file() && path.metadata().unwrap().len() == d.bytes);
        let _ = std::fs::remove_file(&path);
    }
}
