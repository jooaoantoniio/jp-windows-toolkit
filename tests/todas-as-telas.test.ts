// Fumaça de navegação: toda aba (módulo) e toda tela registrada abre sem erro, no app completo e nas edições
// de um módulo; todo cartão visível leva a uma tela; nenhum atalho aponta para algo inexistente.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/core/components/feature/FeatureContext";
import { LogProvider } from "../src/core/logging/LogProvider";
import { ALL_MODULES, ALL_SECTIONS, FEATURE_PAGES, MODULES, hideRedundantShortcuts, selectModules } from "../src/core/registry";
import { findFeature, resolveFeature } from "../src/core/registry/shortcuts";
import { CHECKLIST_ITEMS } from "../src/core/checklist/store";
import { SectionView } from "../src/core/views/SectionView";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const render = (el: ReturnType<typeof createElement>): string | Error => {
  try {
    return renderToStaticMarkup(createElement(LogProvider, null, el));
  } catch (e) {
    return e instanceof Error ? e : new Error(String(e));
  }
};

console.log("--- Abas (módulos) ---");
for (const m of MODULES) {
  const Aside = m.aside;
  const html = render(createElement(SectionView, { section: m, onActivate: () => {}, aside: Aside ? createElement(Aside, { onOpenTool: () => {} }) : undefined }));
  check(`[${m.key}] ${m.label} abre e mostra os ${m.features.length} cartões`, typeof html === "string" && m.features.every((f) => html.includes(f.title)), html instanceof Error ? html.message : "");
}
for (const m of ALL_MODULES) {
  const ed = hideRedundantShortcuts(selectModules(ALL_MODULES, m.id), ALL_MODULES)[0];
  const html = render(createElement(SectionView, { section: ed, onActivate: () => {} }));
  check(`edição ${m.label}.exe abre (${ed.features.length} cartões)`, typeof html === "string", html instanceof Error ? html.message : "");
}

console.log("--- Telas ---");
for (const [id, Page] of Object.entries(FEATURE_PAGES)) {
  const hit = findFeature(ALL_SECTIONS, id);
  if (!hit || !Page) {
    check(`tela "${id}" tem cartão`, false);
    continue;
  }
  const html = render(createElement(FeatureContext.Provider, { value: { feature: hit.feature, runtime: "browser" } }, createElement(Page)));
  check(`[${hit.feature.code}] ${hit.feature.title} abre no navegador`, typeof html === "string" && html.length > 50, html instanceof Error ? html.message : "");
}

console.log("--- Cartões e atalhos ---");
for (const s of ALL_SECTIONS) {
  for (const f of s.features) {
    const target = resolveFeature(ALL_SECTIONS, f);
    check(`${s.key}/${f.id} → tela "${target.id}"`, f.status === "planejado" || Boolean(FEATURE_PAGES[target.id]));
  }
}
check("todo item do checklist abre uma tela", CHECKLIST_ITEMS.every((i) => Boolean(FEATURE_PAGES[resolveFeature(ALL_SECTIONS, findFeature(ALL_SECTIONS, i.card)!.feature).id])));

process.exit(fail ? 1 : 0);
