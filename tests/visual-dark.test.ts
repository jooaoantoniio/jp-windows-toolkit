// Redesign "Dark Professional": tokens do tema, barra superior, barra lateral com o painel Computador, indicadores,
// cabeçalho dos módulos, cartões padronizados, busca por módulo e telas internas. Dados sintéticos.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureCard } from "../src/core/components/cards/FeatureCard";
import { Sidebar } from "../src/core/components/layout/Sidebar";
import { TopBar } from "../src/core/components/layout/TopBar";
import { readTheme } from "../src/core/lib/theme";
import { ALL_MODULES, SECTIONS } from "../src/core/registry";
import { TAG_ORDER } from "../src/core/registry/featureTags";
import { searchFeatures } from "../src/core/registry/search";
import { unavailableProvider } from "../src/core/services/system/providers";
import { MachineSummaryBar } from "../src/core/summary/MachineSummaryBar";
import { buildComputer, diskUsageTone, shortCpuName } from "../src/core/summary/computer";
import { SectionView } from "../src/core/views/SectionView";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);

console.log("--- Tema ---");
const theme = read("src/core/styles/theme.css");
const dark = theme.slice(theme.indexOf(':root[data-theme="dark"]'));
const PALETTE: [string, string][] = [
  ["--bg", "#080e16"],
  ["--bg-sidebar", "#0b1522"],
  ["--panel", "#101c2a"],
  ["--card", "#142232"],
  ["--border", "#26394d"],
  ["--accent", "#00b9f2"],
  ["--text", "#f1f5f9"],
  ["--text-dim", "#a7b4c3"],
  ["--success", "#22c55e"],
  ["--warning", "#eab308"],
  ["--fill-bad", "#ef4444"],
];
for (const [token, value] of PALETTE) check(`escuro: ${token} = ${value}`, new RegExp(`\\n\\s*${token}: ${value};`).test(dark));
check("azul secundário #087DBB no gradiente da marca", /--brand-gradient: linear-gradient\(135deg, #00b9f2 0%, #087dbb 100%\)/.test(theme));
check("tema claro continua definido (alternância preservada)", /:root \{\s*color-scheme: light;/.test(theme) && /--bg: #f3f3f3;/.test(theme));
check("padrão: escuro; claro só se o usuário escolheu", readTheme() === "dark" && /=== "light" \? "light" : "dark"/.test(read("src/core/lib/theme.ts")));

const cssFiles: string[] = [];
const walk = (dir: string) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".css")) cssFiles.push(p);
  }
};
walk("src");
const hardcoded = cssFiles
  .filter((f) => !f.replace(/\\/g, "/").endsWith("core/styles/theme.css"))
  .filter((f) => /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(read(f).replace(/\/\*[\s\S]*?\*\//g, "")));
check("nenhuma cor fixa fora do theme.css (tudo centralizado nos tokens)", hardcoded.length === 0, hardcoded.join(", "));

console.log("--- Barra superior ---");
const top = html(createElement(TopBar, { sections: SECTIONS, onPickTool: () => {} }));
check("logotipo, nome e subtítulo", top.includes('src="/logo.png"') && top.includes("Toolkit Técnico") && top.includes("Suporte • Manutenção • Otimização"));
check("busca global com o placeholder pedido e Ctrl K", top.includes('placeholder="Buscar ferramenta, módulo ou comando…"') && top.includes("Ctrl K") && top.includes('aria-keyshortcuts="Control+K"'));
check("botão de tema e data/hora", top.includes("topbar__theme") && /topbar__time">\d{2}:\d{2}:\d{2}/.test(top) && top.includes("topbar__date"));
check("ordem: marca, busca, tema/hora", top.indexOf("topbar__brand") < top.indexOf("tool-search") && top.indexOf("tool-search") < top.indexOf("topbar__meta"));
check("edição de um módulo aparece ao lado do nome", html(createElement(TopBar, { sections: SECTIONS, onPickTool: () => {}, edition: "Formatação" })).includes('topbar__edition">Formatação'));

console.log("--- Busca por módulo ---");
const byModule = searchFeatures(SECTIONS, "manutencao").map((h) => h.section.id);
check("o nome do módulo lista as ferramentas dele", byModule.length > 0 && byModule.every((id) => id === "manutencao"));
check("código do cartão continua encontrável ('A1')", searchFeatures(SECTIONS, "a1")[0]?.feature.code === "A1");
check("quem bate pelo título vem antes de quem bate só pelo módulo", searchFeatures(SECTIONS, "rede")[0]?.feature.title === "Rede");

console.log("--- Painel Computador (barra lateral) ---");
const GB = 1024 ** 3;
const snapshot = (over: Record<string, unknown> = {}) =>
  ({
    status: "ok",
    data: {
      windows: { status: "available", value: { productName: "Windows 11 Pro", edition: "Professional", displayVersion: "24H2", build: "26100", architecture: "x64", installDate: null } },
      cpu: { status: "available", value: { name: "Intel(R) Core(TM) i5-10400 CPU @ 2.90GHz", physicalCores: 6, logicalCores: 12, baseClockMhz: 2900 } },
      memory: { status: "available", value: { totalBytes: 16 * GB, availableBytes: null } },
      disks: { status: "available", value: [{ model: "X", mediaType: "SSD", busType: "NVMe", sizeBytes: 512 * GB }] },
      volumes: { status: "available", value: [{ mountPoint: "C:\\", label: "Windows", fileSystem: "NTFS", totalBytes: 400 * GB, freeBytes: 100 * GB, isSystem: true }] },
      ...over,
    },
  }) as any;
const pc = buildComputer({ snapshot: snapshot() });
check("Windows com versão", pc.windows.state === "ready" && pc.windows.value === "Windows 11 Pro · 24H2");
check("processador com nome curto (nome completo na dica)", pc.cpu.state === "ready" && pc.cpu.value === "Intel Core i5-10400" && pc.cpu.hint === "Intel(R) Core(TM) i5-10400 CPU @ 2.90GHz");
check("RAM total", pc.ram.state === "ready" && pc.ram.value === "16 GB");
check("disco principal: unidade, tipo e tamanho", pc.disk.state === "ready" && pc.disk.value === "C: · SSD · 400 GB");
check("uso do disco calculado do volume do Windows", pc.usage?.percent === 75 && pc.usage.tone === "ok" && pc.usage.text.startsWith("75% usado · 100 GB livres"));
check("cores do uso: <80 verde, 80–89 amarelo, >=90 vermelho", diskUsageTone(79) === "ok" && diskUsageTone(80) === "warn" && diskUsageTone(90) === "bad");
check("nome de CPU AMD preservado", shortCpuName("AMD Ryzen 5 5600G with Radeon Graphics") === "AMD Ryzen 5 5600G with Radeon Graphics");
const loading = buildComputer({ snapshot: { status: "loading" } });
check("carregando: sem valores e sem barra", [loading.windows, loading.cpu, loading.ram, loading.disk].every((i) => i.state === "loading") && loading.usage === null);
const none = buildComputer({ snapshot: { status: "ok", data: await unavailableProvider.collect() } });
check("sem leitura: indisponível, nunca valor inventado", [none.windows, none.cpu, none.ram, none.disk].every((i) => i.state === "unavailable") && none.usage === null);
const noVol = buildComputer({ snapshot: snapshot({ volumes: { status: "unavailable", reason: "falhou" } }) });
check("volume não lido: disco indisponível com o motivo", noVol.disk.state === "unavailable" && (noVol.disk as any).reason === "falhou" && noVol.usage === null);

const side = html(createElement(Sidebar, { sections: SECTIONS, activeId: "formatacao", privilege: "admin", online: true, onSelect: () => {}, onRestartClick: () => {}, machine: { snapshot: snapshot() } }));
check("barra lateral mostra Computador com os valores reais", ["Computador", "Windows 11 Pro · 24H2", "Intel Core i5-10400", "16 GB", "C: · SSD · 400 GB", "75% usado"].every((t) => side.includes(t)));
check("medidor acessível do uso do disco", side.includes('role="meter"') && side.includes('aria-valuenow="75"'));
check("status de admin, internet e Reiniciar PC continuam", side.includes("Executando como Administrador") && side.includes("Internet conectada") && side.includes("Reiniciar PC"));
check("módulo ativo marcado", /class="sidebar__item is-active" aria-current="page"[^>]*>.*?Formatação/.test(side));
const sideNone = html(createElement(Sidebar, { sections: SECTIONS, activeId: "formatacao", privilege: "user", online: false, onSelect: () => {}, onRestartClick: () => {} }));
check("sem leituras: 'Carregando…' e nenhum percentual", sideNone.includes("Carregando…") && !sideNone.includes("usado"));

console.log("--- Indicadores do topo ---");
const sources = { snapshot: snapshot(), health: { status: "loading" }, license: { status: "unavailable", reason: "sem acesso" }, bitlocker: { status: "loading" } } as any;
const bar = html(createElement(MachineSummaryBar, { sources, onReload: () => {} }));
check("seis cartões: Windows, CPU, RAM, Disco, Ativação, BitLocker", ["Windows", "CPU", "RAM", "Disco", "Ativação", "BitLocker"].every((t) => bar.includes(`${t}<`)) && (bar.match(/class="summary-chip /g) ?? []).length === 6);
check("valor real, carregando e indisponível (com o motivo na dica)", bar.includes("Windows 11 Pro · 24H2") && bar.includes("Carregando…") && bar.includes("Indisponível") && bar.includes("sem acesso"));

console.log("--- Módulos e cartões ---");
for (const m of ALL_MODULES) {
  const view = html(createElement(SectionView, { section: m, onActivate: () => {}, top: m.machineSummary ? createElement("div", { id: "indicadores" }) : undefined }));
  const ok =
    view.includes('class="section-view__icon"') &&
    view.includes(`>${m.label}</h1>`) &&
    view.includes(m.subtitle) &&
    view.includes("Ferramentas</h2>") &&
    (!m.machineSummary || view.indexOf('id="indicadores"') < view.indexOf("section-view__tools"));
  check(`[${m.key}] ${m.label}: ícone, título, descrição, painel de ferramentas${m.machineSummary ? " e indicadores no topo" : ""}`, ok);
}
const legend = html(createElement(SectionView, { section: ALL_MODULES[0], onActivate: () => {} }));
check("legenda única: offline, internet, admin, altera o disco", ["Funciona offline", "Usa internet", "Requer admin", "Altera o disco"].every((t, i, a) => legend.indexOf(t) > -1 && (i === 0 || legend.indexOf(a[i - 1]) < legend.indexOf(t))) && TAG_ORDER.join() === "offline,internet,admin,disco");

const card = html(createElement(FeatureCard, { feature: { id: "x", code: "Z1", title: "Teste", description: "Descrição longa", icon: "chip", risk: "leitura", status: "disponivel", tags: ["disco", "admin", "offline"] }, onActivate: () => {} }));
check("cartão: ícone, nome, descrição, etiquetas e seta", ["feature-card__icon", ">Teste<", "Descrição longa", "feature-card__chevron"].every((t) => card.includes(t)));
check("etiquetas na ordem da legenda", card.indexOf("tag-offline") < card.indexOf("tag-admin") && card.indexOf("tag-admin") < card.indexOf("tag-disco"));
check("descrição inteira na dica do cartão", card.includes('title="Descrição longa"'));
check("cartão que altera o disco fica vermelho", card.includes("feature-card is-destructive"));
const cardCss = read("src/core/components/cards/FeatureCard.css");
check("descrição limitada a duas linhas", /-webkit-line-clamp: 2;/.test(cardCss));
const grid = read("src/core/components/cards/FeatureGrid.css");
check("grade: 1 coluna, 2 a partir de 540px, 3 a partir de 900px (largura da área)", /container-type: inline-size/.test(grid) && /min-width: 540px\)[\s\S]*repeat\(2,/.test(grid) && /min-width: 900px\)[\s\S]*repeat\(3,/.test(grid));
check("painel lateral vai para baixo em janela estreita", /max-width: 1120px\)[\s\S]*grid-template-columns: minmax\(0, 1fr\);/.test(read("src/core/views/SectionView.css")));

console.log("--- Telas internas ---");
const fv = read("src/core/views/FeatureView.tsx");
check("cabeçalho da tela com ícone, título, código e descrição", ["feature-view__icon", "feature-view__title", "feature-view__code", "feature-view__desc"].every((c) => fv.includes(c)));
check("botão Voltar e Esc continuam", fv.includes("feature-view__back") && fv.includes('e.key !== "Escape"'));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
