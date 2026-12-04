// Registro de módulos e telas: cada módulo de src/modules entra sozinho no menu; cada tela pertence a
// exatamente um cartão; todo cartão "interface"/"disponivel" tem tela; módulos não dependem uns dos outros.
import { ALL_MODULES, ALL_SECTIONS, EDITION, FEATURE_PAGES, MODULES, SECTIONS, selectModules } from "../src/core/registry";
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
const expected: Record<string, [string, number]> = { A: ["Formatação", 7], B: ["Sistema", 9], C: ["Manutenção", 5], D: ["Úteis", 3], E: ["Impressoras", 3], F: ["Desempenho", 9] };
for (const m of MODULES) {
  const [label, n] = expected[m.key] ?? ["?", -1];
  check(`[${m.key}] ${m.label}: ${m.features.length} ferramentas (esperado ${label}, ${n})`, m.label === label && m.features.length === n);
}
check("SECTIONS é a lista de módulos", SECTIONS === MODULES);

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
for (const f of cards.filter((f) => f.opens)) check(`atalho "${f.id}" aponta para uma tela registrada`, keys.includes(f.opens!));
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
