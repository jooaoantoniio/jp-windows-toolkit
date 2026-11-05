// Executável único (sem instalador) para Windows 10/11 de 32 e 64 bits, com WebView2 embutido:
// lançador (blocos anexados ao final do .exe) e script de build.
import { readFileSync } from "node:fs";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");
const strip = (s: string) => s.split("#[cfg(test)]")[0].split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

const code = strip(read("launcher/src/main.rs"));
check("lê os blocos anexados ao final do próprio .exe (não embute no código)", code.includes('b"JPTKPAY1"') && code.includes("current_exe()") && !code.includes("include_bytes!"));
check("detecta a arquitetura do Windows (WOW64)", code.includes("PROCESSOR_ARCHITEW6432") && code.includes('"AMD64"'));
check("confere a arquitetura (PE) do app antes de abrir", code.includes("pe_machine(&mut src, &app)") && code.includes("0x8664") && code.includes("0x014c"));
check("confere os bytes e trava a escrita antes de abrir", code.includes("share_mode(FILE_SHARE_READ)") && code.includes("fn open_locked") && code.includes("same_content("));
check("detecta o WebView2 nas duas visões do registro", code.includes("RRF_SUBKEY_WOW6464KEY") && code.includes("RRF_SUBKEY_WOW6432KEY") && code.includes("F3017226-FE2A-4295-8BDF-00C3A9A7E4C5"));
check("só instala o WebView2 quando ele falta, com o instalador embutido", /if !webview2_installed\(\) \{[\s\S]*?install_webview2\(&mut src, arch, &wv2\)/.test(code) && code.includes('"/silent", "/install"'));
check("só executa o app embutido e o instalador do WebView2 (nada vindo de fora)", (code.match(/Command::new/g) ?? []).length === 2 && !/powershell|cmd\.exe|http/i.test(code));

const build = read("launcher/build.rs");
check("o lançador pede administrador (o app herda a elevação)", build.includes("requireAdministrator") && build.includes("/MANIFEST:EMBED") && build.includes('"release"'));

check("o lançador embute o ícone do app e os dados de versão", build.includes("set_icon(\"../src-tauri/icons/icon.ico\")") && build.includes("ProductName") && read("launcher/Cargo.toml").includes("tauri-winres"));

const script = read("scripts/build-portable.ps1");
check("o script gera 64 e 32 bits sem instalador e o lançador", script.includes("--no-bundle") && script.includes("--target i686-pc-windows-msvc") && script.includes("launcher\\Cargo.toml"));
check("baixa os instaladores OFICIAIS do WebView2 (x64 e x86) e confere a assinatura da Microsoft", /fwlink\/\?linkid=2124701/.test(script) && /fwlink\/\?linkid=2099617/.test(script) && script.includes("CN=Microsoft Corporation") && script.includes("Get-AuthenticodeSignature"));
check("anexa os 4 blocos e o bloco final JPTKPAY1", ["app-x64.exe", "app-x86.exe", "webview2-x64.exe", "webview2-x86.exe", "JPTKPAY1"].every((s) => script.includes(s)));
check("confere o executável final depois de montar", script.includes("verify_package") && script.includes("JP_PORTABLE_EXE"));
check("a saída é release\\JP Windows Toolkit.exe", script.includes("release\\JP Windows Toolkit.exe"));

check("versão só de 64 bits: o script aceita -X64Only e usa o lançador nativo de 64 bits", script.includes("param([switch]$X64Only)") && script.includes("x86_64-pc-windows-msvc") && script.includes("JP Windows Toolkit (64 bits).exe"));
check("versão só de 64 bits: sem app nem WebView2 de 32 bits (blocos ausentes)", /if \(\$X64Only\) \{ \$null \}/.test(script) && code.includes("(e.len > 0).then_some(e)"));
check("versão só de 64 bits: avisa em Windows de 32 bits em vez de abrir errado", code.includes("só para Windows de 64 bits"));

const pkg = JSON.parse(read("package.json"));
check("script npm run build:portable", /build-portable\.ps1/.test(pkg.scripts["build:portable"]));
check("script npm run build:portable:x64", /build-portable\.ps1 -X64Only/.test(pkg.scripts["build:portable:x64"]));
const ignore = read(".gitignore");
check("payload e target do lançador ficam fora do Git", /launcher\/payload\//.test(ignore) && /launcher\/target\//.test(ignore));

process.exit(fail ? 1 : 0);
