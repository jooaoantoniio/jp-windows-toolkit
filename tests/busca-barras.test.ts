// Etapa 3: busca de ferramentas (Ctrl+K), contagem na barra lateral e indicadores do rodapé.
import { existsSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { Sidebar } from "../src/core/components/layout/Sidebar";
import { normalize, searchFeatures } from "../src/core/registry/search";
import { SECTIONS } from "../src/core/registry";
import { FEATURE_PAGES } from "../src/core/registry";
import { privilegeState } from "../src/core/summary/privilege";
import { unavailableProvider } from "../src/core/services/system/providers";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

console.log("--- Busca ---");
const titles = (q: string) => searchFeatures(SECTIONS, q).map((h) => h.feature.title);
check("normaliza acentos e maiúsculas", normalize("Licença DO Windows") === "licenca do windows");
check("sem texto: nenhum resultado", titles("").length === 0 && titles("   ").length === 0);
check("acha por título sem acento ('licenca')", titles("licenca").includes("Licença do Windows"));
check("acha por descrição ('s.m.a.r.t')", titles("s.m.a.r.t").includes("Saúde do HD"));
check("busca em TODOS os módulos ('driver' traz A, B e C)", new Set(searchFeatures(SECTIONS, "driver").map((h) => h.section.key)).size >= 3);
check("várias palavras: todas precisam aparecer", titles("backup drivers").includes("Backup de Drivers") && !titles("backup xyzabc").length);
check("título que começa com a busca vem primeiro", titles("rede")[0] === "Rede");
check("sem resultado devolve lista vazia", titles("zzzzzz").length === 0);
check("limite de resultados", searchFeatures(SECTIONS, "a", 5).length <= 5);
check("cada resultado traz o módulo certo", searchFeatures(SECTIONS, "anydesk")[0]?.section.id === "manutencao" && searchFeatures(SECTIONS, "remover boot").length === 0);
check("todo cartão encontrável tem tela registrada", SECTIONS.flatMap((s) => s.features).filter((f) => !f.opens).every((f) => Boolean(FEATURE_PAGES[f.id])));
check("atalhos não aparecem na busca (a ferramenta de origem aparece uma vez)", titles("programas instalados").length === 1);

console.log("--- Barra superior ---");
const top = read("src/core/components/layout/TopBar.tsx");
const search = read("src/core/components/layout/ToolSearch.tsx");
check("placeholder pedido", search.includes("Buscar ferramenta em todos os módulos…"));
check("Ctrl+K foca o campo", /ctrlKey \|\| e\.metaKey/.test(search) && /key\.toLowerCase\(\) === "k"/.test(search) && /\.focus\(\)/.test(search));
check("combobox acessível (listbox, option, aria-activedescendant)", ["role=\"combobox\"", "role=\"listbox\"", "role=\"option\"", "aria-activedescendant"].every((s) => search.includes(s)));
check("setas, Enter e Esc tratados", ["ArrowDown", "ArrowUp", "Enter", "Escape"].every((k) => search.includes(`"${k}"`)));
check("mantém relógio e botão de tema", top.includes("topbar__clock") && top.includes("topbar__theme"));
check("atalhos A–D saem do topo (continuam na barra lateral)", !top.includes("topbar__hint") && read("src/core/components/layout/Sidebar.tsx").includes("sidebar__key"));
const app = read("src/core/App.tsx");
check("App ainda trata A/B/C/D e ignora Ctrl", /s\.key\.toLowerCase\(\) === e\.key\.toLowerCase\(\)/.test(app) && /e\.ctrlKey \|\| e\.altKey/.test(app));
check("escolher resultado troca de módulo e abre a ferramenta", /setActiveId\(section\.id\);\s*handleFeature\(feature\)/.test(app));

console.log("--- Barra lateral ---");
const html = (privilege: any, online: boolean) =>
  renderToStaticMarkup(createElement(Sidebar, { sections: SECTIONS, activeId: "formatacao", privilege, online, version: "9.9", onSelect: () => {}, onRestartClick: () => {} }));
const h = html("admin", true);
for (const s of SECTIONS) check(`contagem de ${s.label}: ${s.features.length}`, new RegExp(`title="${s.features.length} ferramentas"[^>]*>${s.features.length}<`).test(h));
check("admin: 'Executando como Administrador' (verde)", /is-ok">Executando como Administrador/.test(h));
check("sem admin: 'Sem privilégios de admin' (amarelo)", /is-warn">Sem privilégios de admin/.test(html("user", true)));
check("internet: conectada (verde) / sem internet (amarelo)", /is-ok">Internet conectada/.test(h) && /is-warn">Sem internet/.test(html("admin", false)));
check("privilégio não lido não vira verde nem amarelo", /is-idle">Privilégios não verificados/.test(html("unknown", true)) && /is-idle">Verificando/.test(html("checking", true)));
check("o rodapé não mostra mais 'Ambiente: Desktop'", !/Ambiente/.test(h));
const css = read("src/core/components/layout/Sidebar.css");
check("rodapé não corta: textos quebram e o rodapé não encolhe", /overflow-wrap: anywhere/.test(css) && /\.sidebar__footer \{\s*flex: none/.test(css) && !/\.sidebar__restart \{[^}]*nowrap/.test(css));

console.log("--- Marca no topo da barra lateral ---");
check("nome do app e versão logo abaixo, acima de Módulos", h.indexOf("Toolkit Técnico") > -1 && h.indexOf("Versão 9.9") > h.indexOf("Toolkit Técnico") && h.indexOf("Versão 9.9") < h.indexOf("Módulos") && h.split("Versão 9.9").length === 2);
check("logotipo JP 32x32 na marca da barra lateral", /\.sidebar__logo \{[^}]*width: 32px;[^}]*height: 32px/.test(css) && /<img class="sidebar__logo" src="\/logo\.png"/.test(h));

console.log("--- Console inferior removido ---");
const shell = read("src/core/components/layout/AppShell.tsx") + read("src/core/components/layout/AppShell.css");
check("o layout não tem mais a linha nem a propriedade do console", !/console/i.test(shell) && /grid-template-rows: var\(--topbar-height\) auto minmax\(0, 1fr\);/.test(shell));
check("o App não monta mais o console", !/LogConsole|useLogEntries|consoleCollapsed/.test(read("src/core/App.tsx")));
check("o componente do console foi apagado", !existsSync("src/core/components/console"));
check("nenhum aviso da interface manda olhar o console", !/no console/i.test(read("src/modules/formatacao/pages/BackupUsuarioPage.tsx") + read("src/modules/formatacao/pages/BackupDriversPage.tsx")));

console.log("--- Privilégios ---");
const real = (isElevated: boolean) => ({ status: "ok", data: { privileges: { status: "available", value: { isElevated } } } }) as any;
check("elevado → admin; não elevado → user", privilegeState(real(true)) === "admin" && privilegeState(real(false)) === "user");
check("carregando → checking; falha ou indisponível → unknown", privilegeState({ status: "loading" }) === "checking" && privilegeState({ status: "unavailable", reason: "x" }) === "unknown" && privilegeState({ status: "ok", data: await unavailableProvider.collect() }) === "unknown");

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
