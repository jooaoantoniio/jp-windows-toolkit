//! F9 — histórico de operações e restauração.
//!
//! Arquivo: `%ProgramData%\ToolkitTecnico\Desempenho\historico.json`. Cada alteração é gravada ANTES de ser
//! aplicada (com o valor anterior exato) e pode ser revertida: inicialização (StartupApproved), tipo de
//! início de serviço e plano de energia. Limpezas e pontos de restauração entram só como registro.
//! O ponto de restauração do Windows é criado pelo `Checkpoint-Computer`; restaurar o sistema inteiro é
//! feito pelo assistente oficial (`rstrui.exe`).

use super::{blocking, data_dir, now_ms, op_error, parse_json, require_admin, stamp, OP_RESTORE};
use crate::drivers::OpError;
use crate::logging::{emit_log, LogLevel};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::Duration;
use tauri::AppHandle;

/// Serializa leituras e gravações do arquivo de histórico.
static LOCK: Mutex<()> = Mutex::new(());
const MAX_ENTRIES: usize = 500;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub id: String,
    pub at_ms: u64,
    pub at_text: String,
    /// "inicializacao" | "servico" | "energia" | "limpeza" | "ponto-restauracao" | "otimizacao"
    pub kind: String,
    /// Alvo exato (id do item de inicialização, nome do serviço, "power-scheme"...).
    pub target: String,
    pub label: String,
    pub before: Option<String>,
    pub after: Option<String>,
    pub revertable: bool,
    pub reverted: bool,
    pub backup_file: Option<String>,
}

impl Change {
    pub fn new(kind: &str, target: &str, label: &str) -> Self {
        Self {
            id: format!("{}-{}", now_ms(), &kind[..kind.len().min(4)]),
            at_ms: now_ms(),
            at_text: stamp().replace('_', " "),
            kind: kind.into(),
            target: target.into(),
            label: label.chars().take(300).collect(),
            before: None,
            after: None,
            revertable: false,
            reverted: false,
            backup_file: None,
        }
    }
}

fn file() -> Result<std::path::PathBuf, OpError> {
    data_dir().map(|d| d.join("historico.json")).map_err(|m| op_error("WRITE_FAILED", m, false))
}

fn load_unlocked() -> Result<Vec<Change>, OpError> {
    let f = file()?;
    match std::fs::read_to_string(&f) {
        Ok(s) => Ok(serde_json::from_str(&s).unwrap_or_default()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(op_error("READ_FAILED", format!("Não foi possível ler o histórico: {e}"), true)),
    }
}

fn save_unlocked(list: &[Change]) -> Result<(), OpError> {
    let f = file()?;
    let tmp = f.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(list).map_err(|e| op_error("WRITE_FAILED", e.to_string(), false))?;
    std::fs::write(&tmp, json).and_then(|_| std::fs::rename(&tmp, &f)).map_err(|e| op_error("WRITE_FAILED", format!("Não foi possível gravar o histórico: {e}"), true))
}

/// Acrescenta uma alteração ao histórico (mais recente primeiro, com limite de tamanho).
pub fn record(change: Change) -> Result<(), OpError> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load_unlocked()?;
    list.insert(0, change);
    list.truncate(MAX_ENTRIES);
    save_unlocked(&list)
}

/// Histórico completo, mais recente primeiro.
#[tauri::command]
pub async fn perf_history() -> Result<Vec<Change>, OpError> {
    blocking(|| {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        load_unlocked()
    })
    .await
}

/// Desfaz UMA alteração: grava de volta exatamente o valor anterior.
fn revert_one(c: &Change) -> Result<String, OpError> {
    match c.kind.as_str() {
        "inicializacao" => {
            let (source, name) = c.target.split_once('|').ok_or_else(|| op_error("INVALID_INPUT", "Item de inicialização inválido no histórico.", false))?;
            let (hive, sub, _, scope) = super::startup::source_info(source).ok_or_else(|| op_error("INVALID_INPUT", "Origem desconhecida no histórico.", false))?;
            if scope == "machine" {
                require_admin("Restaurar itens de todos os usuários")?;
            }
            let before = c.before.clone().unwrap_or_default();
            if !before.chars().all(|ch| ch.is_ascii_hexdigit()) || before.len() % 2 != 0 || before.len() > 64 {
                return Err(op_error("INVALID_INPUT", "Valor anterior inválido no histórico.", false));
            }
            super::startup::write_approved(hive, sub, name, "restore", &before)?;
            Ok(format!("Inicialização de '{name}' restaurada."))
        }
        "servico" => {
            let before = c.before.as_deref().ok_or_else(|| op_error("INVALID_INPUT", "Sem valor anterior no histórico.", false))?;
            super::services::apply_start(&c.target, before)?;
            Ok(format!("Serviço {} voltou para '{}'.", c.target, super::services::start_label(before)))
        }
        "energia" => {
            let before = c.before.as_deref().ok_or_else(|| op_error("INVALID_INPUT", "Sem valor anterior no histórico.", false))?;
            super::optimize::set_power_scheme(before)?;
            Ok("Plano de energia anterior restaurado.".into())
        }
        _ => Err(op_error("NOT_REVERTABLE", "Esta operação não tem o que desfazer (só fica registrada).", false)),
    }
}

/// Reverte as alterações escolhidas (ids do histórico), da mais recente para a mais antiga.
#[tauri::command]
pub async fn perf_history_revert(app: AppHandle, ids: Vec<String>) -> Result<Vec<Change>, OpError> {
    if ids.is_empty() || ids.len() > MAX_ENTRIES {
        return Err(op_error("INVALID_INPUT", "Escolha o que restaurar.", false));
    }
    blocking(move || {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut list = load_unlocked()?;
        let mut failed = 0;
        for c in list.iter_mut().filter(|c| ids.contains(&c.id) && c.revertable && !c.reverted) {
            match revert_one(c) {
                Ok(msg) => {
                    c.reverted = true;
                    let _ = emit_log(&app, LogLevel::Success, format!("[F9] {msg}"), Some(OP_RESTORE));
                }
                Err(e) => {
                    failed += 1;
                    let _ = emit_log(&app, LogLevel::Error, format!("[F9] {}: {}", c.label, e.message), Some(OP_RESTORE));
                }
            }
        }
        save_unlocked(&list)?;
        if failed > 0 {
            let _ = emit_log(&app, LogLevel::Warning, format!("[F9] {failed} item(ns) não foram restaurados. Veja os detalhes acima."), Some(OP_RESTORE));
        }
        Ok(list)
    })
    .await
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestorePointResult {
    /// "created" | "skipped" (já existe um recente) | "unavailable" (Restauração do Sistema desligada ou sem suporte)
    pub status: String,
    pub message: String,
}

pub(crate) const RESTORE_POINT: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$w = $null
try {
  Checkpoint-Computer -Description $env:JP_DESC -RestorePointType 'MODIFY_SETTINGS' -WarningVariable w -WarningAction SilentlyContinue
  if ($w) { $r = @{ status = 'skipped'; message = [string]$w[0].Message } }
  else { $r = @{ status = 'created'; message = 'Ponto de restauração criado.' } }
} catch { $r = @{ status = 'unavailable'; message = $_.Exception.Message } }
ConvertTo-Json -InputObject ([pscustomobject]$r) -Compress
"#;

/// Cria um ponto de restauração. Se a Restauração do Sistema estiver desligada, informa e segue.
pub fn create_restore_point(desc: &str) -> Result<RestorePointResult, OpError> {
    require_admin("Criar ponto de restauração")?;
    let out = crate::ps::run_powershell(RESTORE_POINT, Duration::from_secs(300), &[("JP_DESC", desc)])?;
    let v = parse_json(&out)?;
    let status = match v["status"].as_str() {
        Some("created") => "created",
        Some("skipped") => "skipped",
        _ => "unavailable",
    };
    let raw = v["message"].as_str().unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ");
    let message = match status {
        "created" => "Ponto de restauração criado.".to_string(),
        "skipped" => format!("O Windows não criou outro ponto porque já existe um recente (limite de 1 a cada 24 h). {raw}"),
        _ => format!("A Restauração do Sistema está desligada ou indisponível: seguem só as operações que não dependem dela. {raw}"),
    };
    let mut c = Change::new("ponto-restauracao", "system", &format!("Ponto de restauração: {message}"));
    c.after = Some(status.into());
    record(c)?;
    Ok(RestorePointResult { status: status.into(), message: message.chars().take(400).collect() })
}

#[tauri::command]
pub async fn perf_restore_point(app: AppHandle) -> Result<RestorePointResult, OpError> {
    let r = blocking(|| create_restore_point("Toolkit Tecnico - Desempenho")).await?;
    let level = if r.status == "created" { LogLevel::Success } else { LogLevel::Warning };
    let _ = emit_log(&app, level, format!("[F9] {}", r.message), Some(OP_RESTORE));
    Ok(r)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestorePointInfo {
    pub sequence: u64,
    pub description: String,
    pub created: String,
}

pub(crate) const LIST_POINTS: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  $p = @(Get-ComputerRestorePoint | ForEach-Object { [pscustomobject]@{ sequence = [int]$_.SequenceNumber; description = [string]$_.Description; created = ([Management.ManagementDateTimeConverter]::ToDateTime($_.CreationTime)).ToString('dd/MM/yyyy HH:mm') } })
  ConvertTo-Json -InputObject @($p) -Compress
} catch { '[]' }
"#;

/// Pontos de restauração existentes (somente leitura; exige administrador).
#[tauri::command]
pub async fn perf_restore_points() -> Result<Vec<RestorePointInfo>, OpError> {
    require_admin("Listar os pontos de restauração")?;
    blocking(|| {
        let out = crate::ps::run_powershell(LIST_POINTS, Duration::from_secs(60), &[])?;
        let v = parse_json(&out)?;
        let mut list: Vec<RestorePointInfo> = super::items(&v)
            .iter()
            .filter_map(|p| Some(RestorePointInfo { sequence: super::uint(&p["sequence"])?, description: super::text(&p["description"]).unwrap_or_default(), created: super::text(&p["created"]).unwrap_or_default() }))
            .collect();
        list.sort_by(|a, b| b.sequence.cmp(&a.sequence));
        Ok(list)
    })
    .await
}

/// Abre o assistente oficial "Restauração do Sistema" (rstrui.exe). Quem escolhe o ponto é o técnico.
#[tauri::command]
pub fn perf_open_system_restore() -> Result<(), OpError> {
    let exe = super::system32()?.join("rstrui.exe");
    std::process::Command::new(exe).spawn().map_err(|e| op_error("OPEN_FAILED", format!("Não foi possível abrir a Restauração do Sistema: {e}"), true))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alteracao_nova_comeca_nao_revertida() {
        let c = Change::new("servico", "DiagTrack", "x");
        assert!(!c.reverted && !c.revertable && c.before.is_none());
        assert!(c.id.ends_with("-serv"));
    }

    #[test]
    fn limpeza_nao_tem_o_que_desfazer() {
        let c = Change::new("limpeza", "temp", "x");
        assert_eq!(revert_one(&c).unwrap_err().code, "NOT_REVERTABLE");
    }

    #[test]
    fn valor_anterior_invalido_e_recusado() {
        let mut c = Change::new("inicializacao", "hkcu-run|X", "x");
        c.before = Some("zz; rm".into());
        assert_eq!(revert_one(&c).unwrap_err().code, "INVALID_INPUT");
    }

    #[test]
    fn script_do_ponto_de_restauracao_nao_falha_por_falta_dele() {
        assert!(RESTORE_POINT.contains("status = 'unavailable'"), "Restauração desligada é informada, não quebra a otimização");
        assert!(RESTORE_POINT.contains("-WarningVariable w"), "limite de 24 h vira aviso");
    }
}
