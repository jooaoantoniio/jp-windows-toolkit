//! E — correções de registro das impressoras, sempre com backup antes e reversão da última correção.
//!
//! Antes de qualquer alteração: a chave é exportada para um `.reg` em `%ProgramData%\ToolkitTecnico\Backups\`
//! (com data e hora) e os valores anteriores ficam em `ultima-correcao-registro.json`. "Reverter" usa esse
//! arquivo: restaura cada valor anterior ou apaga o valor que não existia. Tudo pelo `reg.exe` do System32,
//! com argumentos fixos (a interface só escolhe o id da correção).

use super::parse::Step;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

/// Uma alteração: chave, nome do valor DWORD e valor novo.
#[derive(Debug, Clone, Copy)]
pub struct Change {
    pub key: &'static str,
    pub name: &'static str,
    pub value: u32,
}

#[derive(Debug, Clone, Copy)]
pub struct Fix {
    pub id: &'static str,
    pub title: &'static str,
    pub changes: &'static [Change],
    /// A correção recomenda reiniciar o computador para valer por completo.
    pub suggests_restart: bool,
}

const PRINT: &str = r"HKLM\SYSTEM\CurrentControlSet\Control\Print";
const RPC: &str = r"HKLM\SOFTWARE\Policies\Microsoft\Windows NT\Printers\RPC";
const POINT_AND_PRINT: &str = r"HKLM\SOFTWARE\Policies\Microsoft\Windows NT\Printers\PointAndPrint";

pub const FIXES: &[Fix] = &[
    Fix {
        id: "erro-11b",
        title: "Erro 0x0000011b (impressora compartilhada)",
        changes: &[Change { key: PRINT, name: "RpcAuthnLevelPrivacyEnabled", value: 0 }],
        suggests_restart: true,
    },
    Fix {
        id: "erro-709",
        title: "Erro 0x00000709 (Windows 11 22H2 ou mais novo)",
        changes: &[Change { key: RPC, name: "RpcUseNamedPipeProtocol", value: 1 }, Change { key: RPC, name: "RpcProtocols", value: 7 }],
        suggests_restart: true,
    },
    Fix {
        id: "erro-bcb",
        title: "Erro 0x00000bcb (pede senha de administrador para instalar driver)",
        changes: &[Change { key: POINT_AND_PRINT, name: "RestrictDriverInstallationToAdministrators", value: 0 }],
        suggests_restart: false,
    },
];

pub fn find_fix(id: &str) -> Option<&'static Fix> {
    FIXES.iter().find(|f| f.id == id)
}

/// Valor anterior de cada alteração (`None` = o valor não existia).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Previous {
    pub key: String,
    pub name: String,
    pub previous: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LastFix {
    pub fix_id: String,
    pub title: String,
    pub applied_at: String,
    pub backup_files: Vec<String>,
    pub values: Vec<Previous>,
}

fn system32() -> Result<PathBuf, String> {
    let win = crate::system_drive::read_system_drive().map(|i| i.windows_dir).map_err(|_| "Não foi possível localizar a pasta do Windows.".to_string())?;
    Ok(Path::new(&win).join("System32"))
}

/// `%ProgramData%\ToolkitTecnico\Backups` (criada se não existir).
pub fn backup_dir() -> Result<PathBuf, String> {
    let base = std::env::var_os("ProgramData").map(PathBuf::from).ok_or("Pasta ProgramData não encontrada.")?;
    let dir = base.join("ToolkitTecnico").join("Backups");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Não foi possível criar a pasta de backups ({}): {e}", dir.display()))?;
    Ok(dir)
}

fn reg(args: &[&str]) -> Result<std::process::Output, String> {
    let mut cmd = Command::new(system32()?.join("reg.exe"));
    cmd.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd.output().map_err(|e| format!("Não foi possível executar o reg.exe: {e}"))
}

/// Lê um DWORD com `reg query`. `Ok(None)` = chave ou valor inexistente.
fn query_dword(key: &str, name: &str) -> Result<Option<u32>, String> {
    let out = reg(&["query", key, "/v", name])?;
    if !out.status.success() {
        return Ok(None);
    }
    Ok(parse_query_dword(&String::from_utf8_lossy(&out.stdout), name))
}

/// Interpreta a saída do `reg query` (ex.: "    RpcProtocols    REG_DWORD    0x7").
pub fn parse_query_dword(stdout: &str, name: &str) -> Option<u32> {
    stdout.lines().find_map(|line| {
        let mut parts = line.split_whitespace();
        if parts.next()? != name || parts.next()? != "REG_DWORD" {
            return None;
        }
        u32::from_str_radix(parts.next()?.trim_start_matches("0x"), 16).ok()
    })
}

fn set_dword(key: &str, name: &str, value: u32) -> Result<(), String> {
    let v = value.to_string();
    let out = reg(&["add", key, "/v", name, "/t", "REG_DWORD", "/d", &v, "/f"])?;
    if out.status.success() {
        Ok(())
    } else {
        Err(format!("Não foi possível gravar {name} em {key}."))
    }
}

fn delete_value(key: &str, name: &str) -> Result<(), String> {
    let out = reg(&["delete", key, "/v", name, "/f"])?;
    if out.status.success() {
        Ok(())
    } else {
        Err(format!("Não foi possível apagar {name} em {key}."))
    }
}

fn stamp() -> String {
    // AAAA-MM-DD_HHhMMmSS no horário local (mesma rotina de data dos outros backups do app).
    let (y, mo, d, h, mi) = crate::drivers::win::local_time();
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|t| t.as_secs() % 60).unwrap_or(0);
    format!("{y:04}-{mo:02}-{d:02}_{h:02}h{mi:02}m{s:02}s")
}

fn manifest_path() -> Result<PathBuf, String> {
    Ok(backup_dir()?.join("ultima-correcao-registro.json"))
}

/// Exporta cada chave (as que existem) para `.reg` e aplica os valores. Devolve os passos para o registro de atividades.
pub fn apply(fix: &Fix, steps: &mut Vec<Step>) -> Result<LastFix, String> {
    let dir = backup_dir()?;
    let when = stamp();
    let mut backup_files = Vec::new();
    let mut keys: Vec<&str> = fix.changes.iter().map(|c| c.key).collect();
    keys.dedup();
    for (i, key) in keys.iter().enumerate() {
        let file = dir.join(format!("{}_{}_{}.reg", when, fix.id, i + 1));
        let file_s = file.to_string_lossy().into_owned();
        let out = reg(&["export", key, &file_s, "/y"])?;
        if out.status.success() {
            steps.push(Step { level: "success", message: format!("Backup da chave {key} salvo em {file_s}.") });
            backup_files.push(file_s);
        } else {
            steps.push(Step { level: "info", message: format!("A chave {key} ainda não existe: nada a exportar (ela será criada).") });
        }
    }
    let mut values = Vec::new();
    for c in fix.changes {
        values.push(Previous { key: c.key.into(), name: c.name.into(), previous: query_dword(c.key, c.name)? });
    }
    let last = LastFix { fix_id: fix.id.into(), title: fix.title.into(), applied_at: when, backup_files, values };
    // O manifesto é gravado ANTES de alterar: se algo falhar no meio, a reversão ainda funciona.
    let json = serde_json::to_string_pretty(&last).map_err(|e| e.to_string())?;
    std::fs::write(manifest_path()?, json).map_err(|e| format!("Não foi possível gravar o arquivo de reversão: {e}"))?;
    for c in fix.changes {
        set_dword(c.key, c.name, c.value)?;
        steps.push(Step { level: "success", message: format!("{}\\{} = {} (DWORD).", c.key, c.name, c.value) });
    }
    Ok(last)
}

pub fn read_last() -> Result<Option<LastFix>, String> {
    let path = manifest_path()?;
    match std::fs::read_to_string(&path) {
        Ok(s) => serde_json::from_str(&s).map(Some).map_err(|_| "O arquivo da última correção está corrompido.".into()),
        Err(_) => Ok(None),
    }
}

/// Desfaz a última correção: restaura os valores anteriores (ou apaga os que não existiam) e apaga o manifesto.
pub fn revert(steps: &mut Vec<Step>) -> Result<LastFix, String> {
    let last = read_last()?.ok_or("Nenhuma correção de registro para reverter.")?;
    // Só aceita chaves e valores das correções conhecidas (o arquivo pode ter sido editado à mão).
    for v in &last.values {
        let known = FIXES.iter().flat_map(|f| f.changes).any(|c| c.key == v.key && c.name == v.name);
        if !known {
            return Err(format!("O arquivo de reversão cita um valor desconhecido ({}\\{}); nada foi alterado.", v.key, v.name));
        }
    }
    for v in &last.values {
        match v.previous {
            Some(old) => {
                set_dword(&v.key, &v.name, old)?;
                steps.push(Step { level: "success", message: format!("{}\\{} voltou para {old}.", v.key, v.name) });
            }
            None => {
                delete_value(&v.key, &v.name)?;
                steps.push(Step { level: "success", message: format!("{}\\{} apagado (não existia antes).", v.key, v.name) });
            }
        }
    }
    let _ = std::fs::remove_file(manifest_path()?);
    Ok(last)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leitura_do_reg_query() {
        let out = "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Printers\\RPC\r\n    RpcProtocols    REG_DWORD    0x7\r\n\r\n";
        assert_eq!(parse_query_dword(out, "RpcProtocols"), Some(7));
        assert_eq!(parse_query_dword(out, "RpcUseNamedPipeProtocol"), None);
        assert_eq!(parse_query_dword("    X    REG_SZ    abc", "X"), None, "só DWORD");
    }

    #[test]
    fn correcoes_pedidas() {
        let v = |id: &str| find_fix(id).unwrap().changes.iter().map(|c| (c.key, c.name, c.value)).collect::<Vec<_>>();
        assert_eq!(v("erro-11b"), vec![(PRINT, "RpcAuthnLevelPrivacyEnabled", 0)]);
        assert_eq!(v("erro-709"), vec![(RPC, "RpcUseNamedPipeProtocol", 1), (RPC, "RpcProtocols", 7)]);
        assert_eq!(v("erro-bcb"), vec![(POINT_AND_PRINT, "RestrictDriverInstallationToAdministrators", 0)]);
        assert!(find_fix("qualquer").is_none());
    }

    #[test]
    fn backup_antes_de_alterar() {
        let code = include_str!("registry.rs");
        let apply = &code[code.find("pub fn apply").unwrap()..code.find("pub fn read_last").unwrap()];
        let export = apply.find("\"export\"").unwrap();
        let manifest = apply.find("std::fs::write(manifest_path()").unwrap();
        let set = apply.find("set_dword(c.key").unwrap();
        assert!(export < set && manifest < set, "exporta e grava a reversão antes de mudar qualquer valor");
    }
}
