// Abertura de links no desktop (plugin opener via comando Rust com lista fixa).
import { readFileSync } from "node:fs";
import { APP_CATALOG, validateAppLink } from "../src/modules/uteis/data/appCatalog";
import { ANYDESK_PAGE, validateAnydeskLink } from "../src/modules/manutencao/data/anydesk";
import { DRIVER_VENDORS, validateDriverLink } from "../src/modules/manutencao/data/driverSources";
import { SECTIONS } from "../src/core/registry";
import { UTILITY_TOOLS } from "../src/core/catalog/utilityTools";
import { WINDOWS_ISO_SOURCES } from "../src/modules/formatacao/data/windowsIsos";
import { canOpenExternal, openExternalLink } from "../src/core/launchers/externalLinks";
import { validateOfficialSource } from "../src/core/lib/validation/officialSource";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

console.log("--- Tabela do Rust = catálogo da interface ---");
const rust = read("src-tauri/src/shared/official_links.rs");
const tableSrc = rust.slice(rust.indexOf("OFFICIAL_LINKS"), rust.indexOf("];", rust.indexOf("OFFICIAL_LINKS")));
const rustLinks = new Map([...tableSrc.matchAll(/\("([a-z0-9-]+)",\s*"([^"]+)"\)/g)].map((m) => [m[1], m[2]]));
const hostsSrc = rust.slice(rust.indexOf("ALLOWED_HOSTS"), rust.indexOf("];", rust.indexOf("ALLOWED_HOSTS")));
const rustHosts = new Set([...hostsSrc.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
const appsInD = [...new Set(Object.values(UTILITY_TOOLS).flatMap((t) => t.apps))].sort();
const isoIds = WINDOWS_ISO_SOURCES.map((s) => s.id).sort();
const driverIds = DRIVER_VENDORS.map((v) => v.id).sort();
const expectedIds = [...appsInD, ...isoIds, ...driverIds, ANYDESK_PAGE.id].sort();

check(`Rust tem os ${appsInD.length} programas da aba D + ${isoIds.length} páginas da A1 + ${driverIds.length} de drivers do C5 + a do AnyDesk (tem ${rustLinks.size})`, JSON.stringify([...rustLinks.keys()].sort()) === JSON.stringify(expectedIds));
for (const id of appsInD) {
  check(`${id}: endereço do Rust = catálogo (${APP_CATALOG[id].officialUrl})`, rustLinks.get(id) === APP_CATALOG[id].officialUrl);
}
for (const s of WINDOWS_ISO_SOURCES) {
  check(`${s.id}: endereço do Rust = windowsIsos.ts (${s.url})`, rustLinks.get(s.id) === s.url);
}
for (const v of DRIVER_VENDORS) {
  check(`${v.id}: endereço do Rust = driverSources.ts (${v.url})`, rustLinks.get(v.id) === v.url && new URL(v.url).hostname === v.host);
}
check(`${ANYDESK_PAGE.id}: endereço do Rust = anydesk.ts (${ANYDESK_PAGE.url})`, rustLinks.get(ANYDESK_PAGE.id) === ANYDESK_PAGE.url && new URL(ANYDESK_PAGE.url).hostname === ANYDESK_PAGE.host);
for (const [id, url] of rustLinks) {
  const host = new URL(url).hostname;
  check(`${id}: HTTPS e domínio na lista do Rust (${host})`, url.startsWith("https://") && rustHosts.has(host));
  const vendor = DRIVER_VENDORS.find((v) => v.id === id);
  const uiValid = APP_CATALOG[id] ? validateAppLink(APP_CATALOG[id], url).valid : vendor ? validateDriverLink(vendor, url).valid : id === ANYDESK_PAGE.id ? validateAnydeskLink(url).valid : validateOfficialSource(url).valid;
  check(`${id}: domínio também aceito pela interface`, uiValid);
}
check("lista de domínios do Rust sem domínios sobrando", [...rustHosts].every((h) => [...rustLinks.values()].some((u) => new URL(u).hostname === h)));

console.log("--- Permissões: a interface não recebe o opener ---");
const cap = JSON.parse(read("src-tauri/capabilities/default.json"));
check(`capabilities só com core:default (${JSON.stringify(cap.permissions)})`, JSON.stringify(cap.permissions) === JSON.stringify(["core:default"]));
check("nenhuma permissão opener:*", !JSON.stringify(cap).includes("opener"));
const pkg = JSON.parse(read("package.json"));
check("pacote npm @tauri-apps/plugin-opener NÃO instalado", !pkg.dependencies?.["@tauri-apps/plugin-opener"] && !pkg.devDependencies?.["@tauri-apps/plugin-opener"]);
const cargo = read("src-tauri/Cargo.toml");
check("plugin fixado em =2.7.0", /tauri-plugin-opener = "=2\.7\.0"/.test(cargo));
check("Rust abre sempre no navegador padrão (with = None)", /open_url\(url, None::<&str>\)/.test(rust));

console.log("--- Escopo: aba D e A1 ---");
const isos = read("src/modules/formatacao/pages/BaixarIsosPage.tsx");
check("A1 usa desktopLinkId = id da fonte (habilitado nesta etapa)", /desktopLinkId=\{source\.id\}/.test(isos));
for (const f of ["uteis/pages/PendriveBootavelPage", "formatacao/pages/BackupDriversPage", "formatacao/pages/BackupUsuarioPage", "sistema/pages/SaudeHdPage"]) {
  check(`${f} não abre links externos`, !read(`src/modules/${f}.tsx`).includes("ExternalLinkActions"));
}
check("telas da aba D (Pack Apps, Rufus do Pendrive Bootável e programas) usam desktopLinkId", ["PackAppsPage", "RufusPanel", "ProgramPage"].every((f) => read(`src/modules/uteis/pages/${f}.tsx`).includes("desktopLinkId={app.id}")));
check("interface envia só o identificador ao comando", /invoke<string>\("open_official_link", \{ id: desktopLinkId \}\)/.test(read("src/core/launchers/externalLinks.ts")));

console.log("--- Disponibilidade do botão ---");
check("navegador: disponível sem identificador", canOpenExternal("browser"));
check("desktop sem identificador: bloqueado", !canOpenExternal("tauri"));
check("desktop com identificador: disponível", canOpenExternal("tauri", "rufus"));
check("desktop com identificador vazio: bloqueado", !canOpenExternal("tauri", ""));

console.log("--- Validação antes de qualquer abertura ---");
const rufus = APP_CATALOG.rufus;
for (const bad of ["file:///C:/Windows/System32/cmd.exe", "javascript:alert(1)", "ms-settings:activation", "http://rufus.ie/", "https://rufus.ie.exemplo.com/"]) {
  const r = await openExternalLink(bad, (u) => validateAppLink(rufus, u), "tauri", "rufus");
  check(`recusado antes do backend: ${bad}`, !r.ok && r.code === "INVALID_TARGET");
}

const d = SECTIONS.find((s) => s.id === "uteis")!;
check("aba D tem 3 cartões (o CCleaner fica dentro do Pack Apps)", d.features.length === 3 && !d.features.some((f) => f.id === "ccleaner"));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
