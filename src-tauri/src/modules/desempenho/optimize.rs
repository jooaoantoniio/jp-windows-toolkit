//! F2/F3 — otimização por perfil (Equilibrado, Alto Desempenho) ou personalizada (passos escolhidos).
//!
//! Só passos SEGUROS, de uma lista fixa:
//! - ponto de restauração (se a Restauração do Sistema estiver desligada, avisa e segue);
//! - limpezas (as mesmas da C1: temporários, miniaturas, shaders, relatórios de erro, logs com mais de 30 dias);
//! - Lixeira SÓ com autorização explícita (`authorize_recycle`);
//! - plano de energia (o anterior vai para o histórico; Alto Desempenho só em computador sem bateria);
//! - TRIM em SSD (nunca desfragmentação em SSD); desfragmentação de HD só no modo personalizado;
//! - limpar o cache DNS;
//! - revisões (inicialização, segundo plano, espaço, processos pesados): só relatam, não alteram nada.
//! Nenhum passo mexe em Defender, Firewall, Windows Update, serviços, rede, áudio, impressão ou domínio.
//! O cancelamento é atendido entre passos e entre arquivos da limpeza (o que já foi feito permanece).

use super::history::{self, Change};
use super::{blocking, is_elevated, items, op_error, parse_json, text, uint, OP_OPTIMIZE};
use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use crate::modules::manutencao::cleanup::clean::{clean_category, CleanupState};
use crate::modules::manutencao::cleanup::optimize as drives;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const PROGRESS_EVENT: &str = "desempenho:progresso";

#[derive(Default)]
pub struct OptimizeState {
    running: AtomicBool,
    cancel: AtomicBool,
}

/// (id, rótulo, exige administrador)
pub const STEPS: &[(&str, &str, bool)] = &[
    ("ponto-restauracao", "Criar ponto de restauração", true),
    ("limpar-temp-usuario", "Limpar temporários do usuário", false),
    ("limpar-temp-sistema", "Limpar temporários do Windows", true),
    ("limpar-miniaturas", "Limpar cache de miniaturas", false),
    ("limpar-shaders", "Limpar cache de shaders (DirectX)", false),
    ("limpar-relatorios-erro", "Limpar relatórios de erro", true),
    ("limpar-logs-antigos", "Limpar logs com mais de 30 dias", true),
    ("esvaziar-lixeira", "Esvaziar a Lixeira", false),
    ("revisar-inicializacao", "Revisar programas de inicialização", false),
    ("revisar-segundo-plano", "Revisar aplicativos em segundo plano", false),
    ("verificar-espaco", "Verificar espaço em disco", false),
    ("processos-pesados", "Identificar processos pesados", false),
    ("energia-equilibrado", "Plano de energia Equilibrado", false),
    ("energia-alto-desempenho", "Plano de energia Alto Desempenho (só sem bateria)", false),
    ("trim-ssd", "Otimizar SSD (TRIM)", true),
    ("desfragmentar-hd", "Desfragmentar HD mecânico (pode levar horas)", true),
    ("limpar-cache-dns", "Limpar o cache DNS", false),
];

pub fn profile_steps(profile: &str) -> Option<Vec<&'static str>> {
    match profile {
        "equilibrado" => Some(vec![
            "ponto-restauracao", "limpar-temp-usuario", "limpar-temp-sistema", "limpar-miniaturas", "revisar-inicializacao", "verificar-espaco", "processos-pesados", "energia-equilibrado",
        ]),
        "alto-desempenho" => Some(vec![
            "ponto-restauracao", "limpar-temp-usuario", "limpar-temp-sistema", "limpar-miniaturas", "limpar-shaders", "limpar-relatorios-erro", "limpar-logs-antigos",
            "revisar-inicializacao", "revisar-segundo-plano", "verificar-espaco", "processos-pesados", "energia-alto-desempenho", "trim-ssd",
        ]),
        _ => None,
    }
}

/// Passos pedidos, validados contra a lista fixa, sem repetição e na ordem fixa. A Lixeira só entra com autorização.
pub fn resolve_steps(profile: &str, custom: &[String], authorize_recycle: bool) -> Result<Vec<&'static str>, String> {
    let wanted: Vec<String> = match profile {
        "personalizado" => {
            if let Some(bad) = custom.iter().find(|s| !STEPS.iter().any(|(id, _, _)| id == s)) {
                return Err(format!("Passo desconhecido: {bad}"));
            }
            custom.to_vec()
        }
        p => profile_steps(p).ok_or("Perfil desconhecido.")?.iter().map(|s| s.to_string()).collect(),
    };
    let mut out: Vec<&'static str> = STEPS.iter().map(|(id, _, _)| *id).filter(|id| wanted.iter().any(|w| w == id)).collect();
    if authorize_recycle && !out.contains(&"esvaziar-lixeira") {
        out.push("esvaziar-lixeira");
    }
    if !authorize_recycle {
        out.retain(|s| *s != "esvaziar-lixeira");
    }
    if out.contains(&"energia-equilibrado") && out.contains(&"energia-alto-desempenho") {
        return Err("Escolha só um plano de energia.".into());
    }
    if out.is_empty() {
        return Err("Nenhum passo foi escolhido.".into());
    }
    let order = |id: &str| STEPS.iter().position(|(s, _, _)| *s == id).unwrap_or(usize::MAX);
    out.sort_by_key(|s| order(s));
    // A Lixeira fica por último entre as limpezas, depois das que geram arquivos.
    Ok(out)
}

fn label(id: &str) -> &'static str {
    STEPS.iter().find(|(s, _, _)| *s == id).map(|(_, l, _)| *l).unwrap_or("Passo")
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StepResult {
    pub id: &'static str,
    pub label: &'static str,
    /// "ok" | "aviso" | "ignorado" | "erro" | "cancelado"
    pub status: &'static str,
    pub message: String,
    pub freed_bytes: u64,
    pub details: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OptimizeResult {
    pub profile: String,
    pub started_at_ms: u64,
    pub finished_at_ms: u64,
    pub cancelled: bool,
    pub freed_bytes: u64,
    pub steps: Vec<StepResult>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    percent: u32,
    stage: String,
}

fn step(id: &'static str, status: &'static str, message: impl Into<String>) -> StepResult {
    StepResult { id, label: label(id), status, message: message.into(), freed_bytes: 0, details: vec![] }
}

fn fmt_bytes(b: u64) -> String {
    const MB: f64 = 1024.0 * 1024.0;
    if b as f64 >= 1024.0 * MB {
        format!("{:.2} GB", b as f64 / (1024.0 * MB))
    } else {
        format!("{:.1} MB", b as f64 / MB)
    }
}

fn is_guid(s: &str) -> bool {
    let parts: Vec<&str> = s.split('-').collect();
    parts.len() == 5 && [8, 4, 4, 4, 12].iter().zip(&parts).all(|(n, p)| p.len() == *n && p.chars().all(|c| c.is_ascii_hexdigit()))
}

/// GUID do plano de energia ativo, pela saída do `powercfg /getactivescheme` (o GUID não é traduzido).
pub fn active_scheme() -> Option<String> {
    let out = super::run_exe("powercfg.exe", &["/getactivescheme"], Duration::from_secs(20), None).ok()?;
    out.text.split(|c: char| c.is_whitespace() || c == '(' || c == ')').find(|w| is_guid(w)).map(str::to_lowercase)
}

/// Ativa um plano de energia existente (também usado pela restauração).
pub fn set_power_scheme(guid: &str) -> Result<(), OpError> {
    if !is_guid(guid) {
        return Err(op_error("INVALID_INPUT", "Plano de energia inválido.", false));
    }
    let out = super::run_exe("powercfg.exe", &["/setactive", guid], Duration::from_secs(20), None)?;
    if out.ok && active_scheme().as_deref() == Some(&guid.to_lowercase()) {
        Ok(())
    } else {
        Err(op_error("POWER_FAILED", "O Windows não ativou o plano de energia (ele pode não existir neste PC ou ser bloqueado por política).", true))
    }
}

fn change_power(target: &str, name: &str) -> StepResult {
    let id: &'static str = if target == super::diag::HIGH_PERFORMANCE { "energia-alto-desempenho" } else { "energia-equilibrado" };
    let before = active_scheme();
    if before.as_deref() == Some(target) {
        return step(id, "ok", format!("O plano {name} já estava ativo."));
    }
    let mut c = Change::new("energia", "power-scheme", &format!("Plano de energia → {name}"));
    c.before = before.clone();
    c.after = Some(target.into());
    c.revertable = before.is_some();
    if let Err(e) = history::record(c) {
        return step(id, "erro", format!("Histórico indisponível, nada foi alterado: {}", e.message));
    }
    match set_power_scheme(target) {
        Ok(()) => step(id, "ok", format!("Plano {name} ativado (o anterior pode ser restaurado em Restaurar Configurações).")),
        Err(e) => step(id, "erro", e.message),
    }
}

fn has_battery() -> bool {
    // Sem bateria (ou estado desconhecido) o Windows devolve erro: só conta como notebook com leitura válida.
    crate::system::hardware::read_battery().is_ok()
}

fn high_performance_exists() -> bool {
    super::run_exe("powercfg.exe", &["/list"], Duration::from_secs(20), None).map(|o| o.text.to_lowercase().contains(super::diag::HIGH_PERFORMANCE)).unwrap_or(false)
}

pub(crate) const PROCESSES: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$cores = [Environment]::ProcessorCount
$a = @{}; foreach ($p in @(Get-Process)) { try { $a[$p.Id] = $p.TotalProcessorTime.TotalMilliseconds } catch {} }
Start-Sleep -Milliseconds 2000
$session = (Get-Process -Id $PID).SessionId
$rows = foreach ($p in @(Get-Process)) {
  try {
    if ($p.Id -eq 0) { continue }
    $cpu = if ($a.ContainsKey($p.Id)) { [math]::Round((($p.TotalProcessorTime.TotalMilliseconds - $a[$p.Id]) / 20 / $cores), 1) } else { 0 }
    [pscustomobject]@{ name = [string]$p.ProcessName; cpu = $cpu; mem = [long]$p.WorkingSet64; bg = ($p.SessionId -eq $session -and $p.MainWindowHandle -eq 0) }
  } catch {}
}
ConvertTo-Json -InputObject @($rows) -Compress
"#;

pub(crate) const VOLUMES: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
ConvertTo-Json -InputObject @(Get-Volume | Where-Object { $_.DriveType -eq 'Fixed' -and $_.DriveLetter } | ForEach-Object { [pscustomobject]@{ letter = [string]$_.DriveLetter; size = [long]$_.Size; free = [long]$_.SizeRemaining } }) -Compress
"#;

fn run_review(id: &'static str) -> StepResult {
    match id {
        "revisar-inicializacao" => match super::startup::scan() {
            Ok(list) => {
                let on: Vec<_> = list.iter().filter(|e| e.enabled && e.exists).collect();
                let heavy: Vec<String> = on.iter().filter(|e| e.impact == "alto" && !e.protected).map(|e| e.name.clone()).collect();
                let mut r = step(id, if heavy.is_empty() { "ok" } else { "aviso" }, format!("{} programa(s) iniciam com o Windows; {} com impacto alto que podem ser desligados.", on.len(), heavy.len()));
                r.details = heavy.iter().map(|n| format!("Pode desligar em Otimização de Inicialização: {n}")).collect();
                r
            }
            Err(e) => step(id, "erro", e.message),
        },
        "revisar-segundo-plano" | "processos-pesados" => match crate::ps::run_powershell(PROCESSES, Duration::from_secs(60), &[]).and_then(|o| parse_json(&o)) {
            Ok(v) => {
                let rows = items(&v);
                if id == "revisar-segundo-plano" {
                    let mut bg: Vec<(String, u64)> = rows.iter().filter(|r| r["bg"].as_bool() == Some(true)).filter_map(|r| Some((text(&r["name"])?, uint(&r["mem"]).unwrap_or(0)))).collect();
                    bg.sort_by(|a, b| b.1.cmp(&a.1));
                    let mut r = step(id, "ok", format!("{} processo(s) do usuário sem janela (segundo plano).", bg.len()));
                    r.details = bg.iter().take(8).map(|(n, m)| format!("{n}: {}", fmt_bytes(*m))).collect();
                    r.details.push("Nada foi encerrado: feche pelo próprio programa ou desligue a inicialização dele.".into());
                    r
                } else {
                    let heavy: Vec<String> = rows
                        .iter()
                        .filter_map(|r| {
                            let n = text(&r["name"])?;
                            let cpu = r["cpu"].as_f64().unwrap_or(0.0);
                            let mem = uint(&r["mem"]).unwrap_or(0);
                            (cpu >= 25.0 || mem >= 1536 * 1024 * 1024).then(|| format!("{n}: CPU {cpu:.0}%, memória {}", fmt_bytes(mem)))
                        })
                        .collect();
                    let mut r = step(id, if heavy.is_empty() { "ok" } else { "aviso" }, if heavy.is_empty() { "Nenhum processo com consumo excessivo agora.".to_string() } else { format!("{} processo(s) com consumo alto.", heavy.len()) });
                    r.details = heavy;
                    r
                }
            }
            Err(e) => step(id, "erro", e.message),
        },
        "verificar-espaco" => match crate::ps::run_powershell(VOLUMES, Duration::from_secs(30), &[]).and_then(|o| parse_json(&o)) {
            Ok(v) => {
                let mut low = false;
                let details: Vec<String> = items(&v)
                    .iter()
                    .filter_map(|x| {
                        let size = uint(&x["size"]).filter(|s| *s > 0)?;
                        let free = uint(&x["free"]).unwrap_or(0);
                        let pct = free as f64 / size as f64 * 100.0;
                        low |= pct < 15.0;
                        Some(format!("{}: {} livres de {} ({pct:.0}%){}", text(&x["letter"])?, fmt_bytes(free), fmt_bytes(size), if pct < 15.0 { " — pouco espaço" } else { "" }))
                    })
                    .collect();
                let mut r = step(id, if low { "aviso" } else { "ok" }, if low { "Há unidade com menos de 15% livre." } else { "Espaço livre adequado." });
                r.details = details;
                r
            }
            Err(e) => step(id, "erro", e.message),
        },
        _ => step(id, "ignorado", "Passo desconhecido."),
    }
}

fn run_drives(id: &'static str) -> StepResult {
    let want = if id == "trim-ssd" { "trim" } else { "defrag" };
    let rows = match drives::run_script(&drives::script_for(&[]), Duration::from_secs(60)).and_then(|o| drives::parse_rows(&o).map_err(|m| op_error("READ_FAILED", m, true))) {
        Ok(r) => r,
        Err(e) => return step(id, "erro", e.message),
    };
    let letters: Vec<char> = rows.iter().filter(|r| r.action == want).filter_map(|r| r.drive.chars().next()).collect();
    if letters.is_empty() {
        return step(id, "ignorado", if want == "trim" { "Nenhum SSD identificado com segurança (tipo desconhecido não é otimizado)." } else { "Nenhum HD mecânico identificado." });
    }
    match drives::run_script(&drives::script_for(&letters), Duration::from_secs(3 * 60 * 60)).and_then(|o| drives::parse_rows(&o).map_err(|m| op_error("READ_FAILED", m, true))) {
        Ok(done) => {
            let failed = done.iter().filter(|r| r.action != "none" && r.done != Some(true)).count();
            let mut r = step(id, if failed == 0 { "ok" } else { "aviso" }, format!("{} unidade(s) otimizadas, {failed} com falha.", done.len() - failed));
            r.details = done.iter().map(|x| format!("{}: {}", x.drive, if x.done == Some(true) { "concluído".to_string() } else { x.error.clone().unwrap_or_else(|| "sem ação".into()) })).collect();
            r
        }
        Err(e) => step(id, "erro", e.message),
    }
}

fn run_step(app: &AppHandle, id: &'static str, cancel: &AtomicBool) -> StepResult {
    let needs_admin = STEPS.iter().any(|(s, _, a)| *s == id && *a);
    if needs_admin && !is_elevated() {
        return step(id, "ignorado", "Exige o app aberto como administrador.");
    }
    let clean = |cat: &'static str| {
        let r = clean_category(cat, cancel);
        let status = match r.status {
            "ok" if r.failed_files == 0 => "ok",
            "ok" => "aviso",
            "missing" => "ok",
            "cancelled" => "cancelado",
            "admin-required" => "ignorado",
            _ => "erro",
        };
        let msg = match r.status {
            "missing" => "Nada para limpar.".to_string(),
            "admin-required" => "Exige administrador.".to_string(),
            "service-error" => r.failed_samples.first().map(|f| f.path.clone()).unwrap_or_else(|| "O Windows recusou a limpeza.".into()),
            _ => format!("{} liberado(s), {} arquivo(s) removido(s), {} em uso (mantidos).", fmt_bytes(r.freed_bytes), r.removed_files, r.failed_files),
        };
        StepResult { id, label: label(id), status, message: msg, freed_bytes: r.freed_bytes, details: vec![] }
    };
    match id {
        "ponto-restauracao" => match history::create_restore_point("Toolkit Tecnico - antes da otimizacao") {
            Ok(r) if r.status == "created" => step(id, "ok", r.message),
            Ok(r) => step(id, "aviso", r.message),
            Err(e) => step(id, "aviso", format!("{} Seguem só as operações que não dependem dele.", e.message)),
        },
        "limpar-temp-usuario" => clean("temp-usuario"),
        "limpar-temp-sistema" => clean("temp-sistema"),
        "limpar-miniaturas" => clean("miniaturas"),
        "limpar-shaders" => clean("cache-shaders"),
        "limpar-relatorios-erro" => clean("relatorios-erro"),
        "limpar-logs-antigos" => clean("logs-antigos"),
        "esvaziar-lixeira" => clean("lixeira"),
        "revisar-inicializacao" | "revisar-segundo-plano" | "verificar-espaco" | "processos-pesados" => run_review(id),
        "energia-equilibrado" => change_power(super::diag::BALANCED, "Equilibrado"),
        "energia-alto-desempenho" => {
            if has_battery() {
                let mut r = change_power(super::diag::BALANCED, "Equilibrado");
                r.id = id;
                r.label = label(id);
                r.status = if r.status == "ok" { "aviso" } else { r.status };
                r.message = format!("Notebook: Alto Desempenho gasta bateria e esquenta. Mantido o Equilibrado. {}", r.message);
                r
            } else if !high_performance_exists() {
                let mut r = change_power(super::diag::BALANCED, "Equilibrado");
                r.id = id;
                r.label = label(id);
                r.message = format!("O plano Alto Desempenho não existe neste Windows (comum em PCs com Modern Standby). {}", r.message);
                r
            } else {
                change_power(super::diag::HIGH_PERFORMANCE, "Alto Desempenho")
            }
        }
        "trim-ssd" | "desfragmentar-hd" => run_drives(id),
        "limpar-cache-dns" => match super::run_exe("ipconfig.exe", &["/flushdns"], Duration::from_secs(30), None) {
            Ok(o) if o.ok => step(id, "ok", "Cache DNS limpo."),
            Ok(o) => step(id, "erro", o.text.trim().chars().take(200).collect::<String>()),
            Err(e) => step(id, "erro", e.message),
        },
        _ => {
            let _ = app;
            step(id, "ignorado", "Passo desconhecido.")
        }
    }
}

/// Executa a otimização. `profile`: equilibrado | alto-desempenho | personalizado (com `steps`).
#[tauri::command]
pub async fn perf_optimize(app: AppHandle, profile: String, steps: Vec<String>, authorize_recycle: bool) -> Result<OptimizeResult, OpError> {
    let ids = resolve_steps(&profile, &steps, authorize_recycle).map_err(|m| op_error("INVALID_INPUT", m, false))?;
    let st = app.state::<OptimizeState>();
    if st.running.swap(true, Ordering::SeqCst) {
        return Err(op_error("BUSY", "Já existe uma otimização em andamento.", true));
    }
    let cleanup = app.state::<CleanupState>();
    if cleanup.running.swap(true, Ordering::SeqCst) {
        st.running.store(false, Ordering::SeqCst);
        return Err(op_error("BUSY", "Há uma limpeza ou otimização de unidades em andamento (aba Manutenção). Aguarde terminar.", true));
    }
    st.cancel.store(false, Ordering::SeqCst);
    let handle = app.clone();
    let profile2 = profile.clone();
    let result = blocking(move || {
        let st = handle.state::<OptimizeState>();
        let started = super::now_ms();
        let _ = emit_log(&handle, LogLevel::Info, format!("[F2] Otimização '{}' iniciada: {} passo(s).", profile2, ids.len()), Some(OP_OPTIMIZE));
        let mut out = Vec::new();
        for (i, &id) in ids.iter().enumerate() {
            if st.cancel.load(Ordering::SeqCst) {
                out.push(step(id, "cancelado", "Cancelado antes de começar."));
                continue;
            }
            let _ = handle.emit(PROGRESS_EVENT, Progress { percent: (i * 100 / ids.len()) as u32, stage: label(id).to_string() });
            let _ = emit_log(&handle, LogLevel::Info, format!("[F2] {}…", label(id)), Some(OP_OPTIMIZE));
            let r = run_step(&handle, id, &st.cancel);
            let level = match r.status {
                "ok" => LogLevel::Success,
                "erro" => LogLevel::Error,
                _ => LogLevel::Warning,
            };
            let _ = emit_log(&handle, level, format!("[F2] {}: {}", r.label, r.message), Some(OP_OPTIMIZE));
            for d in r.details.iter().take(10) {
                let _ = emit_log(&handle, LogLevel::Info, format!("[F2]   {d}"), Some(OP_OPTIMIZE));
            }
            out.push(r);
        }
        let _ = handle.emit(PROGRESS_EVENT, Progress { percent: 100, stage: "Concluído".into() });
        let freed = out.iter().map(|s| s.freed_bytes).sum();
        let cancelled = st.cancel.load(Ordering::SeqCst);
        let mut c = Change::new("otimizacao", &profile2, &format!("Otimização '{}': {} passo(s), {} liberado(s){}", profile2, out.len(), fmt_bytes(freed), if cancelled { " (cancelada)" } else { "" }));
        c.after = Some(out.iter().map(|s| format!("{}={}", s.id, s.status)).collect::<Vec<_>>().join(";"));
        let _ = history::record(c);
        Ok(OptimizeResult { profile: profile2, started_at_ms: started, finished_at_ms: super::now_ms(), cancelled, freed_bytes: freed, steps: out })
    })
    .await;
    app.state::<CleanupState>().running.store(false, Ordering::SeqCst);
    app.state::<OptimizeState>().running.store(false, Ordering::SeqCst);
    let r = result?;
    let _ = emit_log(&app, if r.cancelled { LogLevel::Warning } else { LogLevel::Success }, format!("[F2] Otimização {}: {} liberado(s).", if r.cancelled { "cancelada" } else { "concluída" }, fmt_bytes(r.freed_bytes)), Some(OP_OPTIMIZE));
    Ok(r)
}

/// Pede o cancelamento (atendido entre passos e entre arquivos da limpeza).
#[tauri::command]
pub fn perf_optimize_cancel(app: AppHandle) {
    app.state::<OptimizeState>().cancel.store(true, Ordering::SeqCst);
    app.state::<CleanupState>().cancel.store(true, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn perfis_so_com_passos_seguros() {
        for p in ["equilibrado", "alto-desempenho"] {
            let s = profile_steps(p).unwrap();
            assert!(!s.contains(&"esvaziar-lixeira"), "{p}: Lixeira só com autorização");
            assert!(!s.contains(&"desfragmentar-hd"), "{p}: desfragmentação só no personalizado");
            assert!(s.contains(&"ponto-restauracao"), "{p}: ponto de restauração primeiro");
            assert_eq!(s[0], "ponto-restauracao");
        }
        assert!(profile_steps("turbo").is_none());
    }

    #[test]
    fn lixeira_exige_autorizacao() {
        let custom = vec!["esvaziar-lixeira".to_string(), "limpar-temp-usuario".to_string()];
        assert_eq!(resolve_steps("personalizado", &custom, false).unwrap(), vec!["limpar-temp-usuario"]);
        assert!(resolve_steps("personalizado", &custom, true).unwrap().contains(&"esvaziar-lixeira"));
        assert!(resolve_steps("equilibrado", &[], true).unwrap().contains(&"esvaziar-lixeira"));
    }

    #[test]
    fn passos_validados() {
        assert!(resolve_steps("personalizado", &["formatar-c".to_string()], false).is_err());
        assert!(resolve_steps("personalizado", &[], false).is_err());
        let both = vec!["energia-equilibrado".to_string(), "energia-alto-desempenho".to_string()];
        assert!(resolve_steps("personalizado", &both, false).is_err(), "um plano de energia por vez");
        let order = resolve_steps("personalizado", &["limpar-cache-dns".to_string(), "ponto-restauracao".to_string()], false).unwrap();
        assert_eq!(order, vec!["ponto-restauracao", "limpar-cache-dns"], "ordem fixa");
    }

    #[test]
    fn guid_de_plano() {
        assert!(is_guid(super::super::diag::BALANCED) && is_guid(super::super::diag::HIGH_PERFORMANCE));
        assert!(!is_guid("381b4222; calc") && !is_guid(""));
    }

    #[test]
    fn nenhum_passo_mexe_em_seguranca_ou_servicos() {
        let code = include_str!("optimize.rs");
        let body = &code[..code.find("#[cfg(test)]").unwrap()];
        for proibido in ["Set-MpPreference", "DisableRealtime", "Set-NetFirewallProfile", "sc.exe", "Stop-Service", "Set-Service", "wuauserv", "Disable-NetAdapter", "Set-DnsClient"] {
            assert!(!body.contains(proibido), "{proibido}");
        }
    }
}
