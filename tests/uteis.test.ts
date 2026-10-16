import { SECTIONS } from "../src/data/sections";
import { UTILITY_TOOLS } from "../src/data/utilityTools";
import { APP_CATALOG, validateAppLink } from "../src/data/appCatalog";
import { noDetectionProvider, demoDetectionProvider } from "../src/apps/providers";
import { batteryHealth } from "../src/lib/battery";
import { openExternalLink } from "../src/launchers/externalLinks";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};

const d = SECTIONS.find((s) => s.id === "uteis")!;
const specs = Object.values(UTILITY_TOOLS);

console.log("--- Cartões da aba D ---");
const expected = ["Pack Apps", "Rufus", "CCleaner", "CPU-Z", "HWMonitor", "Bateria Info", "EasyBCD", "Driver Rede Off"];
check(`8 cartões na ordem pedida`, JSON.stringify(d.features.map((f) => f.title)) === JSON.stringify(expected));
for (const f of d.features) check(`${f.code} "${f.id}" tem especificação`, Boolean(UTILITY_TOOLS[f.id]));
check("aba D sem grupos antigos", d.groups === undefined);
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
check("Rufus: aviso de que apaga os dados do pendrive", UTILITY_TOOLS.rufus.warnings.some((w) => w.variant === "warn" && /APAGA/.test(w.title)));
check("CCleaner: limpeza só após seleção e confirmação", UTILITY_TOOLS.ccleaner.warnings.some((w) => /seleção e confirmação/.test(w.title)));
check("EasyBCD: aviso sobre o BCD", UTILITY_TOOLS.easybcd.warnings.some((w) => w.variant === "warn" && /BCD/.test(w.title)));
check("EasyBCD: licença não comercial informada", /não comercial/.test(APP_CATALOG.easybcd.license));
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
