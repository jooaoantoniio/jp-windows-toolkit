//! A3 — proteções contra remoção de entradas BCD essenciais. Funções puras, testadas.
//!
//! Regra geral (na dúvida, bloqueia): uma entrada só é "removível" — e mesmo assim a remoção
//! continua desabilitada nesta versão — quando TODAS as condições abaixo valem:
//!   - é um Carregador do Windows (osloader) com descrição;
//!   - não é a entrada em execução nem a padrão, e a entrada em execução foi confirmada;
//!   - nenhuma outra entrada a referencia (recuperação/WinRE, retomada da hibernação);
//!   - não é um ambiente WinPE/WinRE (winpe = sim) e não está no menu de ferramentas;
//!   - não é um objeto padrão do Windows (GUID conhecido).
//! Qualquer outro caso é bloqueado com o(s) motivo(s) explícito(s).

use super::parse::{as_list, normalize_guid, BootEntry, RawObject, RawValue, BOOTMGR};
use std::collections::HashMap;

/// BcdLibraryObjectList_RecoverySequence: ambiente de recuperação (WinRE) da entrada.
pub const EL_RECOVERY_SEQUENCE: u32 = 0x1400_0008;
/// Mesmo ID com dois significados conforme o dono:
/// em um Carregador do Windows = BcdOSLoaderObject_AssociatedResumeObject (retomada da hibernação);
/// no {bootmgr} = entrada padrão (tratada em parse.rs).
pub const EL_OSLOADER_RESUME: u32 = 0x2300_0003;
/// BcdBootMgrObject_ResumeObject: retomada da hibernação usada pelo {bootmgr}.
pub const EL_BOOTMGR_RESUME: u32 = 0x2300_0006;
/// BcdOSLoaderBoolean_WinPEMode: entrada inicia um WinPE/WinRE.
pub const EL_WINPE: u32 = 0x2600_0022;

const OSLOADER_TYPE: u32 = 0x1020_0003;

/// Booleano BCD: REG_BINARY (1 ou 8 bytes) ou REG_DWORD.
fn as_bool(v: Option<&RawValue>) -> Option<bool> {
    match v? {
        RawValue::Binary(b) if !b.is_empty() => Some(b.iter().any(|&x| x != 0)),
        RawValue::Dword(d) => Some(*d != 0),
        _ => None,
    }
}

fn element(o: &RawObject, id: u32) -> Option<&RawValue> {
    o.elements.iter().find(|(e, _)| *e == id).map(|(_, v)| v)
}

/// Quem referencia cada entrada: (alvo) → lista de (papel, quem referencia).
#[derive(Debug, Default)]
struct References {
    recovery: HashMap<String, Vec<String>>,
    resume: HashMap<String, Vec<String>>,
}

fn collect_references(objects: &[RawObject]) -> References {
    let mut r = References::default();
    for o in objects {
        let Some(owner) = normalize_guid(&o.guid) else { continue };
        for target in as_list(element(o, EL_RECOVERY_SEQUENCE)) {
            r.recovery.entry(target).or_default().push(owner.clone());
        }
        // 0x23000003 só significa "retomada" quando o dono é um Carregador do Windows.
        if o.object_type == Some(OSLOADER_TYPE) {
            for target in as_list(element(o, EL_OSLOADER_RESUME)) {
                r.resume.entry(target).or_default().push(owner.clone());
            }
        }
        if owner == BOOTMGR {
            for target in as_list(element(o, EL_BOOTMGR_RESUME)) {
                r.resume.entry(target).or_default().push(owner.clone());
            }
        }
    }
    r
}

/// Calcula `removable`, `protections` e `role` de cada entrada.
pub fn apply(objects: &[RawObject], entries: &mut [BootEntry], current_found: bool) {
    let refs = collect_references(objects);
    let winpe: Vec<String> = objects
        .iter()
        .filter(|o| as_bool(element(o, EL_WINPE)) == Some(true))
        .filter_map(|o| normalize_guid(&o.guid))
        .collect();
    let names: HashMap<String, String> = entries
        .iter()
        .map(|e| (e.id.clone(), e.description.clone().or_else(|| e.alias.map(str::to_string)).unwrap_or_else(|| e.id.clone())))
        .collect();
    let name = |id: &String| names.get(id).cloned().unwrap_or_else(|| id.clone());

    for e in entries.iter_mut() {
        let mut p: Vec<String> = Vec::new();
        match e.kind {
            "bootmgr" | "fwbootmgr" => p.push("Gerenciador de inicialização: essencial para iniciar o computador.".into()),
            "firmware" => p.push("Entrada do firmware (UEFI): alterá-la afetaria a configuração da UEFI, fora do escopo desta ferramenta.".into()),
            "resume" => p.push("Retomada da hibernação do Windows.".into()),
            "memdiag" => p.push("Ferramenta do Windows (Diagnóstico de Memória).".into()),
            "osloader" => {}
            "legacy" | "bootsector" => p.push("Tipo legado: a finalidade não é verificada nesta versão.".into()),
            _ => p.push("Tipo de entrada desconhecido: finalidade não determinada com segurança.".into()),
        }
        if e.is_current {
            p.push("É a entrada do Windows em execução.".into());
        }
        if e.is_default {
            p.push("É a entrada padrão do menu de inicialização.".into());
        }
        let rec = refs.recovery.get(&e.id).cloned().unwrap_or_default();
        for by in &rec {
            p.push(format!("Ambiente de Recuperação (WinRE) usado por \"{}\".", name(by)));
        }
        let res = refs.resume.get(&e.id).cloned().unwrap_or_default();
        for by in &res {
            p.push(format!("Retomada da hibernação usada por \"{}\".", name(by)));
        }
        let is_winpe = winpe.contains(&e.id);
        if is_winpe {
            p.push("Inicia um ambiente WinPE/WinRE (recuperação do Windows).".into());
        }
        if e.in_tools_menu {
            p.push("Está no menu de ferramentas do Windows.".into());
        }
        if e.alias.is_some() && !matches!(e.kind, "bootmgr" | "fwbootmgr" | "memdiag") {
            p.push(format!("Objeto padrão do Windows ({}).", e.alias.unwrap_or_default()));
        }
        if e.description.is_none() {
            p.push("Sem descrição: não é possível identificar a entrada com segurança.".into());
        }
        if !current_found {
            p.push("A entrada em execução não foi confirmada: nenhuma remoção é liberada.".into());
        }

        e.role = if !rec.is_empty() || is_winpe {
            Some("recovery")
        } else if !res.is_empty() || e.kind == "resume" {
            Some("resume")
        } else {
            None
        };
        e.removable = p.is_empty();
        e.protections = p;
    }
}

#[cfg(test)]
mod tests {
    use super::super::parse::{build_store, RawObject, RawValue, EL_DEFAULT, EL_DESCRIPTION, EL_DISPLAY_ORDER, EL_TOOLS_ORDER, FWBOOTMGR};
    use super::*;

    // GUIDs fictícios.
    const OS1: &str = "{10000000-0000-4000-8000-000000000001}"; // Windows em execução
    const OS2: &str = "{10000000-0000-4000-8000-000000000002}"; // Windows antigo (candidato)
    const OS3: &str = "{10000000-0000-4000-8000-000000000003}"; // sem descrição
    const RE1: &str = "{20000000-0000-4000-8000-000000000001}"; // WinRE do OS1
    const RE2: &str = "{20000000-0000-4000-8000-000000000002}"; // WinRE do OS2
    const RE_ORFAO: &str = "{20000000-0000-4000-8000-000000000003}"; // WinRE sem referência (winpe = sim)
    const RS1: &str = "{30000000-0000-4000-8000-000000000001}"; // retomada do OS1
    const RS_ORFAO: &str = "{30000000-0000-4000-8000-000000000002}"; // retomada sem referência
    const LEG: &str = "{40000000-0000-4000-8000-000000000001}";
    const FW: &str = "{50000000-0000-4000-8000-000000000001}";
    const UNK: &str = "{60000000-0000-4000-8000-000000000001}";
    const MEMDIAG: &str = "{b2721d73-1db4-4c62-bf78-c548a880142d}";

    fn sz(s: &str) -> RawValue {
        RawValue::Sz(s.into())
    }
    fn list(l: &[&str]) -> RawValue {
        RawValue::MultiSz(l.iter().map(|s| s.to_string()).collect())
    }
    fn yes() -> RawValue {
        RawValue::Binary(vec![1])
    }
    fn obj(g: &str, t: u32, els: Vec<(u32, RawValue)>) -> RawObject {
        RawObject { guid: g.into(), object_type: Some(t), elements: els }
    }
    fn os(g: &str, desc: Option<&str>, resume: Option<&str>, recovery: Option<&str>) -> RawObject {
        let mut els = Vec::new();
        if let Some(d) = desc {
            els.push((EL_DESCRIPTION, sz(d)));
        }
        if let Some(r) = resume {
            els.push((EL_OSLOADER_RESUME, sz(r)));
        }
        if let Some(r) = recovery {
            els.push((EL_RECOVERY_SEQUENCE, list(&[r])));
        }
        obj(g, OSLOADER_TYPE, els)
    }

    fn store() -> Vec<RawObject> {
        vec![
            obj(BOOTMGR, 0x1010_0002, vec![
                (EL_DESCRIPTION, sz("Windows Boot Manager")),
                (EL_DEFAULT, sz(OS1)), // mesmo ID 0x23000003: aqui é "padrão", NÃO "retomada"
                (EL_DISPLAY_ORDER, list(&[OS1, OS2, OS3])),
                (EL_TOOLS_ORDER, list(&[MEMDIAG])),
                (EL_BOOTMGR_RESUME, sz(RS1)),
            ]),
            obj(FWBOOTMGR, 0x1010_0001, vec![(EL_DISPLAY_ORDER, list(&[BOOTMGR, FW]))]),
            os(OS1, Some("Windows 11"), Some(RS1), Some(RE1)),
            os(OS2, Some("Windows 10 (instalação antiga)"), None, Some(RE2)),
            os(OS3, None, None, None),
            obj(RE1, OSLOADER_TYPE, vec![(EL_DESCRIPTION, sz("Windows Recovery Environment")), (EL_WINPE, yes())]),
            obj(RE2, OSLOADER_TYPE, vec![(EL_DESCRIPTION, sz("Windows Recovery Environment")), (EL_WINPE, yes())]),
            obj(RE_ORFAO, OSLOADER_TYPE, vec![(EL_DESCRIPTION, sz("Windows Recovery Environment")), (EL_WINPE, yes())]),
            obj(RS1, 0x1020_0004, vec![(EL_DESCRIPTION, sz("Windows Resume Application"))]),
            obj(RS_ORFAO, 0x1020_0004, vec![(EL_DESCRIPTION, sz("Windows Resume Application"))]),
            obj(MEMDIAG, 0x1020_0005, vec![(EL_DESCRIPTION, sz("Diagnóstico de Memória do Windows"))]),
            obj(LEG, 0x1030_0006, vec![(EL_DESCRIPTION, sz("Windows XP"))]),
            obj(FW, 0x101F_FFFF, vec![(EL_DESCRIPTION, sz("UEFI: Pendrive"))]),
            obj(UNK, 0x1077_7777, vec![(EL_DESCRIPTION, sz("Aplicativo desconhecido"))]),
        ]
    }

    fn get<'a>(s: &'a [BootEntry], id: &str) -> &'a BootEntry {
        s.iter().find(|e| e.id == id).unwrap()
    }
    fn has(e: &BootEntry, text: &str) -> bool {
        e.protections.iter().any(|p| p.contains(text))
    }

    #[test]
    fn so_o_windows_antigo_sem_referencias_e_removivel() {
        let s = build_store(&store(), Some(OS1));
        let removable: Vec<&str> = s.entries.iter().filter(|e| e.removable).map(|e| e.id.as_str()).collect();
        assert_eq!(removable, vec![OS2], "{:#?}", s.entries.iter().map(|e| (&e.id, &e.protections)).collect::<Vec<_>>());
        assert!(get(&s.entries, OS2).protections.is_empty());
        // Todas as outras têm motivo explícito.
        assert!(s.entries.iter().filter(|e| !e.removable).all(|e| !e.protections.is_empty()));
    }

    #[test]
    fn winre_referenciado_e_protegido_com_quem_usa() {
        let s = build_store(&store(), Some(OS1));
        let re1 = get(&s.entries, RE1);
        assert!(!re1.removable && re1.role == Some("recovery"));
        assert!(has(re1, "Ambiente de Recuperação (WinRE) usado por \"Windows 11\""));
        // WinRE do Windows antigo também é protegido enquanto o Windows antigo existir.
        assert!(has(get(&s.entries, RE2), "usado por \"Windows 10 (instalação antiga)\""));
    }

    #[test]
    fn winre_sem_referencia_continua_protegido_pelo_winpe() {
        let s = build_store(&store(), Some(OS1));
        let e = get(&s.entries, RE_ORFAO);
        assert!(!e.removable && e.role == Some("recovery"));
        assert!(has(e, "WinPE/WinRE"));
    }

    #[test]
    fn hibernacao_protegida_referenciada_ou_nao() {
        let s = build_store(&store(), Some(OS1));
        let rs1 = get(&s.entries, RS1);
        assert!(!rs1.removable && rs1.role == Some("resume"));
        assert!(has(rs1, "Retomada da hibernação usada por \"Windows 11\""));
        assert!(has(rs1, "usada por \"Windows Boot Manager\""), "referência do {{bootmgr}} (0x23000006)");
        let orfa = get(&s.entries, RS_ORFAO);
        assert!(!orfa.removable && orfa.role == Some("resume"));
    }

    #[test]
    fn id_0x23000003_no_bootmgr_e_padrao_nao_retomada() {
        let s = build_store(&store(), Some(OS1));
        let os1 = get(&s.entries, OS1);
        assert!(os1.is_default);
        assert!(!has(os1, "Retomada"), "o padrão do {{bootmgr}} não pode virar 'retomada'");
        assert_eq!(os1.role, None);
    }

    #[test]
    fn entradas_essenciais_e_incertas_bloqueadas() {
        let s = build_store(&store(), Some(OS1));
        let os1 = get(&s.entries, OS1);
        assert!(has(os1, "em execução") && has(os1, "padrão"));
        assert!(has(get(&s.entries, BOOTMGR), "Gerenciador de inicialização"));
        assert!(has(get(&s.entries, FWBOOTMGR), "Gerenciador de inicialização"));
        assert!(has(get(&s.entries, FW), "UEFI"));
        assert!(has(get(&s.entries, MEMDIAG), "Diagnóstico de Memória") && has(get(&s.entries, MEMDIAG), "menu de ferramentas"));
        assert!(has(get(&s.entries, LEG), "legado"));
        assert!(has(get(&s.entries, UNK), "desconhecido"));
        assert!(has(get(&s.entries, OS3), "Sem descrição"));
    }

    #[test]
    fn sem_confirmar_a_entrada_atual_nada_e_removivel() {
        for cur in [None, Some("{99999999-0000-4000-8000-000000000009}")] {
            let s = build_store(&store(), cur);
            assert!(s.entries.iter().all(|e| !e.removable), "{cur:?}");
            assert!(has(get(&s.entries, OS2), "não foi confirmada"));
        }
    }

    #[test]
    fn objeto_padrao_do_windows_com_tipo_de_carregador_e_protegido() {
        // Um GUID conhecido (ex.: {ntldr}) nunca é removível, mesmo com tipo de carregador.
        let ntldr = "{466f5a88-0af2-4f76-9038-095b170dc21c}";
        let mut st = store();
        st.push(os(ntldr, Some("Carregador"), None, None));
        let s = build_store(&st, Some(OS1));
        assert!(has(get(&s.entries, ntldr), "Objeto padrão do Windows ({ntldr})"));
    }

    #[test]
    fn booleanos_bcd() {
        assert_eq!(as_bool(Some(&RawValue::Binary(vec![1]))), Some(true));
        assert_eq!(as_bool(Some(&RawValue::Binary(vec![0, 0, 0, 0, 0, 0, 0, 0]))), Some(false));
        assert_eq!(as_bool(Some(&RawValue::Dword(1))), Some(true));
        assert_eq!(as_bool(Some(&RawValue::Binary(vec![]))), None);
        assert_eq!(as_bool(Some(&RawValue::Sz("sim".into()))), None);
        assert_eq!(as_bool(None), None);
    }
}
