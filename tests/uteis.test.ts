import { readFileSync } from "node:fs";
import { SECTIONS } from "../src/core/registry";
import { UTILITY_TOOLS } from "../src/core/catalog/utilityTools";
import { APP_CATALOG, validateAppLink } from "../src/core/catalog/appCatalog";
import { noDetectionProvider, demoDetectionProvider } from "../src/core/services/apps/providers";
import { batteryHealth } from "../src/core/lib/battery";
import { openExternalLink } from "../src/core/launchers/externalLinks";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};

const home = (id: string) => SECTIONS.find((s) => s.features.some((f) => f.id === id && !f.opens));
const specs = Object.values(UTILITY_TOOLS);

console.log("--- Programas e recursos (antiga aba Úteis) ---");
check("a aba Úteis não existe mais", !SECTIONS.some((s) => s.id === "uteis"));
check("Pendrive Bootável (A5) e Pack Apps (A7) na Formatação; HWMonitor (B9) em Sistema", home("pendrive-bootavel")?.id === "formatacao" && home("pack-apps")?.id === "formatacao" && home("hwmonitor")?.id === "sistema");
for (const id of ["pack-apps", "pendrive-bootavel", "hwmonitor"]) check(`"${id}" tem especificação`, Boolean(UTILITY_TOOLS[id]));
check("Pack Apps = Chrome, Firefox, Foxit, CCleaner", JSON.stringify(UTILITY_TOOLS["pack-apps"].apps) === JSON.stringify(["chrome", "firefox", "foxit", "ccleaner"]));
for (const s of specs) for (const id of s.apps) check(`${s.id}: programa "${id}" existe no catálogo`, Boolean(APP_CATALOG[id]));

console.log("--- Links oficiais ---");
for (const app of Object.values(APP_CATALOG)) {
  check(`${app.name}: link oficial válido (${app.officialUrl})`, validateAppLink(app, app.officialUrl).valid);
  const host = new URL(app.officialUrl).hostname;
  check(`${app.name}: domínio parecido recusado`, !validateAppLink(app, `https://${host}.exemplo.com/`).valid);
  check(`${app.name}: http recusado`, !validateAppLink(app, app.officialUrl.replace("https:", "http:")).valid);
}
check("link do Rufus não vale para o Chrome", !validateAppLink(APP_CATALOG.chrome, APP_CATALOG.rufus.officialUrl).valid);
check("no desktop, link SEM identificador não abre (NOT_INTEGRATED)", await (async () => {
  const r = await openExternalLink(APP_CATALOG.rufus.officialUrl, (u) => validateAppLink(APP_CATALOG.rufus, u), "tauri");
  return !r.ok && r.code === "NOT_INTEGRATED";
})());

console.log("--- Regras de segurança ---");
for (const s of specs) {
  for (const a of s.actions) {
    if (a.kind !== "consulta") check(`${s.id}/${a.id}: alteração/instalação exige confirmação`, a.requiresConfirmation);
    if (a.kind === "instalacao") check(`${s.id}/${a.id}: instalação exige administrador`, a.requiresAdmin === "sim");
  }
  check(`${s.id}: proíbe baixar/instalar ou alterar automaticamente`, s.neverDoes.length > 0);
}
check("Pendrive Bootável: aviso de que apaga os dados do pendrive", /<Notice variant="warn" title="Gravar um pendrive bootável APAGA/.test(readFileSync("src/modules/formatacao/pages/PendriveBootavelPage.tsx", "utf8")));
check("HWMonitor: proíbe inventar leituras", UTILITY_TOOLS.hwmonitor.neverDoes.some((n) => /Inventar/.test(n)));
check("Bateria: proíbe inventar saúde", UTILITY_TOOLS["bateria-info"].neverDoes.some((n) => /Inventar/.test(n)));
check("Bateria: só recurso do Windows (sem programas)", UTILITY_TOOLS["bateria-info"].kind === "recurso-windows" && UTILITY_TOOLS["bateria-info"].apps.length === 0);
check("Rede Off: exportação exige administrador e confirmação", (() => {
  const a = UTILITY_TOOLS["driver-rede-off"].actions.find((x) => x.id === "exportar");
  return a?.requiresAdmin === "sim" && a.requiresConfirmation;
})());

console.log("--- Detecção de programas ---");
const ids = Object.keys(APP_CATALOG);
const none = await noDetectionProvider.detect(ids);
check("sem integração: fonte 'none'", none.source === "none");
check("sem integração: todos 'nao-verificado' e sem versão", ids.every((id) => none.apps[id].state === "nao-verificado" && none.apps[id].version === null));
const demo = await demoDetectionProvider.detect(ids);
check("demonstração: fonte 'demo'", demo.source === "demo");
check("demonstração: mostra os três estados", new Set(Object.values(demo.apps).map((a) => a.state)).size === 3);
check("demonstração: versões marcadas como exemplo", Object.values(demo.apps).every((a) => a.version === null || /exemplo/.test(a.version)));

console.log("--- Saúde da bateria ---");
check("sem leitura -> null", batteryHealth(null, null) === null);
check("só um valor -> null", batteryHealth(50000, null) === null);
check("projeto 0 -> null", batteryHealth(0, 40000) === null);
check("valor negativo -> null", batteryHealth(50000, -1) === null);
check("NaN -> null", batteryHealth(NaN, 40000) === null);
const h = batteryHealth(50000, 40000);
check("50.000 / 40.000 mWh -> 80% saúde, 20% desgaste", h !== null && Math.abs(h.ratio - 0.8) < 1e-9 && Math.abs(h.wear - 0.2) < 1e-9);
check("atual > projeto -> limitado a 100%", batteryHealth(50000, 52000)?.ratio === 1);

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
