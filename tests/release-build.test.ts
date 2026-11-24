// Build da versão final (build.bat): nome, versão única, administrador, instalador com atalhos e saída em dist\.
import { readFileSync } from "node:fs";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");
const tomlVersion = (p: string) => read(p).match(/^version = "([^"]+)"/m)?.[1];

// --- Versão em um lugar só ---
const pkg = JSON.parse(read("package.json"));
const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
check(`tauri.conf.json na versão do package.json (${pkg.version})`, conf.version === pkg.version);
check("src-tauri/Cargo.toml na mesma versão", tomlVersion("src-tauri/Cargo.toml") === pkg.version);
check("launcher/Cargo.toml na mesma versão", tomlVersion("launcher/Cargo.toml") === pkg.version);
check("package-lock.json na mesma versão", JSON.parse(read("package-lock.json")).version === pkg.version);
check("a interface lê a versão do package.json (sem número fixo no código)", /import \{ version \} from "\.\.\/\.\.\/package\.json"/.test(read("src/core/App.tsx")) && !/APP_VERSION = "\d/.test(read("src/core/App.tsx")));

// --- Nome e ícone ---
check("produto: Toolkit Técnico", conf.productName === "Toolkit Técnico" && conf.app.windows[0].title === "Toolkit Técnico");
check("ícone JP no app e no instalador", conf.bundle.icon.includes("icons/icon.ico") && conf.bundle.windows.nsis.installerIcon === "icons/icon.ico");
const launcherBuild = read("launcher/build.rs");
check("executável único com nome e ícone do produto", launcherBuild.includes('res.set("ProductName", "Toolkit Técnico")') && launcherBuild.includes('set_icon("../src-tauri/icons/icon.ico")'));
check("identificador interno mantido (dados e configurações continuam no lugar)", conf.identifier === "com.jp.windowstoolkit");

// --- Administrador ---
const appBuild = read("src-tauri/build.rs");
check("app pede administrador ao abrir (manifest requireAdministrator)", appBuild.includes('level="requireAdministrator"') && appBuild.includes("app_manifest(ADMIN_MANIFEST)"));
check("executável único também pede administrador", launcherBuild.includes("requireAdministrator"));

// --- Instalador ---
const nsis = conf.bundle.windows.nsis;
check("instalador NSIS para todos os usuários (Arquivos de Programas)", conf.bundle.targets.includes("nsis") && nsis.installMode === "perMachine");
check("instalador em português", JSON.stringify(nsis.languages) === '["PortugueseBR"]');
const hooks = read("src-tauri/windows/hooks.nsh");
check("atalho na Área de Trabalho ao instalar e removido ao desinstalar", nsis.installerHooks === "./windows/hooks.nsh" && /NSIS_HOOK_POSTINSTALL[\s\S]*CreateShortCut "\$DESKTOP\\\$\{PRODUCTNAME\}\.lnk"/.test(hooks) && /NSIS_HOOK_POSTUNINSTALL[\s\S]*Delete "\$DESKTOP\\\$\{PRODUCTNAME\}\.lnk"/.test(hooks));

// --- Pastas e script de build ---
check("interface compilada vai para build/web (dist/ fica para os .exe)", /outDir: "build\/web"/.test(read("vite.config.ts")) && conf.build.frontendDist === "../build/web");
const ignore = read(".gitignore");
check("build/ e dist/ fora do Git", /^build\/$/m.test(ignore) && /^dist\/$/m.test(ignore));
const bat = read("build.bat");
check("build.bat chama o script de release", bat.includes("scripts\\build-release.ps1"));
check("npm run release e npm run version:sync", /build-release\.ps1/.test(pkg.scripts.release) && /sync-version\.mjs/.test(pkg.scripts["version:sync"]));
const rel = read("scripts/build-release.ps1");
check("release: sincroniza versão, testa, gera o .exe único de 64 bits e o instalador", ["sync-version.mjs", "npm.cmd test", "$portableScript -X64Only", "--bundles nsis"].every((s) => rel.includes(s)));
check("release: salva em dist\\ com nome e versão", rel.includes("Join-Path $root 'dist'") && rel.includes('"$product $ver (64 bits).exe"') && rel.includes('"$product $ver - Instalador.exe"'));
check("release: um .exe por pasta de src\\modules (nome = pasta, só esse módulo no menu)", rel.includes("Join-Path $root 'src\\modules'") && rel.includes("-Edition $id -EditionName $moduleLabel -OutName $file") && rel.includes('"$file.exe"') && rel.includes("if (-not $SkipModules)"));
check("release: recusa edição com o mesmo binário de outra (interface não recompilada)", rel.includes("interface nao foi recompilada"));
const portable = read("scripts/build-portable.ps1");
check("build-portable: edição define VITE_TOOLKIT_MODULES e o nome do lançador (vazios no completo)", portable.includes("$env:VITE_TOOLKIT_MODULES = $Edition") && portable.includes("$env:JP_EDITION_NAME = $EditionName") && portable.includes("if ($Edition) { $X64Only = $true }"));
check("lançador grava o nome da edição na descrição do .exe", launcherBuild.includes("rerun-if-env-changed=JP_EDITION_NAME") && launcherBuild.includes("Toolkit Técnico — {name}"));
// --- Módulos leves ---
check("módulos usam o WebView2 pelo instalador pequeno; completo continua offline", rel.includes("$light = @('-OnlineWebView2')") && rel.includes("$portableScript -X64Only }"));
check("AnyDesk/3DP Chip só nos módulos que usam o painel de programas incluídos", rel.includes("'EmbeddedProgramPanel'") && rel.includes("$light += '-NoEmbeddedPrograms'"));
check("build-portable: instalador pequeno oficial (Evergreen Bootstrapper) com assinatura da Microsoft conferida", portable.includes("fwlink/p/?LinkId=2124703") && portable.includes("Get-WebView2Installer 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' $wv2x64"));
check("build-portable: sem programas incluídos = cargo --no-default-features", portable.includes("@('--', '--no-default-features')") && portable.includes("build --no-bundle @cargoArgs"));
const cargo = read("src-tauri/Cargo.toml");
check("feature embedded-programs ligada por padrão (app completo e dev)", cargo.includes('default = ["embedded-programs"]') && /^embedded-programs = \[\]/m.test(cargo));
check("perfil release otimizado para tamanho, sem mudar o panic", /\[profile\.release\][\s\S]*opt-level = "s"[\s\S]*lto = true[\s\S]*strip = true/.test(cargo) && !/panic = "abort"/.test(cargo.split("[profile.release]")[1].split("[")[0]));
const emb = read("src-tauri/src/shared/embedded.rs");
check("sem a feature, AnyDesk/3DP Chip ficam vazios e o comando avisa (não grava arquivo vazio)", emb.includes('#[cfg(not(feature = "embedded-programs"))]') && emb.includes('if p.bytes.is_empty()') && emb.includes('"NOT_INCLUDED"'));
const lmain = read("launcher/src/main.rs");
check("lançador leve avisa que precisa de internet e indica o completo", lmain.includes("cfg!(webview2_online)") && lmain.includes("PRECISA DE INTERNET") && launcherBuild.includes('cargo:rustc-cfg=webview2_online'));

check("release: confere nome e versão gravados nos .exe", rel.includes("VersionInfo") && rel.includes("ProductName -ne $product"));
check("release: script só com ASCII (Windows PowerShell 5.1)", /^[\x00-\x7F]*$/.test(rel) && /^[\x00-\x7F]*$/.test(bat));

process.exit(fail ? 1 : 0);
