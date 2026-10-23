//! B3 — Programas Instalados: inventário SOMENTE LEITURA.
//!
//! Lê as chaves `Uninstall` do registro (as mesmas de "Programas e Recursos"): máquina em 64 e
//! 32 bits e usuário atual. Nenhum programa é executado, instalado, atualizado ou desinstalado, e
//! não é preciso ser administrador. Não lê comandos de desinstalação nem pastas de instalação
//! (podem conter o nome do usuário), e aplicativos da Microsoft Store não fazem parte desta lista.

mod parse;
mod win;

use parse::{classify, clean, normalize_date, RawEntry};
use serde::Serialize;
use std::collections::HashSet;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgramInfo {
    pub name: String,
    pub version: Option<String>,
    pub publisher: Option<String>,
    /// "AAAA-MM-DD".
    pub install_date: Option<String>,
    /// Tamanho informado pelo instalador (estimativa); `None` = não informado.
    pub size_bytes: Option<u64>,
    /// "app" | "update" | "system"
    pub category: &'static str,
    /// "machine" (todos os usuários) | "user" (somente o usuário atual)
    pub scope: &'static str,
    /// 64 ou 32 (bits do programa), quando conhecido.
    pub bits: Option<u8>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgramReport {
    pub read_at_ms: u64,
    /// Nome do computador (para identificar a lista salva).
    pub computer: Option<String>,
    pub programs: Vec<ProgramInfo>,
    /// Entradas do registro que não puderam ser lidas (ignoradas, sem dados inventados).
    pub skipped: u32,
}

fn to_info(e: RawEntry, scope: &'static str, bits: Option<u8>) -> Option<ProgramInfo> {
    let name = clean(&e.name, 200)?;
    Some(ProgramInfo {
        category: classify(&RawEntry { name: name.clone(), ..e.clone() }),
        name,
        version: e.version.as_deref().and_then(|v| clean(v, 60)),
        publisher: e.publisher.as_deref().and_then(|v| clean(v, 120)),
        install_date: e.install_date.as_deref().and_then(normalize_date),
        size_bytes: e.size_kb.filter(|&k| k > 0).map(|k| k as u64 * 1024),
        scope,
        bits,
    })
}

/// Junta as raízes: o mesmo programa (nome + versão) listado em mais de uma raiz aparece uma vez.
fn merge(roots: Vec<(win::Root, Vec<RawEntry>)>) -> Vec<ProgramInfo> {
    let mut seen: HashSet<(String, String)> = HashSet::new();
    let mut out = Vec::new();
    for (root, entries) in roots {
        for e in entries {
            let Some(p) = to_info(e, root.scope, root.bits) else { continue };
            let key = (p.name.to_lowercase(), p.version.clone().unwrap_or_default().to_lowercase());
            if seen.insert(key) {
                out.push(p);
            }
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()).then_with(|| a.version.cmp(&b.version)));
    out
}

fn collect() -> Result<ProgramReport, String> {
    let (mut roots, mut skipped, mut opened) = (Vec::new(), 0u32, 0u32);
    for root in win::ROOTS {
        if let Some((entries, s)) = win::read_root(root) {
            opened += 1;
            skipped += s;
            roots.push((root, entries));
        }
    }
    if opened == 0 {
        return Err("O Windows não permitiu ler a lista de programas instalados.".into());
    }
    let read_at_ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    Ok(ProgramReport { read_at_ms, computer: crate::system::identity::read_computer_name().ok(), programs: merge(roots), skipped })
}

/// Lista os programas instalados (somente leitura), em uma thread de bloqueio.
#[tauri::command]
pub async fn list_programs() -> Result<ProgramReport, String> {
    tauri::async_runtime::spawn_blocking(collect)
        .await
        .map_err(|e| format!("Falha ao ler os programas instalados: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw(name: &str, version: &str) -> RawEntry {
        RawEntry { name: name.into(), version: Some(version.into()), ..Default::default() }
    }

    #[test]
    fn duplicado_em_duas_raizes_aparece_uma_vez_e_mantem_a_primeira() {
        let m = win::ROOTS[0];
        let u = win::ROOTS[2];
        let list = merge(vec![(m, vec![raw("Zeta", "1.0"), raw("Alpha", "2.0")]), (u, vec![raw("alpha", "2.0"), raw("Alpha", "3.0")])]);
        let names: Vec<_> = list.iter().map(|p| format!("{} {} {}", p.name, p.version.as_deref().unwrap_or(""), p.scope)).collect();
        assert_eq!(names, ["Alpha 2.0 machine", "Alpha 3.0 user", "Zeta 1.0 machine"]);
    }

    #[test]
    fn campos_sao_normalizados_e_o_que_falta_fica_nulo() {
        let e = RawEntry {
            name: "  Programa   Teste ".into(),
            install_date: Some("20250314".into()),
            size_kb: Some(2048),
            publisher: Some("   ".into()),
            ..Default::default()
        };
        let p = to_info(e, "machine", Some(64)).unwrap();
        assert_eq!((p.name.as_str(), p.install_date.as_deref(), p.size_bytes), ("Programa Teste", Some("2025-03-14"), Some(2_097_152)));
        assert_eq!((p.version, p.publisher, p.category), (None, None, "app"));
        assert!(to_info(RawEntry { name: "   ".into(), ..Default::default() }, "user", None).is_none());
        assert_eq!(to_info(RawEntry { name: "X".into(), size_kb: Some(0), ..Default::default() }, "user", None).unwrap().size_bytes, None);
    }

    #[cfg(windows)]
    #[test]
    fn leitura_real_encontra_programas_sem_dados_sensiveis() {
        let r = collect().expect("o registro de programas deve ser legível");
        assert!(!r.programs.is_empty());
        let json = serde_json::to_string(&r).unwrap().to_lowercase();
        for proibido in ["uninstallstring", "installlocation", "productkey", "password"] {
            assert!(!json.contains(proibido), "campo proibido: {proibido}");
        }
    }

    /// Conferência manual: `cargo test --lib imprime_programas -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_programas() {
        let r = collect().unwrap();
        let count = |c: &str| r.programs.iter().filter(|p| p.category == c).count();
        println!("{} entradas (apps {}, atualizações {}, sistema {}), {} ignoradas", r.programs.len(), count("app"), count("update"), count("system"), r.skipped);
        for p in r.programs.iter().filter(|p| p.category == "app").take(15) {
            println!("{p:?}");
        }
    }
}
