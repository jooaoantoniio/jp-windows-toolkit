// Registro de módulos e telas: cada módulo de src/modules entra sozinho no menu; cada tela pertence a
// exatamente um cartão; todo cartão "interface"/"disponivel" tem tela; módulos não dependem uns dos outros.
import { ALL_MODULES, ALL_SECTIONS, EDITION, FEATURE_PAGES, MODULES, SECTIONS, hideRedundantShortcuts, selectModules } from "../src/core/registry";
import { findFeature, resolveFeature } from "../src/core/registry/shortcuts";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
let fail = 0;
const check = (n: string, c: boolean) => { if (!c) fail++; console.log(`${c ? "PASS" : "FAIL"}  ${n}`); };

// --- Módulos registrados automaticamente (pastas de src/modules com module.ts) ---
const folders = readdirSync("src/modules").filter((d) => statSync(join("src/modules", d)).isDirectory()).sort();
check(`todas as pastas de src/modules estão no menu (${folders.join(",")})`, JSON.stringify(MODULES.map((m) => m.id).sort()) === JSON.stringify(folders));
check("id do módulo = nome da pasta", folders.every((d) => MODULES.some((m) => m.id === d)));
check("menu em ordem A, B, C, D, E, F", MODULES.map((m) => m.key).join("") === "ABCDEF");
check("tecla de atalho única por módulo", new Set(MODULES.map((m) => m.key.toLowerCase())).size === MODULES.length);
// App completo: só os cartões próprios de cada módulo (os atalhos para ferramentas que já estão no menu somem).
const expected: Record<string, [string, number]> = { A: ["Formatação", 4], B: ["Sistema", 8], C: ["Manutenção", 3], D: ["Úteis", 3], E: ["Impressoras", 3], F: ["Desempenho", 9] };
for (const m of MODULES) {
  const [label, n] = expected[m.key] ?? ["?", -1];
  check(`[${m.key}] ${m.label}: ${m.features.length} ferramentas (esperado ${label}, ${n})`, m.label === label && m.features.length === n);
}
check("SECTIONS é a lista de módulos", SECTIONS === MODULES);

// --- Sem duplicação: cada ferramenta aparece uma única vez no app completo ---
const visible = SECTIONS.flatMap((s) => s.features);
check("app completo: nenhum cartão-atalho visível", visible.every((f) => !f.opens));
const resolved = visible.map((f) => resolveFeature(ALL_SECTIONS, f).id);
check("app completo: nenhuma ferramenta aparece em dois cartões", new Set(resolved).size === resolved.length);
const allShortcuts = ALL_SECTIONS.flatMap((s) => s.features.filter((f) => f.opens).map((f) => ({ module: s.id, f })));
check(`atalhos existem só para as edições de um módulo (${allShortcuts.length})`, allShortcuts.length === 7);
const edition = (id: string) => hideRedundantShortcuts(selectModules(ALL_MODULES, id), ALL_MODULES)[0].features.filter((f) => f.opens).map((f) => f.id).join(",");
check("Formatacao.exe mostra os atalhos de Programas, Pendrive e Buscar Drivers", edition("formatacao") === "programas-atalho,pendrive-instalacao,buscar-drivers-formatacao");
check("Manutencao.exe mostra os atalhos de BitLocker, Licença e Limpeza de Sistema (F4)", edition("manutencao") === "bitlocker-manutencao,ativacao,limpeza-sistema-manutencao");
check("Sistema.exe mostra o atalho do HWMonitor", edition("sistema") === "hwmonitor-sistema");
check("edições sem atalhos: Úteis, Impressoras e Desempenho", ["uteis", "impressoras", "desempenho"].every((id) => edition(id) === ""));
check("edição de dois módulos esconde o atalho cujo destino está no menu", !hideRedundantShortcuts(selectModules(ALL_MODULES, "formatacao,sistema"), ALL_MODULES)[0].features.some((f) => f.id === "programas-atalho"));
check("ALL_SECTIONS mantém os atalhos (resolução e checklist)", findFeature(ALL_SECTIONS, "bitlocker-manutencao") !== null);

// --- Telas ---
const keys = Object.keys(FEATURE_PAGES);
const pageOwners = new Map<string, string[]>();
for (const m of MODULES) for (const k of Object.keys(m.pages)) pageOwners.set(k, [...(pageOwners.get(k) ?? []), m.id]);
check(`registro tem telas (${keys.length})`, keys.length > 0);
check("nenhuma tela registrada por dois módulos", [...pageOwners.values()].every((o) => o.length === 1));
const cards = SECTIONS.flatMap((s) => s.features);
for (const k of keys) {
  const owners = cards.filter((f) => f.id === k);
  check(`tela "${k}" pertence a exatamente 1 cartão (${owners.map((o) => o.code).join(",") || "nenhum"})`, owners.length === 1);
}
for (const f of cards.filter((f) => f.status !== "planejado" && !f.opens)) check(`${f.code} (${f.status}) tem tela registrada`, keys.includes(f.id));
for (const { f } of allShortcuts) check(`atalho "${f.id}" aponta para uma tela registrada`, keys.includes(f.opens!));
check("B1 marcado como integrado", cards.find((f) => f.code === "B1")?.status === "disponivel");

// --- Isolamento: um módulo não importa outro; o core só conhece os módulos pelo registro ---
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f).split(String.fromCharCode(92)).join("/");
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|css)$/.test(p) ? [p] : [];
});
const IMPORT = /(?:from\s*|import\s*\(?\s*|@import\s+)["'](\.{1,2}\/[^"']+)["']/g;
const resolveRel = (file: string, spec: string) => {
  const parts = file.split("/").slice(0, -1);
  for (const s of spec.split("/")) s === ".." ? parts.pop() : s !== "." && parts.push(s);
  return parts.join("/");
};
for (const m of folders) {
  const bad = walk(`src/modules/${m}`).flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(IMPORT)].map((x) => resolveRel(f, x[1])).filter((t) => t.startsWith("src/modules/") && !t.startsWith(`src/modules/${m}/`)).map((t) => `${f} -> ${t}`));
  check(`módulo ${m} não importa outros módulos${bad.length ? ": " + bad.join("; ") : ""}`, bad.length === 0);
}
const coreBad = walk("src/core").flatMap((f) =>
  [...readFileSync(f, "utf8").matchAll(IMPORT)].map((x) => resolveRel(f, x[1])).filter((t) => t.startsWith("src/modules")).map((t) => `${f} -> ${t}`));
check(`core não importa módulos diretamente${coreBad.length ? ": " + coreBad.join("; ") : ""}`, coreBad.length === 0);
check("registro encontra os módulos por import.meta.glob", /import\.meta\.glob<[^>]+>\("\.\.\/\.\.\/modules\/\*\/module\.ts", \{ eager: true \}\)/.test(readFileSync("src/core/registry/index.ts", "utf8")));

// --- Edições (.exe de um módulo): VITE_TOOLKIT_MODULES escolhe o menu; telas de todos os módulos continuam registradas ---
check("sem edição: app completo (todos os módulos no menu, EDITION nula)", MODULES.length === ALL_MODULES.length && EDITION === null);
check("edição vazia ou só espaços = completo", selectModules(ALL_MODULES, "").length === 6 && selectModules(ALL_MODULES, " , ").length === 6 && selectModules(ALL_MODULES, undefined).length === 6);
check("edição de um módulo: só ele no menu", selectModules(ALL_MODULES, "impressoras").map((m) => m.key).join() === "E");
check("edição de Desempenho: só F no menu", selectModules(ALL_MODULES, "desempenho").map((m) => m.key).join() === "F");
check("edição com dois módulos mantém a ordem A–F", selectModules(ALL_MODULES, "uteis, formatacao").map((m) => m.key).join() === "A,D");
let threw = false;
try { selectModules(ALL_MODULES, "naoexiste"); } catch { threw = true; }
check("módulo inexistente na edição gera erro claro", threw);
for (const m of ALL_MODULES) {
  // Em cada edição, todo cartão do menu abre uma tela que existe no pacote (atalhos resolvem em módulos fora do menu).
  const broken = m.features.filter((f) => !FEATURE_PAGES[resolveFeature(ALL_SECTIONS, f).id]).map((f) => f.code);
  check(`edição ${m.label}: todos os ${m.features.length} cartões abrem uma tela${broken.length ? " (sem tela: " + broken.join(",") + ")" : ""}`, broken.length === 0);
}
check("Manutenção sozinha: o atalho do BitLocker abre a tela A3 (cartão de Formatação, fora do menu)", resolveFeature(ALL_SECTIONS, selectModules(ALL_MODULES, "manutencao")[0].features.find((f) => f.id === "bitlocker-manutencao")!).id === "bitlocker");
check("Formatação sozinha: o checklist acha a Licença (B4) entre os módulos fora do menu", !findFeature(selectModules(ALL_MODULES, "formatacao"), "licenca") && findFeature(ALL_SECTIONS, "licenca")?.feature.code === "B4");
const app = readFileSync("src/core/App.tsx", "utf8");
check("App: no completo, só abre cartões do módulo ativo (fallback apenas em edição)", app.includes("(openFeatureId && EDITION ? (findFeature(ALL_SECTIONS, openFeatureId)?.feature ?? null) : null)"));
check("App: checklist só troca de aba se o módulo está no menu", app.includes("if (SECTIONS.includes(hit.section)) setActiveId(hit.section.id);"));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
