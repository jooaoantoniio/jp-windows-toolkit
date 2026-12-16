//! A1 — Favoritos dos navegadores: localiza (SOMENTE LEITURA) os perfis e os arquivos de favoritos.
//!
//! - As pastas de dados vêm das pastas conhecidas do Windows (AppData Local/Roaming do usuário atual),
//!   nunca de caminhos fixos; a interface envia só ids de uma lista fixa de navegadores.
//! - Perfis: Chromium (Chrome, Edge, Brave, Vivaldi) pelo `Local State` + pastas `Default`/`Profile N`;
//!   Opera e Opera GX têm um único perfil (a própria pasta de dados); Firefox pelo `profiles.ini` + `Profiles\*`.
//! - Só arquivos de favoritos são listados (nada de cache, cookies, senhas ou temporários):
//!   Chromium `Bookmarks` e `Bookmarks.bak`; Firefox `places.sqlite` (favoritos e histórico; o `-wal` traz o
//!   que ainda não foi gravado no arquivo principal), `favicons.sqlite` e as cópias automáticas de
//!   `bookmarkbackups\` (restauráveis pelo menu Favoritos > Gerenciar > Importar e backup > Restaurar).
//! - Nomes de perfil lidos de arquivos (Local State/profiles.ini) só viram pasta no backup se forem um
//!   único nome de pasta válido (sem `\`, `/`, `:` nem `..`); links e junções são ignorados.
//! A cópia em si é feita em `mod.rs`, pelo mesmo `Copier` das pastas do usuário.

use serde::Serialize;
use std::path::{Path, PathBuf};

/// Pasta (dentro da pasta do backup) onde ficam os favoritos, organizados por navegador e perfil.
pub const FAVORITES_DIR: &str = "Favoritos_Navegadores";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Base {
    /// `%LOCALAPPDATA%` do usuário atual.
    Local,
    /// `%APPDATA%` do usuário atual.
    Roaming,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    /// Pasta "User Data" com vários perfis (Default, Profile 1…).
    Chromium,
    /// Chromium com um único perfil na própria pasta de dados (Opera).
    ChromiumSingle,
    Firefox,
}

#[derive(Debug)]
pub struct BrowserDef {
    pub id: &'static str,
    pub label: &'static str,
    /// Nome da pasta do navegador dentro de `Favoritos_Navegadores`.
    pub dir_name: &'static str,
    pub base: Base,
    /// Pasta de dados relativa à `base`.
    pub rel: &'static str,
    pub kind: Kind,
    /// Executável registrado em "App Paths" (indica que o navegador está instalado).
    pub exe: &'static str,
}

pub const BROWSERS: [BrowserDef; 7] = [
    BrowserDef { id: "chrome", label: "Google Chrome", dir_name: "Google_Chrome", base: Base::Local, rel: r"Google\Chrome\User Data", kind: Kind::Chromium, exe: "chrome.exe" },
    BrowserDef { id: "edge", label: "Microsoft Edge", dir_name: "Microsoft_Edge", base: Base::Local, rel: r"Microsoft\Edge\User Data", kind: Kind::Chromium, exe: "msedge.exe" },
    BrowserDef { id: "firefox", label: "Mozilla Firefox", dir_name: "Mozilla_Firefox", base: Base::Roaming, rel: r"Mozilla\Firefox", kind: Kind::Firefox, exe: "firefox.exe" },
    BrowserDef { id: "brave", label: "Brave", dir_name: "Brave", base: Base::Local, rel: r"BraveSoftware\Brave-Browser\User Data", kind: Kind::Chromium, exe: "brave.exe" },
    BrowserDef { id: "vivaldi", label: "Vivaldi", dir_name: "Vivaldi", base: Base::Local, rel: r"Vivaldi\User Data", kind: Kind::Chromium, exe: "vivaldi.exe" },
    BrowserDef { id: "opera", label: "Opera", dir_name: "Opera", base: Base::Roaming, rel: r"Opera Software\Opera Stable", kind: Kind::ChromiumSingle, exe: "opera.exe" },
    BrowserDef { id: "opera-gx", label: "Opera GX", dir_name: "Opera_GX", base: Base::Roaming, rel: r"Opera Software\Opera GX Stable", kind: Kind::ChromiumSingle, exe: "opera_gx.exe" },
];

pub fn browser_def(id: &str) -> Option<&'static BrowserDef> {
    BROWSERS.iter().find(|b| b.id == id)
}

/// Remove repetições; `Err` com o primeiro id desconhecido.
pub fn normalize_browser_ids(ids: &[String]) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = Vec::new();
    for id in ids {
        if browser_def(id).is_none() {
            return Err(format!("Navegador desconhecido: \"{id}\"."));
        }
        if !out.contains(id) {
            out.push(id.clone());
        }
    }
    Ok(out)
}

/// Um único nome de pasta, sem separadores nem `..` (nomes vindos de arquivos do navegador).
pub fn safe_component(name: &str) -> bool {
    let n = name.trim();
    !n.is_empty()
        && n.len() <= 120
        && n != "."
        && n != ".."
        && !n.chars().any(|c| matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control())
}

/// Arquivo a copiar: origem e caminho relativo dentro da pasta do perfil no backup.
#[derive(Debug, Clone)]
pub struct BookmarkFile {
    pub src: PathBuf,
    pub rel: PathBuf,
    pub bytes: u64,
}

#[derive(Debug, Clone)]
pub struct ProfilePlan {
    /// Nome REAL da pasta do perfil (ex.: "Default", "Profile 1", "abcd1234.default-release"): preservado no backup.
    pub dir: String,
    /// Nome exibido pelo navegador (ex.: "Pessoa 1", "default-release").
    pub name: String,
    pub files: Vec<BookmarkFile>,
}

#[derive(Debug, Clone)]
pub struct BrowserPlan {
    pub def: &'static BrowserDef,
    pub installed: bool,
    pub data_path: Option<PathBuf>,
    /// Perfis COM favoritos.
    pub profiles: Vec<ProfilePlan>,
    /// Perfis encontrados sem nenhum arquivo de favoritos.
    pub empty_profiles: u64,
}

impl BrowserPlan {
    /// `found` (há favoritos), `no-bookmarks` (instalado ou com dados, mas sem favoritos) ou `not-installed`.
    pub fn status(&self) -> &'static str {
        if !self.profiles.is_empty() {
            "found"
        } else if self.installed || self.data_path.is_some() {
            "no-bookmarks"
        } else {
            "not-installed"
        }
    }
    pub fn files(&self) -> u64 {
        self.profiles.iter().map(|p| p.files.len() as u64).sum()
    }
    pub fn bytes(&self) -> u64 {
        self.profiles.iter().flat_map(|p| &p.files).map(|f| f.bytes).sum()
    }
}

/// Ambiente (injetável nos testes): pastas AppData e "está instalado?".
pub struct BrowserEnv<'a> {
    pub base: &'a dyn Fn(Base) -> Option<PathBuf>,
    pub installed: &'a dyn Fn(&str) -> bool,
}

/// Pasta comum (não link/junção)?
fn is_real_dir(p: &Path) -> bool {
    std::fs::symlink_metadata(p).map(|m| m.is_dir() && !m.file_type().is_symlink()).unwrap_or(false)
}

/// Arquivo comum (não link) e seu tamanho.
fn real_file(p: &Path) -> Option<u64> {
    std::fs::symlink_metadata(p).ok().filter(|m| m.is_file() && !m.file_type().is_symlink()).map(|m| m.len())
}

fn push_file(out: &mut Vec<BookmarkFile>, src: PathBuf, rel: &str) {
    if let Some(bytes) = real_file(&src) {
        out.push(BookmarkFile { src, rel: PathBuf::from(rel), bytes });
    }
}

/// Perfis de um navegador Chromium: os do `Local State` (com o nome exibido) e as pastas Default/Profile N.
pub fn chromium_profiles(user_data: &Path) -> Vec<(String, String)> {
    let mut list: Vec<(String, String)> = Vec::new();
    if let Ok(text) = std::fs::read_to_string(user_data.join("Local State")) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(text.trim_start_matches('\u{feff}')) {
            if let Some(cache) = v.pointer("/profile/info_cache").and_then(|c| c.as_object()) {
                for (dir, info) in cache {
                    if !safe_component(dir) {
                        continue;
                    }
                    let name = info.get("name").and_then(|n| n.as_str()).map(str::trim).filter(|n| !n.is_empty()).unwrap_or(dir);
                    list.push((dir.clone(), name.to_string()));
                }
            }
        }
    }
    if let Ok(entries) = std::fs::read_dir(user_data) {
        for e in entries.flatten() {
            let dir = e.file_name().to_string_lossy().into_owned();
            let candidate = dir == "Default" || dir.starts_with("Profile ");
            if candidate && safe_component(&dir) && !list.iter().any(|(d, _)| d.eq_ignore_ascii_case(&dir)) {
                list.push((dir.clone(), dir));
            }
        }
    }
    // Default primeiro, depois Profile 1, Profile 2… (ordem numérica).
    let key = |d: &str| -> (u8, u64, String) {
        if d == "Default" {
            (0, 0, String::new())
        } else if let Some(n) = d.strip_prefix("Profile ").and_then(|n| n.trim().parse::<u64>().ok()) {
            (1, n, String::new())
        } else {
            (2, 0, d.to_lowercase())
        }
    };
    list.sort_by_key(|(d, _)| key(d));
    list
}

/// Perfis do Firefox: os do `profiles.ini` (Name/Path/IsRelative) e as pastas em `Profiles\`.
pub fn firefox_profiles(root: &Path) -> Vec<(PathBuf, String)> {
    let mut list: Vec<(PathBuf, String)> = Vec::new();
    let same = |a: &Path, b: &Path| a.to_string_lossy().replace('/', "\\").trim_end_matches('\\').eq_ignore_ascii_case(b.to_string_lossy().replace('/', "\\").trim_end_matches('\\'));
    if let Ok(ini) = std::fs::read_to_string(root.join("profiles.ini")) {
        for section in parse_profiles_ini(&ini) {
            let Some(path) = section.path else { continue };
            let p = if section.relative {
                // Caminho relativo nunca pode sair da pasta do Firefox.
                if path.split(['/', '\\']).any(|c| c == ".." || c.contains(':')) {
                    continue;
                }
                root.join(path.replace('/', "\\"))
            } else {
                PathBuf::from(path)
            };
            if !list.iter().any(|(q, _)| same(q, &p)) {
                let name = section.name.unwrap_or_else(|| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
                list.push((p, name));
            }
        }
    }
    if let Ok(entries) = std::fs::read_dir(root.join("Profiles")) {
        for e in entries.flatten() {
            let p = e.path();
            if is_real_dir(&p) && !list.iter().any(|(q, _)| same(q, &p)) {
                let name = e.file_name().to_string_lossy().into_owned();
                list.push((p, name));
            }
        }
    }
    list
}

#[derive(Debug, Default, PartialEq)]
pub struct IniProfile {
    pub name: Option<String>,
    pub path: Option<String>,
    pub relative: bool,
}

/// Seções `[ProfileN]` do profiles.ini (outras seções, como `[Install…]` e `[General]`, são ignoradas).
pub fn parse_profiles_ini(text: &str) -> Vec<IniProfile> {
    let mut out: Vec<IniProfile> = Vec::new();
    let mut current: Option<IniProfile> = None;
    for raw in text.lines() {
        let line = raw.trim().trim_start_matches('\u{feff}');
        if line.starts_with('[') && line.ends_with(']') {
            if let Some(p) = current.take() {
                out.push(p);
            }
            let name = &line[1..line.len() - 1];
            if name.len() > 7 && name[..7].eq_ignore_ascii_case("Profile") {
                current = Some(IniProfile { relative: true, ..Default::default() });
            }
            continue;
        }
        let (Some(p), Some((k, v))) = (current.as_mut(), line.split_once('=')) else { continue };
        let v = v.trim();
        match k.trim().to_ascii_lowercase().as_str() {
            "name" if !v.is_empty() => p.name = Some(v.to_string()),
            "path" if !v.is_empty() => p.path = Some(v.to_string()),
            "isrelative" => p.relative = v != "0",
            _ => {}
        }
    }
    if let Some(p) = current {
        out.push(p);
    }
    out
}

fn chromium_files(profile_dir: &Path) -> Vec<BookmarkFile> {
    let mut files = Vec::new();
    for name in ["Bookmarks", "Bookmarks.bak"] {
        push_file(&mut files, profile_dir.join(name), name);
    }
    files
}

fn firefox_files(profile_dir: &Path) -> Vec<BookmarkFile> {
    let mut files = Vec::new();
    for name in ["places.sqlite", "places.sqlite-wal", "favicons.sqlite", "favicons.sqlite-wal"] {
        push_file(&mut files, profile_dir.join(name), name);
    }
    let backups = profile_dir.join("bookmarkbackups");
    if is_real_dir(&backups) {
        if let Ok(entries) = std::fs::read_dir(&backups) {
            let mut names: Vec<String> = entries.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| safe_component(n)).collect();
            names.sort();
            for n in names {
                push_file(&mut files, backups.join(&n), &format!("bookmarkbackups\\{n}"));
            }
        }
    }
    // Sem places.sqlite e sem cópias automáticas não há favoritos (só ícones não bastam).
    let has_bookmarks = files.iter().any(|f| f.rel == Path::new("places.sqlite") || f.rel.starts_with("bookmarkbackups"));
    if has_bookmarks {
        files
    } else {
        Vec::new()
    }
}

/// Localiza perfis e arquivos de favoritos de um navegador (somente leitura).
pub fn plan_browser(def: &'static BrowserDef, env: &BrowserEnv) -> BrowserPlan {
    let data = (env.base)(def.base).map(|b| b.join(def.rel)).filter(|p| is_real_dir(p));
    let installed = (env.installed)(def.exe);
    let mut plan = BrowserPlan { def, installed, data_path: data.clone(), profiles: Vec::new(), empty_profiles: 0 };
    let Some(data) = data else { return plan };
    let mut add = |dir: String, name: String, files: Vec<BookmarkFile>| {
        if files.is_empty() {
            plan.empty_profiles += 1;
        } else {
            plan.profiles.push(ProfilePlan { dir, name, files });
        }
    };
    match def.kind {
        Kind::Chromium => {
            for (dir, name) in chromium_profiles(&data) {
                let p = data.join(&dir);
                if is_real_dir(&p) {
                    add(dir, name, chromium_files(&p));
                }
            }
        }
        Kind::ChromiumSingle => {
            let dir = data.file_name().map(|n| n.to_string_lossy().into_owned()).filter(|d| safe_component(d)).unwrap_or_else(|| "Default".into());
            add(dir, def.label.to_string(), chromium_files(&data));
        }
        Kind::Firefox => {
            for (path, name) in firefox_profiles(&data) {
                let Some(dir) = path.file_name().map(|n| n.to_string_lossy().into_owned()).filter(|d| safe_component(d)) else { continue };
                if is_real_dir(&path) {
                    add(dir, name, firefox_files(&path));
                }
            }
        }
    }
    plan
}

// ---------------------------------------------------------------------------------------------
// Leitura para a interface
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileScan {
    pub dir: String,
    pub name: String,
    pub files: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserScan {
    pub id: &'static str,
    pub label: &'static str,
    /// `found`, `no-bookmarks` ou `not-installed`.
    pub status: &'static str,
    pub installed: bool,
    /// Pasta de dados do navegador (onde os perfis foram procurados).
    pub path: Option<String>,
    pub profiles: Vec<ProfileScan>,
    pub empty_profiles: u64,
    pub files: u64,
    pub bytes: u64,
}

pub fn scan(plan: &BrowserPlan) -> BrowserScan {
    BrowserScan {
        id: plan.def.id,
        label: plan.def.label,
        status: plan.status(),
        installed: plan.installed,
        path: plan.data_path.as_ref().map(|p| p.to_string_lossy().into_owned()),
        profiles: plan
            .profiles
            .iter()
            .map(|p| ProfileScan { dir: p.dir.clone(), name: p.name.clone(), files: p.files.len() as u64, bytes: p.files.iter().map(|f| f.bytes).sum() })
            .collect(),
        empty_profiles: plan.empty_profiles,
        files: plan.files(),
        bytes: plan.bytes(),
    }
}

/// Texto do LEIA-ME gravado em `Favoritos_Navegadores` (como restaurar).
pub fn readme(copied: &[(&'static BrowserDef, Vec<(String, String)>)]) -> String {
    let mut s = String::from("FAVORITOS DOS NAVEGADORES — cópia feita pelo Toolkit Técnico (Backup Usuário, A1)\n\n");
    s.push_str("Organização: <navegador>\\<pasta original do perfil>\\<arquivos de favoritos>.\n\n");
    for (def, profiles) in copied {
        s.push_str(&format!("{} ({})\n", def.label, def.dir_name));
        for (dir, name) in profiles {
            if dir == name {
                s.push_str(&format!("  - {dir}\n"));
            } else {
                s.push_str(&format!("  - {dir}  (perfil \"{name}\")\n"));
            }
        }
        s.push('\n');
    }
    s.push_str(
        "COMO RESTAURAR (com o navegador FECHADO)\n\
         - Chrome, Edge, Brave, Vivaldi e Opera: copie o arquivo \"Bookmarks\" para a pasta do perfil correspondente\n\
           (ex.: %LOCALAPPDATA%\\Google\\Chrome\\User Data\\Default) e abra o navegador. \"Bookmarks.bak\" é a cópia anterior.\n\
         - Firefox: menu Favoritos > Gerenciar favoritos > Importar e backup > Restaurar > Escolher arquivo, e selecione\n\
           o arquivo mais recente de \"bookmarkbackups\". Para levar também o histórico, copie places.sqlite e\n\
           favicons.sqlite para a pasta do perfil novo (apague antes os arquivos -wal e -shm que estiverem lá).\n",
    );
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("jp-toolkit-fav-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn ids_de_navegador_validados() {
        let v = |s: &[&str]| s.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(normalize_browser_ids(&v(&["chrome", "edge", "chrome"])).unwrap(), v(&["chrome", "edge"]));
        assert!(normalize_browser_ids(&v(&["chrome", "..\\x"])).is_err());
    }

    #[test]
    fn nomes_de_pasta_seguros() {
        for ok in ["Default", "Profile 1", "abcd1234.default-release", "Opera Stable"] {
            assert!(safe_component(ok), "{ok}");
        }
        for bad in ["", "..", ".", "a\\b", "a/b", "C:x", "a|b", "  "] {
            assert!(!safe_component(bad), "{bad:?}");
        }
    }

    #[test]
    fn profiles_ini_le_so_perfis() {
        let ini = "[Install308046B0AF4A39CB]\nDefault=Profiles/x.default-release\n\n[Profile1]\nName=default\nIsRelative=1\nPath=Profiles/y.default\n\n[Profile0]\nName=default-release\nIsRelative=0\nPath=D:\\FF\\z\n\n[General]\nVersion=2\n";
        let p = parse_profiles_ini(ini);
        assert_eq!(p.len(), 2);
        assert_eq!(p[0], IniProfile { name: Some("default".into()), path: Some("Profiles/y.default".into()), relative: true });
        assert_eq!(p[1], IniProfile { name: Some("default-release".into()), path: Some("D:\\FF\\z".into()), relative: false });
    }

    fn env_at<'a>(local: &'a Path, roaming: &'a Path) -> (impl Fn(Base) -> Option<PathBuf> + 'a, impl Fn(&str) -> bool) {
        (move |b: Base| Some(if b == Base::Local { local.to_path_buf() } else { roaming.to_path_buf() }), |exe: &str| exe == "msedge.exe")
    }

    #[test]
    fn chrome_perfis_pelo_local_state_e_pelas_pastas() {
        let d = temp("chrome");
        let (local, roaming) = (d.join("Local"), d.join("Roaming"));
        let ud = local.join(r"Google\Chrome\User Data");
        for p in ["Default", "Profile 1", "Profile 10", "Profile 2", "System Profile"] {
            std::fs::create_dir_all(ud.join(p)).unwrap();
        }
        std::fs::write(ud.join("Default").join("Bookmarks"), b"{}").unwrap();
        std::fs::write(ud.join("Default").join("Bookmarks.bak"), b"{ }").unwrap();
        std::fs::write(ud.join("Profile 2").join("Bookmarks"), b"{\"x\":1}").unwrap();
        std::fs::write(ud.join("Profile 10").join("Bookmarks"), b"{}").unwrap();
        std::fs::write(ud.join("Default").join("Cookies"), b"segredo").unwrap();
        // Local State com nome exibido e uma entrada maliciosa (não pode virar caminho).
        std::fs::write(ud.join("Local State"), r#"{"profile":{"info_cache":{"Default":{"name":"Pessoa 1"},"Profile 2":{"name":"Trabalho"},"..\\..\\Windows":{"name":"x"}}}}"#).unwrap();
        let (base, inst) = env_at(&local, &roaming);
        let plan = plan_browser(browser_def("chrome").unwrap(), &BrowserEnv { base: &base, installed: &inst });
        assert_eq!(plan.status(), "found");
        let dirs: Vec<_> = plan.profiles.iter().map(|p| (p.dir.as_str(), p.name.as_str(), p.files.len())).collect();
        assert_eq!(dirs, vec![("Default", "Pessoa 1", 2), ("Profile 2", "Trabalho", 1), ("Profile 10", "Profile 10", 1)]);
        assert_eq!(plan.empty_profiles, 1, "Profile 1 sem favoritos");
        assert!(plan.profiles.iter().flat_map(|p| &p.files).all(|f| f.rel.to_string_lossy().starts_with("Bookmarks")), "só arquivos de favoritos");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn firefox_perfis_relativos_absolutos_e_pastas() {
        let d = temp("firefox");
        let (local, roaming) = (d.join("Local"), d.join("Roaming"));
        let ff = roaming.join(r"Mozilla\Firefox");
        let a = ff.join(r"Profiles\aaaa.default-release");
        let b = ff.join(r"Profiles\bbbb.default");
        let ext = d.join("OutroDisco").join("cccc.trabalho");
        for p in [&a, &b, &ext] {
            std::fs::create_dir_all(p).unwrap();
        }
        std::fs::create_dir_all(a.join("bookmarkbackups")).unwrap();
        std::fs::write(a.join("places.sqlite"), vec![1u8; 100]).unwrap();
        std::fs::write(a.join("places.sqlite-wal"), vec![2u8; 10]).unwrap();
        std::fs::write(a.join("places.sqlite-shm"), vec![3u8; 10]).unwrap();
        std::fs::write(a.join("cookies.sqlite"), b"segredo").unwrap();
        std::fs::write(a.join("bookmarkbackups").join("bookmarks-2026-12-01.jsonlz4"), b"lz4").unwrap();
        std::fs::write(b.join("favicons.sqlite"), b"so icones").unwrap();
        std::fs::write(ext.join("places.sqlite"), b"p").unwrap();
        let ini = format!(
            "[Profile0]\nName=default-release\nIsRelative=1\nPath=Profiles/aaaa.default-release\n\n[Profile1]\nName=Trabalho\nIsRelative=0\nPath={}\n\n[Profile2]\nName=fuga\nIsRelative=1\nPath=../../Windows\n",
            ext.display()
        );
        std::fs::write(ff.join("profiles.ini"), ini).unwrap();
        let (base, inst) = env_at(&local, &roaming);
        let plan = plan_browser(browser_def("firefox").unwrap(), &BrowserEnv { base: &base, installed: &inst });
        let got: Vec<_> = plan.profiles.iter().map(|p| (p.dir.as_str(), p.name.as_str(), p.files.len())).collect();
        assert_eq!(got, vec![("aaaa.default-release", "default-release", 3), ("cccc.trabalho", "Trabalho", 1)]);
        assert_eq!(plan.empty_profiles, 1, "perfil só com ícones não tem favoritos");
        let rels: Vec<String> = plan.profiles[0].files.iter().map(|f| f.rel.to_string_lossy().into_owned()).collect();
        assert_eq!(rels, vec!["places.sqlite", "places.sqlite-wal", "bookmarkbackups\\bookmarks-2026-12-01.jsonlz4"]);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn nao_instalado_instalado_sem_favoritos_e_opera() {
        let d = temp("status");
        let (local, roaming) = (d.join("Local"), d.join("Roaming"));
        std::fs::create_dir_all(&local).unwrap();
        let opera = roaming.join(r"Opera Software\Opera Stable");
        std::fs::create_dir_all(&opera).unwrap();
        std::fs::write(opera.join("Bookmarks"), b"{}").unwrap();
        let (base, inst) = env_at(&local, &roaming);
        let env = BrowserEnv { base: &base, installed: &inst };
        assert_eq!(plan_browser(browser_def("chrome").unwrap(), &env).status(), "not-installed");
        assert_eq!(plan_browser(browser_def("edge").unwrap(), &env).status(), "no-bookmarks", "instalado (App Paths) sem pasta de dados");
        let o = plan_browser(browser_def("opera").unwrap(), &env);
        assert_eq!((o.status(), o.profiles[0].dir.as_str()), ("found", "Opera Stable"));
        let _ = std::fs::remove_dir_all(&d);
    }

    /// Leitura REAL dos navegadores deste PC (somente leitura): `cargo test --lib imprime_favoritos -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_favoritos() {
        let env = BrowserEnv { base: &super::super::win::app_data, installed: &super::super::win::app_installed };
        for b in &BROWSERS {
            println!("{:?}", scan(&plan_browser(b, &env)));
        }
    }
}
