//! Toolkit Técnico (JP Windows Toolkit) — executável ÚNICO (sem instalador) para Windows 10 e 11, de 32 e de 64 bits.
//!
//! Este programa é de 32 bits (roda em qualquer Windows). Os arquivos que ele precisa vão ANEXADOS ao final do
//! próprio .exe (não dentro do código: assim o programa de 32 bits continua leve na memória), nesta ordem:
//! app de 64 bits, app de 32 bits, instalador do WebView2 de 64 bits e de 32 bits. Um bloco no fim do arquivo
//! (`JPTKPAY1`) diz onde cada um começa. Ao abrir:
//! 1. descobre se o Windows é de 32 ou de 64 bits (em 64 bits usa o app de 64 bits, para `dism`, `pnputil`,
//!    `bcdedit` e o registro funcionarem sem o redirecionamento do WOW64);
//! 2. se o Windows não tem o WebView2 Runtime (a tela do app), instala o que vem embutido (sem internet);
//! 3. grava o app em `%ProgramData%\JP Windows Toolkit\bin` (plano B: `%TEMP%`), confere que o arquivo gravado é
//!    idêntico ao anexado, trava a escrita nele e o abre. Como este programa já pede administrador, o app herda a
//!    elevação (um único aviso do UAC).

#![cfg_attr(not(test), windows_subsystem = "windows")]

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::ptr::null_mut;
use windows_sys::Win32::System::Registry::{
    RegGetValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RRF_SUBKEY_WOW6432KEY, RRF_SUBKEY_WOW6464KEY,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_ICONINFORMATION, MB_OK};

const FILE_PREFIX: &str = "JP-Windows-Toolkit-";
const FILE_SHARE_READ: u32 = 1;
const MAGIC: &[u8; 8] = b"JPTKPAY1";
/// Cada bloco: deslocamento (u64) + tamanho (u64) + identificador de 16 caracteres hexadecimais.
const ENTRY_SIZE: usize = 8 + 8 + 16;
const ENTRIES: usize = 4;
const TRAILER_SIZE: usize = ENTRY_SIZE * ENTRIES + MAGIC.len();
/// Chave do WebView2 Runtime (Evergreen) no registro; o valor `pv` é a versão instalada.
const WEBVIEW2_KEY: &str = r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
/// `JP_WEBVIEW2_ONLINE=1` na compilação (vira `cfg(webview2_online)` no build.rs) (versões leves, .exe de um módulo): o bloco do WebView2 é o instalador
/// pequeno oficial da Microsoft (Evergreen Bootstrapper), que BAIXA o runtime. Sem ela, é o instalador completo (offline).
const WEBVIEW2_ONLINE: bool = cfg!(webview2_online);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Arch {
    X64,
    X86,
}

impl Arch {
    fn label(self) -> &'static str {
        match self {
            Arch::X64 => "x64",
            Arch::X86 => "x86",
        }
    }
    /// Campo `Machine` do cabeçalho PE do app dessa arquitetura.
    fn machine(self) -> u16 {
        match self {
            Arch::X64 => 0x8664,
            Arch::X86 => 0x014c,
        }
    }
}

/// Um bloco anexado ao final do .exe.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Entry {
    offset: u64,
    len: u64,
    /// Parte do SHA-256 (hexadecimal minúsculo), usada só no nome do arquivo gravado.
    id: [u8; 16],
}

impl Entry {
    fn id(&self) -> &str {
        std::str::from_utf8(&self.id).unwrap_or("0000000000000000")
    }
}

#[derive(Debug, PartialEq, Eq)]
struct Payloads {
    app_x64: Entry,
    app_x86: Entry,
    wv2_x64: Entry,
    wv2_x86: Entry,
}

impl Payloads {
    /// App da arquitetura, ou `None` se este pacote não o inclui (versão só de 64 bits: bloco com offset e tamanho 0).
    fn app(&self, a: Arch) -> Option<Entry> {
        let e = match a {
            Arch::X64 => self.app_x64,
            Arch::X86 => self.app_x86,
        };
        (e.len > 0).then_some(e)
    }
    /// Instalador do WebView2 da arquitetura, ou `None` se este pacote não o inclui.
    fn webview2(&self, a: Arch) -> Option<Entry> {
        let e = match a {
            Arch::X64 => self.wv2_x64,
            Arch::X86 => self.wv2_x86,
        };
        (e.len > 0).then_some(e)
    }
}

/// Interpreta o bloco do fim do arquivo. Recusa assinatura errada, tamanho zero e blocos fora do arquivo.
fn parse_trailer(trailer: &[u8], file_len: u64) -> io::Result<Payloads> {
    let bad = |m: &str| io::Error::new(io::ErrorKind::InvalidData, m.to_string());
    if trailer.len() != TRAILER_SIZE || &trailer[TRAILER_SIZE - MAGIC.len()..] != MAGIC {
        return Err(bad("o executável não tem os arquivos anexados"));
    }
    let data_end = file_len.checked_sub(TRAILER_SIZE as u64).ok_or_else(|| bad("arquivo menor que o bloco final"))?;
    let mut entries = [Entry { offset: 0, len: 0, id: [b'0'; 16] }; ENTRIES];
    for (i, e) in entries.iter_mut().enumerate() {
        let b = &trailer[i * ENTRY_SIZE..(i + 1) * ENTRY_SIZE];
        let offset = u64::from_le_bytes(b[0..8].try_into().unwrap());
        let len = u64::from_le_bytes(b[8..16].try_into().unwrap());
        let id: [u8; 16] = b[16..32].try_into().unwrap();
        // Bloco ausente (versão só de 64 bits): offset 0 e tamanho 0. Tamanho 0 com offset diferente de 0 é inválido.
        if len == 0 && offset != 0 {
            return Err(bad("bloco anexado vazio"));
        }
        if len > 0 && offset.checked_add(len).is_none_or(|end| end > data_end) {
            return Err(bad("bloco anexado fora do arquivo"));
        }
        if !id.iter().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(c)) {
            return Err(bad("identificador de bloco inválido"));
        }
        *e = Entry { offset, len, id };
    }
    Ok(Payloads { app_x64: entries[0], app_x86: entries[1], wv2_x64: entries[2], wv2_x86: entries[3] })
}

fn read_payloads<R: Read + Seek>(r: &mut R) -> io::Result<Payloads> {
    let len = r.seek(SeekFrom::End(0))?;
    if len < TRAILER_SIZE as u64 {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "o executável não tem os arquivos anexados"));
    }
    r.seek(SeekFrom::Start(len - TRAILER_SIZE as u64))?;
    let mut buf = vec![0u8; TRAILER_SIZE];
    r.read_exact(&mut buf)?;
    parse_trailer(&buf, len)
}

/// Arquitetura do WINDOWS (não deste processo). Um processo de 32 bits em Windows de 64 bits recebe
/// `PROCESSOR_ARCHITEW6432` com a arquitetura real. ARM64 usa o app de 64 bits (emulação x64 do Windows 11).
fn arch_from(env: impl Fn(&str) -> Option<String>) -> Arch {
    let real = env("PROCESSOR_ARCHITEW6432").or_else(|| env("PROCESSOR_ARCHITECTURE")).unwrap_or_default().to_ascii_uppercase();
    match real.as_str() {
        "AMD64" | "ARM64" => Arch::X64,
        _ => Arch::X86,
    }
}

fn app_name(arch: Arch, e: &Entry) -> String {
    format!("{FILE_PREFIX}app-{}-{}.exe", arch.label(), e.id())
}

fn webview2_name(arch: Arch, e: &Entry) -> String {
    format!("{FILE_PREFIX}webview2-{}-{}.exe", arch.label(), e.id())
}

fn env_dir(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// Pastas onde gravar, em ordem de preferência.
fn bin_dirs() -> Vec<PathBuf> {
    ["ProgramData", "TEMP"].iter().filter_map(|n| env_dir(n)).map(|p| p.join("JP Windows Toolkit").join("bin")).collect()
}

/// Posiciona a origem no início do bloco e devolve um leitor limitado ao tamanho dele.
fn range<'a, R: Read + Seek>(src: &'a mut R, e: &Entry) -> io::Result<io::Take<&'a mut R>> {
    src.seek(SeekFrom::Start(e.offset))?;
    Ok(Read::take(src, e.len))
}

/// Compara `len` bytes de dois leitores, em pedaços (os arquivos têm centenas de MB).
fn same_content(a: &mut impl Read, b: &mut impl Read, len: u64) -> io::Result<bool> {
    const CHUNK: usize = 1 << 20;
    let (mut ba, mut bb) = (vec![0u8; CHUNK], vec![0u8; CHUNK]);
    let mut left = len;
    while left > 0 {
        let n = (left as usize).min(CHUNK);
        for (r, buf) in [(&mut *a as &mut dyn Read, &mut ba), (&mut *b as &mut dyn Read, &mut bb)] {
            match r.read_exact(&mut buf[..n]) {
                Ok(()) => {}
                Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(false),
                Err(e) => return Err(e),
            }
        }
        if ba[..n] != bb[..n] {
            return Ok(false);
        }
        left -= n as u64;
    }
    Ok(true)
}

/// Garante em `dir` um arquivo com EXATAMENTE os bytes do bloco (reaproveita o idêntico).
fn ensure_file<R: Read + Seek>(src: &mut R, e: &Entry, dir: &Path, name: &str) -> io::Result<PathBuf> {
    fs::create_dir_all(dir)?;
    let path = dir.join(name);
    if let Ok(mut f) = File::open(&path) {
        if f.metadata().is_ok_and(|m| m.len() == e.len) && same_content(&mut f, &mut range(src, e)?, e.len)? {
            return Ok(path);
        }
    }
    let _ = fs::remove_file(&path);
    let partial = dir.join(format!("{name}.partial"));
    let copied = (|| {
        let mut out = File::create(&partial)?;
        let n = io::copy(&mut range(src, e)?, &mut out)?;
        out.flush()?;
        Ok::<u64, io::Error>(n)
    })();
    match copied {
        Ok(n) if n == e.len => {}
        Ok(_) => {
            let _ = fs::remove_file(&partial);
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "bloco anexado incompleto"));
        }
        Err(err) => {
            let _ = fs::remove_file(&partial);
            return Err(err);
        }
    }
    fs::rename(&partial, &path).inspect_err(|_| {
        let _ = fs::remove_file(&partial);
    })?;
    Ok(path)
}

/// Abre o arquivo travando a escrita e confere que é idêntico ao bloco. Enquanto o retorno existir, ninguém altera o arquivo.
fn open_locked<R: Read + Seek>(src: &mut R, e: &Entry, path: &Path) -> io::Result<File> {
    let mut guard = OpenOptions::new().read(true).share_mode(FILE_SHARE_READ).open(path)?;
    if guard.metadata()?.len() != e.len || !same_content(&mut guard, &mut range(src, e)?, e.len)? {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "o arquivo gravado não é idêntico ao anexado (foi alterado)"));
    }
    Ok(guard)
}

/// Confere que o bloco é um executável do Windows e devolve o campo `Machine` do cabeçalho PE.
fn pe_machine<R: Read + Seek>(src: &mut R, e: &Entry) -> io::Result<u16> {
    let bad = || io::Error::new(io::ErrorKind::InvalidData, "o bloco não é um executável do Windows");
    let mut mz = [0u8; 2];
    src.seek(SeekFrom::Start(e.offset))?;
    src.read_exact(&mut mz)?;
    if &mz != b"MZ" {
        return Err(bad());
    }
    let mut at = [0u8; 4];
    src.seek(SeekFrom::Start(e.offset + 0x3c))?;
    src.read_exact(&mut at)?;
    let pe = u64::from(u32::from_le_bytes(at));
    if pe + 6 > e.len {
        return Err(bad());
    }
    let mut head = [0u8; 6];
    src.seek(SeekFrom::Start(e.offset + pe))?;
    src.read_exact(&mut head)?;
    if &head[..4] != b"PE\0\0" {
        return Err(bad());
    }
    Ok(u16::from_le_bytes([head[4], head[5]]))
}

/// Remove cópias de versões anteriores (as que estão em uso não saem; sem problema).
fn remove_old(dir: &Path, keep: &str) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with(FILE_PREFIX) && name != keep && (name.ends_with(".exe") || name.ends_with(".partial")) {
            let _ = fs::remove_file(e.path());
        }
    }
}

/// Tenta a operação em cada pasta candidata até uma funcionar.
fn try_dirs<T>(mut f: impl FnMut(&Path) -> io::Result<T>) -> Result<T, String> {
    let mut last = String::from("nenhuma pasta disponível para gravar o programa");
    for dir in bin_dirs() {
        match f(&dir) {
            Ok(v) => return Ok(v),
            Err(e) => last = format!("{}: {e}", dir.display()),
        }
    }
    Err(last)
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Versão válida do WebView2 (vazia ou "0.0.0.0" significa que não há runtime).
fn is_valid_version(v: &str) -> bool {
    let v = v.trim();
    !v.is_empty() && v != "0.0.0.0"
}

/// Lê `pv` em UMA visão do registro (`view`: RRF_SUBKEY_WOW6464KEY, RRF_SUBKEY_WOW6432KEY ou 0).
fn registry_pv(root: HKEY, view: u32) -> Option<String> {
    let (sub, name) = (wide(WEBVIEW2_KEY), wide("pv"));
    let flags = RRF_RT_REG_SZ | view;
    let mut size = 0u32;
    if unsafe { RegGetValueW(root, sub.as_ptr(), name.as_ptr(), flags, null_mut(), null_mut(), &mut size) } != 0 || size == 0 {
        return None;
    }
    let mut buf = vec![0u16; size as usize / 2 + 1];
    let mut size2 = (buf.len() * 2) as u32;
    if unsafe { RegGetValueW(root, sub.as_ptr(), name.as_ptr(), flags, null_mut(), buf.as_mut_ptr().cast(), &mut size2) } != 0 {
        return None;
    }
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    Some(String::from_utf16_lossy(&buf[..end]))
}

/// O WebView2 se registra em `WOW6432Node` nos Windows de 64 bits e no caminho normal nos de 32 bits.
/// Consulta as duas visões do registro (em Windows de 32 bits as marcas WOW são ignoradas), então o resultado
/// não depende de este processo ser de 32 ou de 64 bits.
fn webview2_installed() -> bool {
    [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER]
        .into_iter()
        .flat_map(|root| [RRF_SUBKEY_WOW6464KEY, RRF_SUBKEY_WOW6432KEY].into_iter().map(move |view| (root, view)))
        .any(|(root, view)| registry_pv(root, view).is_some_and(|v| is_valid_version(&v)))
}

fn message(text: &str, error: bool) {
    let (title, body) = (wide("Toolkit Técnico"), wide(text));
    let icon = if error { MB_ICONERROR } else { MB_ICONINFORMATION };
    unsafe { MessageBoxW(null_mut(), body.as_ptr(), title.as_ptr(), MB_OK | icon) };
}

/// Executa o arquivo (já conferido e com a escrita travada), sem argumentos.
fn spawn_locked<R: Read + Seek>(src: &mut R, e: &Entry, path: &Path) -> io::Result<()> {
    let _guard = open_locked(src, e, path)?;
    let mut cmd = Command::new(path);
    if let Some(dir) = path.parent() {
        cmd.current_dir(dir);
    }
    cmd.spawn()?;
    Ok(()) // o travamento só é solto aqui, depois de o Windows ter aberto o executável
}

/// Instala o WebView2 Runtime (embutido, sem internet; ou baixado pelo instalador pequeno nas versões leves)
/// e confere que ele passou a existir.
fn install_webview2<R: Read + Seek>(src: &mut R, arch: Arch, e: &Entry) -> Result<(), String> {
    // O instalador da Microsoft é um programa de 32 bits mesmo na versão "x64" (ele só carrega o runtime de 64 bits);
    // roda em qualquer Windows. Aqui só se confere que é um executável do Windows de 32 bits ou da arquitetura atual.
    let machine = pe_machine(src, e).map_err(|err| format!("Instalador do WebView2 inválido: {err}"))?;
    if machine != Arch::X86.machine() && machine != arch.machine() {
        return Err("O instalador do WebView2 embutido não roda neste Windows.".into());
    }
    message(
        if WEBVIEW2_ONLINE {
            "Este computador não tem o Microsoft Edge WebView2 Runtime, necessário para a tela do programa.\n\n\
             Ele será baixado da Microsoft e instalado agora (PRECISA DE INTERNET; leva alguns minutos).\n\
             Clique em OK e aguarde: o Toolkit Técnico abre sozinho no final.\n\n\
             Sem internet? Use o Toolkit Técnico completo, que já traz o WebView2."
        } else {
            "Este computador não tem o Microsoft Edge WebView2 Runtime, necessário para a tela do programa.\n\n\
             Ele será instalado agora a partir do próprio programa (sem internet; leva cerca de 1 minuto).\n\
             Clique em OK e aguarde: o Toolkit Técnico abre sozinho no final."
        },
        false,
    );
    let name = webview2_name(arch, e);
    let status = try_dirs(|dir| {
        let path = ensure_file(src, e, dir, &name)?;
        let guard = open_locked(src, e, &path)?;
        let status = Command::new(&path).args(["/silent", "/install"]).status();
        drop(guard);
        let _ = fs::remove_file(&path); // 150-200 MB: não deixa a cópia gravada
        status
    })?;
    if webview2_installed() {
        Ok(())
    } else {
        let code = status.code().map_or("desconhecido".to_string(), |c| c.to_string());
        let hint = if WEBVIEW2_ONLINE {
            "Confira a conexão com a internet e abra o programa de novo, ou use o Toolkit Técnico completo (já traz o WebView2 e funciona sem internet)."
        } else {
            "Instale o WebView2 Runtime da Microsoft e abra o programa de novo."
        };
        Err(format!("A instalação do WebView2 não foi concluída (código {code}). {hint}"))
    }
}

fn run() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| format!("Não foi possível localizar o programa: {e}"))?;
    let mut src = File::open(&exe).map_err(|e| format!("Não foi possível ler o próprio programa: {e}"))?;
    let payloads = read_payloads(&mut src).map_err(|e| format!("Pacote do programa inválido ({e}). Gere o executável com: npm run build:portable"))?;

    let arch = arch_from(|k| std::env::var(k).ok());
    let Some(app) = payloads.app(arch) else {
        return Err("Esta versão do Toolkit Técnico é só para Windows de 64 bits. Use a versão que inclui o Windows de 32 bits.".into());
    };
    match pe_machine(&mut src, &app) {
        Ok(m) if m == arch.machine() => {}
        Ok(_) => return Err(format!("O app embutido não é de {} bits.", if arch == Arch::X64 { 64 } else { 32 })),
        Err(e) => return Err(format!("App embutido inválido: {e}")),
    }

    if !webview2_installed() {
        let Some(wv2) = payloads.webview2(arch) else {
            return Err("Este computador não tem o WebView2 Runtime e este pacote não o inclui. Instale o WebView2 Runtime da Microsoft e abra o programa de novo.".into());
        };
        install_webview2(&mut src, arch, &wv2)?;
    }

    let name = app_name(arch, &app);
    let dir = try_dirs(|dir| {
        let path = ensure_file(&mut src, &app, dir, &name)?;
        spawn_locked(&mut src, &app, &path)?;
        Ok(dir.to_path_buf())
    })
    .map_err(|last| format!("Não foi possível abrir o Toolkit Técnico ({}).\n\n{last}", arch.label()))?;
    remove_old(&dir, &name);
    Ok(())
}

#[cfg(not(test))]
fn main() {
    if let Err(text) = run() {
        message(&text, true);
        std::process::exit(1);
    }
}

#[cfg(test)]
fn main() {}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn env_of<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |k| pairs.iter().find(|(n, _)| *n == k).map(|(_, v)| v.to_string())
    }

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("jp-launcher-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        p
    }

    /// Monta um "executável" de teste: prefixo + 4 blocos + bloco final, igual ao que o script de build faz.
    fn package(blocks: [&[u8]; 4]) -> Vec<u8> {
        let mut out = b"LAUNCHER-FALSO".to_vec();
        let mut trailer = Vec::new();
        for (i, b) in blocks.iter().enumerate() {
            if b.is_empty() {
                // Bloco ausente (versão só de 64 bits).
                trailer.extend(0u64.to_le_bytes());
                trailer.extend(0u64.to_le_bytes());
                trailer.extend(b"0000000000000000");
                continue;
            }
            trailer.extend((out.len() as u64).to_le_bytes());
            trailer.extend((b.len() as u64).to_le_bytes());
            trailer.extend(format!("{:016x}", 0xabc0 + i).as_bytes());
            out.extend(*b);
        }
        out.extend(trailer);
        out.extend(MAGIC);
        out
    }

    /// Cabeçalho PE mínimo com o campo `Machine` informado.
    fn fake_pe(machine: u16, size: usize) -> Vec<u8> {
        let mut b = vec![0u8; size];
        b[..2].copy_from_slice(b"MZ");
        b[0x3c..0x40].copy_from_slice(&0x80u32.to_le_bytes());
        b[0x80..0x84].copy_from_slice(b"PE\0\0");
        b[0x84..0x86].copy_from_slice(&machine.to_le_bytes());
        b
    }

    #[test]
    fn escolhe_a_versao_pela_arquitetura_do_windows() {
        // Windows de 64 bits, processo de 32 bits (o caso deste lançador).
        assert_eq!(arch_from(env_of(&[("PROCESSOR_ARCHITECTURE", "x86"), ("PROCESSOR_ARCHITEW6432", "AMD64")])), Arch::X64);
        assert_eq!(arch_from(env_of(&[("PROCESSOR_ARCHITECTURE", "AMD64")])), Arch::X64);
        assert_eq!(arch_from(env_of(&[("PROCESSOR_ARCHITECTURE", "x86"), ("PROCESSOR_ARCHITEW6432", "ARM64")])), Arch::X64);
        // Windows de 32 bits: só PROCESSOR_ARCHITECTURE=x86.
        assert_eq!(arch_from(env_of(&[("PROCESSOR_ARCHITECTURE", "x86")])), Arch::X86);
        assert_eq!(arch_from(env_of(&[])), Arch::X86);
    }

    #[test]
    fn le_os_quatro_blocos_do_fim_do_arquivo() {
        let (a, b, c, d) = (fake_pe(0x8664, 300), fake_pe(0x014c, 200), vec![1u8; 50], vec![2u8; 60]);
        let file = package([&a, &b, &c, &d]);
        let p = read_payloads(&mut Cursor::new(file.clone())).unwrap();
        assert_eq!((p.app_x64.len, p.app_x86.len, p.wv2_x64.len, p.wv2_x86.len), (300, 200, 50, 60));
        assert_eq!(p.app_x64.offset, b"LAUNCHER-FALSO".len() as u64);
        assert_eq!(&file[p.wv2_x86.offset as usize..][..60], &d[..]);
        assert_eq!(p.app(Arch::X86), Some(p.app_x86));
        assert_eq!(p.webview2(Arch::X64), Some(p.wv2_x64));
        assert_eq!(app_name(Arch::X64, &p.app_x64), "JP-Windows-Toolkit-app-x64-000000000000abc0.exe");
    }

    #[test]
    fn pacote_so_de_64_bits_nao_tem_os_blocos_de_32() {
        let app = fake_pe(0x8664, 300);
        let file = package([&app, &[], &[7u8; 50], &[]]);
        let p = read_payloads(&mut Cursor::new(file)).unwrap();
        assert_eq!(p.app(Arch::X64).map(|e| e.len), Some(300));
        assert_eq!(p.webview2(Arch::X64).map(|e| e.len), Some(50));
        assert_eq!(p.app(Arch::X86), None, "sem app de 32 bits");
        assert_eq!(p.webview2(Arch::X86), None, "sem instalador de 32 bits");
    }

    #[test]
    fn recusa_pacote_sem_blocos_ou_adulterado() {
        let ok = package([&[1u8; 10], &[2u8; 10], &[3u8; 10], &[4u8; 10]]);
        assert!(read_payloads(&mut Cursor::new(b"so um programa comum".to_vec())).is_err());
        assert!(read_payloads(&mut Cursor::new(Vec::new())).is_err());
        let mut no_magic = ok.clone();
        *no_magic.last_mut().unwrap() = b'X';
        assert!(read_payloads(&mut Cursor::new(no_magic)).is_err());
        // Bloco que aponta para fora do arquivo.
        let mut out_of_range = ok.clone();
        let at = ok.len() - TRAILER_SIZE + 8;
        out_of_range[at..at + 8].copy_from_slice(&u64::MAX.to_le_bytes());
        assert!(read_payloads(&mut Cursor::new(out_of_range)).is_err());
        // Bloco de tamanho zero.
        let mut empty = ok.clone();
        empty[at..at + 8].copy_from_slice(&0u64.to_le_bytes());
        assert!(read_payloads(&mut Cursor::new(empty)).is_err());
        // Identificador com caracteres que não servem para nome de arquivo.
        let mut bad_id = ok.clone();
        let id_at = ok.len() - TRAILER_SIZE + 16;
        bad_id[id_at..id_at + 3].copy_from_slice(b"..\\");
        assert!(read_payloads(&mut Cursor::new(bad_id)).is_err());
    }

    #[test]
    fn confere_o_cabecalho_pe_e_a_arquitetura() {
        let file = package([&fake_pe(0x8664, 300), &fake_pe(0x014c, 300), &[0u8; 20], &fake_pe(0x014c, 300)]);
        let mut src = Cursor::new(file);
        let p = read_payloads(&mut src).unwrap();
        assert_eq!(pe_machine(&mut src, &p.app_x64).unwrap(), Arch::X64.machine());
        assert_eq!(pe_machine(&mut src, &p.app_x86).unwrap(), Arch::X86.machine());
        assert!(pe_machine(&mut src, &p.wv2_x64).is_err(), "bloco que não é executável é recusado");
    }

    #[test]
    fn grava_reaproveita_e_regrava_se_diferente() {
        let dir = tmp("ensure");
        let payload = fake_pe(0x8664, 4096);
        let mut src = Cursor::new(package([&payload, &[1u8; 5], &[2u8; 5], &[3u8; 5]]));
        let p = read_payloads(&mut src).unwrap();
        let path = ensure_file(&mut src, &p.app_x64, &dir, "JP-Windows-Toolkit-app-teste.exe").unwrap();
        assert_eq!(fs::read(&path).unwrap(), payload);
        assert_eq!(ensure_file(&mut src, &p.app_x64, &dir, "JP-Windows-Toolkit-app-teste.exe").unwrap(), path);
        fs::write(&path, b"adulterado").unwrap();
        ensure_file(&mut src, &p.app_x64, &dir, "JP-Windows-Toolkit-app-teste.exe").unwrap();
        assert_eq!(fs::read(&path).unwrap(), payload, "cópia diferente é regravada");
        // Mesmo tamanho, conteúdo diferente: também é regravada.
        let mut tampered = payload.clone();
        tampered[1000] ^= 0xff;
        fs::write(&path, &tampered).unwrap();
        ensure_file(&mut src, &p.app_x64, &dir, "JP-Windows-Toolkit-app-teste.exe").unwrap();
        assert_eq!(fs::read(&path).unwrap(), payload);
        assert!(!dir.join("JP-Windows-Toolkit-app-teste.exe.partial").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn remove_so_versoes_antigas_do_proprio_programa() {
        let dir = tmp("old");
        fs::create_dir_all(&dir).unwrap();
        for f in ["JP-Windows-Toolkit-app-x64-aaaa.exe", "JP-Windows-Toolkit-webview2-x86-bbbb.exe", "JP-Windows-Toolkit-app-x64-novo.exe", "outro.exe", "notas.txt"] {
            fs::write(dir.join(f), b"x").unwrap();
        }
        remove_old(&dir, "JP-Windows-Toolkit-app-x64-novo.exe");
        let mut left: Vec<String> = fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        left.sort();
        assert_eq!(left, ["JP-Windows-Toolkit-app-x64-novo.exe", "notas.txt", "outro.exe"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn versao_do_webview2_valida() {
        for v in ["109.0.1518.78", " 120.0.0.1 "] {
            assert!(is_valid_version(v), "{v}");
        }
        for v in ["", "  ", "0.0.0.0"] {
            assert!(!is_valid_version(v), "{v:?}");
        }
    }

    /// Lê o registro de verdade (somente leitura): `cargo test webview2_real -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn webview2_real() {
        println!(
            "WebView2 instalado: {} (HKLM 64: {:?}, HKLM 32: {:?}, HKCU: {:?})",
            webview2_installed(),
            registry_pv(HKEY_LOCAL_MACHINE, RRF_SUBKEY_WOW6464KEY),
            registry_pv(HKEY_LOCAL_MACHINE, RRF_SUBKEY_WOW6432KEY),
            registry_pv(HKEY_CURRENT_USER, 0)
        );
        // Este computador roda o app (que precisa do WebView2): a detecção tem que achar.
        assert!(webview2_installed(), "o WebView2 deveria ser detectado neste computador");
    }

    /// Abre de verdade um executável do Windows (whoami) pelo mesmo caminho do app: grava, trava a escrita,
    /// confere e executa. `cargo test launch_real -- --ignored`
    #[test]
    #[ignore]
    fn launch_real() {
        let dir = tmp("launch");
        let whoami = fs::read(Path::new(&std::env::var("SystemRoot").unwrap()).join("System32").join("whoami.exe")).unwrap();
        let mut src = Cursor::new(package([&whoami, &[1u8; 5], &[2u8; 5], &[3u8; 5]]));
        let p = read_payloads(&mut src).unwrap();
        let path = ensure_file(&mut src, &p.app_x64, &dir, "JP-Windows-Toolkit-app-whoami.exe").unwrap();
        spawn_locked(&mut src, &p.app_x64, &path).expect("o Windows deve conseguir executar o arquivo enquanto a escrita está travada");
        // Adulterado: não pode abrir.
        let mut tampered = whoami.clone();
        *tampered.last_mut().unwrap() ^= 0xff;
        let mut src2 = Cursor::new(package([&tampered, &[1u8; 5], &[2u8; 5], &[3u8; 5]]));
        let p2 = read_payloads(&mut src2).unwrap();
        assert!(spawn_locked(&mut src2, &p2.app_x64, &path).is_err());
        std::thread::sleep(std::time::Duration::from_millis(800));
        let _ = fs::remove_dir_all(&dir);
    }

    /// Confere o executável FINAL gerado pelo script: `JP_PORTABLE_EXE=<caminho> cargo test verify_package -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn verify_package() {
        let path = std::env::var("JP_PORTABLE_EXE").expect("defina JP_PORTABLE_EXE com o caminho do executável final");
        let mut src = File::open(&path).unwrap();
        let p = read_payloads(&mut src).expect("o executável final deve ter os 4 blocos anexados");
        // Os apps têm a arquitetura do nome. Os instaladores do WebView2 da Microsoft são programas de 32 bits nas duas versões.
        // JP_PORTABLE_ONLY64=1: versão só de 64 bits (os blocos de 32 bits têm que estar ausentes).
        let only64 = std::env::var("JP_PORTABLE_ONLY64").is_ok_and(|v| v == "1");
        if only64 {
            assert!(p.app(Arch::X86).is_none() && p.webview2(Arch::X86).is_none(), "a versão só de 64 bits não deve ter blocos de 32 bits");
        }
        let all = [("app x64", p.app_x64, 0x8664), ("app x86", p.app_x86, 0x014c), ("webview2 x64", p.wv2_x64, 0x014c), ("webview2 x86", p.wv2_x86, 0x014c)];
        for (name, e, machine) in all.into_iter().filter(|(n, _, _)| !only64 || !n.ends_with("x86")) {
            let m = pe_machine(&mut src, &e).unwrap_or_else(|err| panic!("{name}: {err}"));
            println!("{name}: {:.1} MB, id {}, Machine 0x{m:04x}", e.len as f64 / 1_048_576.0, e.id());
            assert_eq!(m, machine, "{name}: arquitetura errada");
            // JP_PORTABLE_WV2_ONLINE=1: o bloco do WebView2 é o instalador pequeno (Evergreen Bootstrapper, ~2 MB).
            let online = name.starts_with("webview2") && std::env::var("JP_PORTABLE_WV2_ONLINE").is_ok_and(|v| v == "1");
            if online {
                assert!(e.len > 500_000 && e.len < 10_000_000, "{name}: não parece o instalador pequeno do WebView2");
            } else {
                assert!(e.len > 5_000_000, "{name}: pequeno demais");
            }
        }
    }
}
