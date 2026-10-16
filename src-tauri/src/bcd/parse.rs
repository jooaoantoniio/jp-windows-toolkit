//! A3 — interpretação do armazenamento BCD lido do registro. Funções puras, testadas.
//!
//! Layout no registro (HKLM\BCD00000000\Objects):
//!   {GUID}\Description  → valor "Type" (REG_DWORD): tipo do objeto
//!   {GUID}\Elements\{ID hex de 8 dígitos} → valor "Element": dado do elemento
//! Só lemos alguns elementos (descrição, caminho, raiz do sistema, padrão, ordens de menu, tempo limite).
//! Dados de dispositivo (partição/disco) NÃO são interpretados nesta versão.

use serde::Serialize;

pub const EL_DESCRIPTION: u32 = 0x1200_0004;
pub const EL_APP_PATH: u32 = 0x1200_0002;
pub const EL_SYSTEM_ROOT: u32 = 0x2200_0002;
pub const EL_DEFAULT: u32 = 0x2300_0003;
pub const EL_DISPLAY_ORDER: u32 = 0x2400_0001;
pub const EL_TOOLS_ORDER: u32 = 0x2400_0010;
pub const EL_TIMEOUT: u32 = 0x2500_0004;

pub const BOOTMGR: &str = "{9dea862c-5cdd-4e70-acc1-f32b344d4795}";
pub const FWBOOTMGR: &str = "{a5a30fa2-3d06-4e9f-b5f4-a01df9d1fcba}";

/// Valor bruto de um elemento, conforme o tipo do registro.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RawValue {
    Sz(String),
    MultiSz(Vec<String>),
    Binary(Vec<u8>),
    Dword(u32),
}

/// Objeto lido do registro, ainda sem interpretação.
#[derive(Debug, Clone, Default)]
pub struct RawObject {
    pub guid: String,
    pub object_type: Option<u32>,
    pub elements: Vec<(u32, RawValue)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BootEntry {
    /// GUID entre chaves, em minúsculas.
    pub id: String,
    /// Nome conhecido do Windows (ex.: "{bootmgr}"), quando houver.
    pub alias: Option<&'static str>,
    pub description: Option<String>,
    /// Chave do tipo ("bootmgr", "osloader", "firmware", ...) e rótulo em português.
    pub kind: &'static str,
    pub kind_label: String,
    pub object_type: Option<u32>,
    pub path: Option<String>,
    pub system_root: Option<String>,
    /// Entrada padrão do Gerenciador de Inicialização do Windows.
    pub is_default: bool,
    /// Posição (1, 2, ...) no menu do Gerenciador de Inicialização do Windows.
    pub menu_position: Option<u32>,
    /// Posição na ordem do firmware (UEFI), quando listada pelo {fwbootmgr}.
    pub firmware_position: Option<u32>,
    /// Listada no menu de ferramentas (ex.: Diagnóstico de Memória).
    pub in_tools_menu: bool,
    /// É a entrada usada nesta inicialização (identificador informado pelo Windows).
    pub is_current: bool,
    /// Passa em TODAS as proteções (ver protect.rs). A remoção continua desabilitada nesta versão.
    pub removable: bool,
    /// Motivos do bloqueio (vazio somente se `removable`).
    pub protections: Vec<String>,
    /// Papel identificado: "recovery" (WinRE/WinPE) ou "resume" (hibernação).
    pub role: Option<&'static str>,
}

/// Resultado da interpretação (o estado da leitura fica no módulo pai).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ParsedStore {
    pub entries: Vec<BootEntry>,
    pub default_id: Option<String>,
    pub timeout_seconds: Option<u64>,
    /// Objetos de configuração (herdados, dispositivos) que não são entradas de menu.
    pub hidden_objects: u32,
    /// A entrada atual informada pelo Windows existe neste BCD?
    pub current_found: bool,
}

/// "{ABCDEF12-...}" → "{abcdef12-...}". `None` se não for um GUID entre chaves.
pub fn normalize_guid(s: &str) -> Option<String> {
    let s = s.trim();
    let inner = s.strip_prefix('{')?.strip_suffix('}')?;
    let parts: Vec<&str> = inner.split('-').collect();
    let lens = [8, 4, 4, 4, 12];
    if parts.len() != 5 || parts.iter().zip(lens).any(|(p, l)| p.len() != l || !p.chars().all(|c| c.is_ascii_hexdigit())) {
        return None;
    }
    Some(format!("{{{}}}", inner.to_ascii_lowercase()))
}

/// GUID binário (formato do Windows: Data1..3 little-endian) → "{xxxxxxxx-...}".
pub fn guid_from_bytes(b: &[u8]) -> Option<String> {
    let b = b.get(0..16)?;
    if b.iter().all(|&x| x == 0) {
        return None;
    }
    let d1 = u32::from_le_bytes([b[0], b[1], b[2], b[3]]);
    let d2 = u16::from_le_bytes([b[4], b[5]]);
    let d3 = u16::from_le_bytes([b[6], b[7]]);
    Some(format!(
        "{{{d1:08x}-{d2:04x}-{d3:04x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}}}",
        b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]
    ))
}

/// Nomes conhecidos do Windows para GUIDs fixos.
pub fn alias_of(id: &str) -> Option<&'static str> {
    Some(match id {
        BOOTMGR => "{bootmgr}",
        FWBOOTMGR => "{fwbootmgr}",
        "{b2721d73-1db4-4c62-bf78-c548a880142d}" => "{memdiag}",
        "{466f5a88-0af2-4f76-9038-095b170dc21c}" => "{ntldr}",
        "{5189b25c-5558-4bf2-bca4-289b11bd29e2}" => "{badmemory}",
        "{1afa9c49-16ab-4a5c-901b-212802da9460}" => "{bootloadersettings}",
        "{4636856e-540f-4170-a130-a84776f4c654}" => "{dbgsettings}",
        "{0ce4991b-e6b3-4b16-b23c-5e0d9250e5d9}" => "{emssettings}",
        "{7ea2e1ac-2e61-4728-aaa3-896d9d0a9f0e}" => "{globalsettings}",
        "{7ff607e0-4395-11db-b0de-0800200c9a66}" => "{hypervisorsettings}",
        "{6efb52bf-1766-41db-a6b3-0ee5eff72bd7}" => "{resumeloadersettings}",
        "{313e8eed-7098-4586-a9bf-309c61f8d449}" => "{kerneldbgsettings}",
        _ => return None,
    })
}

/// Tipo do objeto → (chave, rótulo). `None` para objetos que não são aplicativos de inicialização
/// (configurações herdadas e opções de dispositivo), que não aparecem como entradas.
pub fn kind_of(object_type: Option<u32>) -> Option<(&'static str, String)> {
    let t = match object_type {
        Some(t) => t,
        None => return Some(("unknown", "Tipo não informado".into())),
    };
    if t >> 28 != 1 {
        return None; // 2 = configurações herdadas, 3 = dispositivo
    }
    Some(match t {
        0x1010_0001 => ("fwbootmgr", "Gerenciador de inicialização do firmware".into()),
        0x1010_0002 => ("bootmgr", "Gerenciador de Inicialização do Windows".into()),
        0x1020_0003 => ("osloader", "Carregador do Windows".into()),
        0x1020_0004 => ("resume", "Retomada da hibernação".into()),
        0x1020_0005 => ("memdiag", "Diagnóstico de Memória do Windows".into()),
        0x1030_0006 => ("legacy", "Carregador legado (NTLDR)".into()),
        0x1030_0007 => ("legacy", "Carregador de instalação legado".into()),
        0x1040_0008 => ("bootsector", "Setor de inicialização".into()),
        0x101F_FFFF => ("firmware", "Entrada do firmware (UEFI)".into()),
        other => ("app", format!("Aplicativo de inicialização (tipo 0x{other:08X})")),
    })
}

fn element<'a>(o: &'a RawObject, id: u32) -> Option<&'a RawValue> {
    o.elements.iter().find(|(e, _)| *e == id).map(|(_, v)| v)
}

fn as_string(v: Option<&RawValue>) -> Option<String> {
    match v? {
        RawValue::Sz(s) => {
            let s = s.trim();
            (!s.is_empty()).then(|| s.to_string())
        }
        _ => None,
    }
}

pub(super) fn as_list(v: Option<&RawValue>) -> Vec<String> {
    match v {
        Some(RawValue::MultiSz(l)) => l.iter().filter_map(|s| normalize_guid(s)).collect(),
        Some(RawValue::Sz(s)) => normalize_guid(s).into_iter().collect(),
        _ => Vec::new(),
    }
}

/// Inteiro BCD: REG_BINARY de 8 bytes little-endian (aceita REG_DWORD também).
fn as_integer(v: Option<&RawValue>) -> Option<u64> {
    match v? {
        RawValue::Binary(b) if b.len() == 8 => Some(u64::from_le_bytes(b[..8].try_into().ok()?)),
        RawValue::Binary(b) if b.len() == 4 => Some(u32::from_le_bytes(b[..4].try_into().ok()?) as u64),
        RawValue::Dword(d) => Some(*d as u64),
        _ => None,
    }
}

/// Decodifica os bytes de um valor do registro conforme o tipo (REG_SZ=1, REG_BINARY=3, REG_DWORD=4, REG_MULTI_SZ=7).
pub fn decode_reg_value(reg_type: u32, data: &[u8]) -> Option<RawValue> {
    let utf16 = || -> Vec<u16> { data.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect() };
    match reg_type {
        1 | 2 => {
            let w = utf16();
            let end = w.iter().position(|&c| c == 0).unwrap_or(w.len());
            Some(RawValue::Sz(String::from_utf16_lossy(&w[..end])))
        }
        3 => Some(RawValue::Binary(data.to_vec())),
        4 if data.len() >= 4 => Some(RawValue::Dword(u32::from_le_bytes([data[0], data[1], data[2], data[3]]))),
        7 => {
            let w = utf16();
            let items = w
                .split(|&c| c == 0)
                .filter(|s| !s.is_empty())
                .map(String::from_utf16_lossy)
                .collect();
            Some(RawValue::MultiSz(items))
        }
        _ => None,
    }
}

/// Nome da subchave de elemento ("12000004") → ID.
pub fn parse_element_id(name: &str) -> Option<u32> {
    (name.len() == 8).then(|| u32::from_str_radix(name, 16).ok()).flatten()
}

/// Monta as entradas a partir dos objetos lidos. `current_id`: identificador da inicialização atual.
pub fn build_store(objects: &[RawObject], current_id: Option<&str>) -> ParsedStore {
    let by_id = |id: &str| objects.iter().find(|o| normalize_guid(&o.guid).as_deref() == Some(id));
    let bootmgr = by_id(BOOTMGR);
    let fwbootmgr = by_id(FWBOOTMGR);
    let default_id = bootmgr.and_then(|b| as_string(element(b, EL_DEFAULT))).and_then(|s| normalize_guid(&s));
    let menu = bootmgr.map(|b| as_list(element(b, EL_DISPLAY_ORDER))).unwrap_or_default();
    let tools = bootmgr.map(|b| as_list(element(b, EL_TOOLS_ORDER))).unwrap_or_default();
    let fw_order = fwbootmgr.map(|b| as_list(element(b, EL_DISPLAY_ORDER))).unwrap_or_default();
    let timeout_seconds = bootmgr.and_then(|b| as_integer(element(b, EL_TIMEOUT)));
    let pos = |list: &[String], id: &str| list.iter().position(|x| x == id).map(|p| p as u32 + 1);

    let mut hidden = 0u32;
    let mut entries: Vec<BootEntry> = Vec::new();
    for o in objects {
        let Some(id) = normalize_guid(&o.guid) else {
            hidden += 1; // subchave que não é um GUID: ignorada
            continue;
        };
        let Some((kind, kind_label)) = kind_of(o.object_type) else {
            hidden += 1;
            continue;
        };
        if entries.iter().any(|e| e.id == id) {
            continue;
        }
        entries.push(BootEntry {
            alias: alias_of(&id),
            description: as_string(element(o, EL_DESCRIPTION)),
            kind,
            kind_label,
            object_type: o.object_type,
            path: as_string(element(o, EL_APP_PATH)),
            system_root: as_string(element(o, EL_SYSTEM_ROOT)),
            is_default: default_id.as_deref() == Some(id.as_str()),
            menu_position: pos(&menu, &id),
            firmware_position: pos(&fw_order, &id),
            in_tools_menu: tools.contains(&id),
            is_current: current_id == Some(id.as_str()),
            removable: false,
            protections: Vec::new(),
            role: None,
            id,
        });
    }

    // Ordem: gerenciadores primeiro; depois o menu do Windows; depois o restante (firmware na ordem do firmware).
    let rank = |e: &BootEntry| -> (u8, u32, String) {
        match (e.kind, e.menu_position, e.firmware_position) {
            ("bootmgr", _, _) => (0, 0, String::new()),
            ("fwbootmgr", _, _) => (1, 0, String::new()),
            (_, Some(p), _) => (2, p, String::new()),
            (_, None, _) if e.in_tools_menu => (3, 0, e.id.clone()),
            (_, None, Some(p)) => (5, p, String::new()),
            _ => (4, 0, e.description.clone().unwrap_or_default().to_lowercase()),
        }
    };
    entries.sort_by_key(rank);
    let current_found = current_id.is_some_and(|c| entries.iter().any(|e| e.id == c));
    super::protect::apply(objects, &mut entries, current_found);
    ParsedStore { entries, default_id, timeout_seconds, hidden_objects: hidden, current_found }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OS1: &str = "{12345678-9abc-4def-8123-456789abcdef}";
    const OS2: &str = "{11111111-2222-3333-4444-555555555555}";
    const FW1: &str = "{aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee}";
    const MEMDIAG: &str = "{b2721d73-1db4-4c62-bf78-c548a880142d}";

    fn obj(guid: &str, t: u32, els: Vec<(u32, RawValue)>) -> RawObject {
        RawObject { guid: guid.to_string(), object_type: Some(t), elements: els }
    }
    fn sz(s: &str) -> RawValue {
        RawValue::Sz(s.into())
    }
    fn multi(l: &[&str]) -> RawValue {
        RawValue::MultiSz(l.iter().map(|s| s.to_string()).collect())
    }

    /// Armazenamento sintético típico de UEFI com dois Windows, firmware e memdiag.
    fn store() -> Vec<RawObject> {
        vec![
            obj(&OS2.to_uppercase(), 0x1020_0003, vec![(EL_DESCRIPTION, sz("Windows 10 (antigo)")), (EL_APP_PATH, sz(r"\Windows\system32\winload.efi")), (EL_SYSTEM_ROOT, sz(r"\Windows"))]),
            obj(BOOTMGR, 0x1010_0002, vec![
                (EL_DESCRIPTION, sz("Windows Boot Manager")),
                (EL_DEFAULT, sz(&OS1.to_uppercase())),
                (EL_DISPLAY_ORDER, multi(&[OS1, OS2])),
                (EL_TOOLS_ORDER, multi(&[MEMDIAG])),
                (EL_TIMEOUT, RawValue::Binary(30u64.to_le_bytes().to_vec())),
            ]),
            obj(OS1, 0x1020_0003, vec![(EL_DESCRIPTION, sz("Windows 11")), (EL_APP_PATH, sz(r"\WINDOWS\system32\winload.efi"))]),
            obj(FWBOOTMGR, 0x1010_0001, vec![(EL_DISPLAY_ORDER, multi(&[BOOTMGR, FW1]))]),
            obj(FW1, 0x101F_FFFF, vec![(EL_DESCRIPTION, sz("UEFI: Pendrive USB"))]),
            obj(MEMDIAG, 0x1020_0005, vec![(EL_DESCRIPTION, sz("Diagnóstico de Memória do Windows"))]),
            obj("{7ea2e1ac-2e61-4728-aaa3-896d9d0a9f0e}", 0x2010_0000, vec![]), // {globalsettings}: oculto
            obj("{99999999-0000-0000-0000-000000000000}", 0x3000_0000, vec![]), // dispositivo: oculto
        ]
    }

    #[test]
    fn armazenamento_tipico() {
        let s = build_store(&store(), Some(OS1));
        let ids: Vec<&str> = s.entries.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, vec![BOOTMGR, FWBOOTMGR, OS1, OS2, MEMDIAG, FW1]);
        assert_eq!(s.hidden_objects, 2);
        assert_eq!(s.default_id.as_deref(), Some(OS1));
        assert_eq!(s.timeout_seconds, Some(30));
        assert!(s.current_found);
        let os1 = &s.entries[2];
        assert!(os1.is_current && os1.is_default);
        assert_eq!((os1.menu_position, os1.kind, os1.description.as_deref()), (Some(1), "osloader", Some("Windows 11")));
        let os2 = &s.entries[3];
        assert!(!os2.is_current && !os2.is_default);
        assert_eq!(os2.menu_position, Some(2));
        assert_eq!(os2.system_root.as_deref(), Some(r"\Windows"));
        assert!(s.entries[4].in_tools_menu);
        assert_eq!(s.entries[4].alias, Some("{memdiag}"));
        let fw = &s.entries[5];
        assert_eq!((fw.kind, fw.firmware_position), ("firmware", Some(2)));
        assert_eq!(s.entries[0].alias, Some("{bootmgr}"));
        assert_eq!(s.entries[0].firmware_position, Some(1));
    }

    #[test]
    fn entrada_atual_ausente_ou_desconhecida() {
        let s = build_store(&store(), Some("{00000000-0000-0000-0000-000000000001}"));
        assert!(!s.current_found);
        assert!(s.entries.iter().all(|e| !e.is_current));
        let n = build_store(&store(), None);
        assert!(!n.current_found && n.entries.iter().all(|e| !e.is_current));
    }

    #[test]
    fn armazenamento_vazio_ou_sem_bootmgr() {
        let s = build_store(&[], None);
        assert!(s.entries.is_empty());
        assert_eq!((s.default_id, s.timeout_seconds, s.hidden_objects), (None, None, 0));
        let only_os = build_store(&[obj(OS1, 0x1020_0003, vec![])], Some(OS1));
        assert_eq!(only_os.entries.len(), 1);
        assert_eq!(only_os.entries[0].description, None, "sem descrição: None, nunca texto inventado");
        assert_eq!(only_os.entries[0].menu_position, None);
        assert!(!only_os.entries[0].is_default);
    }

    #[test]
    fn dados_incompletos_ou_estranhos() {
        let objs = vec![
            RawObject { guid: OS1.into(), object_type: None, elements: vec![(EL_DESCRIPTION, sz("   "))] }, // tipo ausente, descrição vazia
            obj("nao-e-guid", 0x1020_0003, vec![]),
            obj(OS2, 0x1020_0003, vec![(EL_DESCRIPTION, RawValue::Dword(5))]), // tipo de valor errado
            obj(BOOTMGR, 0x1010_0002, vec![(EL_DEFAULT, sz("lixo")), (EL_DISPLAY_ORDER, multi(&["lixo", OS2])), (EL_TIMEOUT, RawValue::Binary(vec![1, 2, 3]))]),
            obj(OS2, 0x1020_0003, vec![]), // duplicado
            obj(FW1, 0x1077_7777, vec![]), // aplicativo de tipo desconhecido
        ];
        let s = build_store(&objs, None);
        assert_eq!(s.hidden_objects, 1, "só o não-GUID");
        assert_eq!(s.entries.len(), 4);
        let first = s.entries.iter().find(|e| e.id == OS1).unwrap();
        assert_eq!((first.kind, first.description.as_deref()), ("unknown", None));
        assert_eq!(s.entries.iter().find(|e| e.id == OS2).unwrap().description, None);
        assert_eq!(s.default_id, None);
        assert_eq!(s.timeout_seconds, None);
        assert_eq!(s.entries.iter().find(|e| e.id == OS2).unwrap().menu_position, Some(1), "item inválido da lista é ignorado");
        assert!(s.entries.iter().find(|e| e.id == FW1).unwrap().kind_label.contains("0x10777777"));
    }

    #[test]
    fn guids() {
        assert_eq!(normalize_guid("{12345678-9ABC-4DEF-8123-456789ABCDEF}").as_deref(), Some(OS1));
        assert_eq!(normalize_guid(" {12345678-9abc-4def-8123-456789abcdef} ").as_deref(), Some(OS1));
        for bad in ["", "{}", "12345678-9abc-4def-8123-456789abcdef", "{12345678-9abc-4def-8123-456789abcde}", "{g2345678-9abc-4def-8123-456789abcdef}"] {
            assert_eq!(normalize_guid(bad), None, "{bad}");
        }
        // Mesmo GUID (fictício) em bytes, no formato do Windows (Data1..3 little-endian).
        let b = [0x78, 0x56, 0x34, 0x12, 0xbc, 0x9a, 0xef, 0x4d, 0x81, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef];
        assert_eq!(guid_from_bytes(&b).as_deref(), Some(OS1));
        assert_eq!(guid_from_bytes(&[0u8; 16]), None, "GUID zerado = não informado");
        assert_eq!(guid_from_bytes(&[1u8; 8]), None);
    }

    #[test]
    fn decodificacao_dos_valores_do_registro() {
        let w = |s: &str| s.encode_utf16().flat_map(|c| c.to_le_bytes()).collect::<Vec<u8>>();
        let mut sz_bytes = w("Windows 11");
        sz_bytes.extend([0, 0]);
        assert_eq!(decode_reg_value(1, &sz_bytes), Some(sz("Windows 11")));
        let mut m = w(OS1);
        m.extend([0, 0]);
        m.extend(w(OS2));
        m.extend([0, 0, 0, 0]);
        assert_eq!(decode_reg_value(7, &m), Some(multi(&[OS1, OS2])));
        assert_eq!(decode_reg_value(4, &[30, 0, 0, 0]), Some(RawValue::Dword(30)));
        assert_eq!(decode_reg_value(4, &[30]), None);
        assert_eq!(decode_reg_value(3, &[1, 2]), Some(RawValue::Binary(vec![1, 2])));
        assert_eq!(decode_reg_value(11, &[0; 8]), None, "QWORD não é usado pelo BCD");
        assert_eq!(decode_reg_value(1, &[]), Some(sz("")));
        assert_eq!(parse_element_id("12000004"), Some(EL_DESCRIPTION));
        assert_eq!(parse_element_id("1200004"), None);
        assert_eq!(parse_element_id("Element"), None);
    }

    #[test]
    fn tipos_de_objeto() {
        assert_eq!(kind_of(Some(0x2010_0000)), None);
        assert_eq!(kind_of(Some(0x3000_0000)), None);
        assert_eq!(kind_of(Some(0x1020_0003)).unwrap().0, "osloader");
        assert_eq!(kind_of(Some(0x101F_FFFF)).unwrap().0, "firmware");
        assert_eq!(kind_of(None).unwrap().0, "unknown");
    }
}
