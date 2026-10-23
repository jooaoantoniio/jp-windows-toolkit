// B6 — Eventos Críticos: validação, eventos conhecidos, agrupamento/filtros, texto salvo, fluxo, tela e
// conferências do código (somente leitura; só Sistema e Aplicativo). Dados sintéticos no MESMO formato da
// leitura real (a leitura real é testada no Rust).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/components/feature/FeatureContext";
import { SECTIONS } from "../src/data/sections";
import { readEvents, type EventsResult } from "../src/eventlog/api";
import { KNOWN, lookupKnown } from "../src/eventlog/known";
import { parseEventReport } from "../src/eventlog/validate";
import { buildEventsReport, emptyHint, eventsFileName, filterEvents, groupEvents, loadEvents, summarize, type EventLogger } from "../src/eventlog/view";
import type { EventEntry, EventLevel } from "../src/eventlog/types";
import { FEATURE_PAGES } from "../src/features";
import { EventosCriticosPage } from "../src/features/sistema/EventosCriticosPage";
import { LogProvider } from "../src/logging/LogProvider";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const NOW = 1_792_713_600_000;
const H = 3_600_000;
let rid = 1000;
const ev = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  channel: "System", provider: "Service Control Manager", eventId: 7000, level: 2, timeMs: NOW - H, recordId: rid--,
  message: "Não foi possível iniciar o serviço Steam Client Service.", ...extra,
});
const rep = (events: unknown[], extra: Record<string, unknown> = {}) => ({
  readAtMs: NOW, computer: "PC-TESTE", days: 7, warnings: false, events, truncated: [], errors: [], ...extra,
});
const sample = () => [
  ev({ provider: "Microsoft-Windows-Kernel-Power", eventId: 41, level: 1, timeMs: NOW - 1 * H, message: "O sistema foi reiniciado sem ser desligado corretamente." }),
  ev({ timeMs: NOW - 2 * H }),
  ev({ timeMs: NOW - 3 * H }),
  ev({ provider: "disk", eventId: 7, level: 2, timeMs: NOW - 4 * H, message: "O dispositivo \\Device\\Harddisk0\\DR0 tem um bloco inválido." }),
  ev({ channel: "Application", provider: "Application Error", eventId: 1000, timeMs: NOW - 5 * H, message: null }),
  ev({ provider: "Microsoft-Windows-DistributedCOM", eventId: 10016, timeMs: NOW - 6 * H, message: "Permissão de ativação..." }),
  ev({ provider: "Microsoft-Windows-DistributedCOM", eventId: 10016, timeMs: NOW - 7 * H, message: null }),
];

console.log("--- Validação ---");
const ok = parseEventReport(rep(sample()));
check("leitura completa aceita", ok?.events.length === 7 && ok.days === 7 && ok.computer === "PC-TESTE");
check("mensagem ausente continua null", ok?.events[4].message === null);
check("lista vazia é uma resposta válida", parseEventReport(rep([]))?.events.length === 0);
check("avisos aceitos quando pedidos", parseEventReport(rep([ev({ level: 3 })], { warnings: true }))?.events[0].level === 3);
check("campo extra não é repassado", !JSON.stringify(parseEventReport(rep([ev({ userId: "S-1-5-21-123", user: "joao" })]))).includes("joao"));
check("log com erro de leitura e truncado aceitos", parseEventReport(rep([], { truncated: ["System"], errors: [{ channel: "Application", message: "Acesso negado." }] }))?.errors.length === 1);
for (const [name, v] of [
  ["resposta nula", null],
  ["período inventado", rep([], { days: 5 })],
  ["log inventado (Segurança)", rep([ev({ channel: "Security" })])],
  ["nível inventado", rep([ev({ level: 4 })])],
  ["aviso sem ter sido pedido", rep([ev({ level: 3 })], { warnings: false })],
  ["evento fora do período", rep([ev({ timeMs: NOW - 40 * 86_400_000 })])],
  ["evento no futuro", rep([ev({ timeMs: NOW + 3_600_000 })])],
  ["fora de ordem (mais antigo antes)", rep([ev({ timeMs: NOW - 5 * H }), ev({ timeMs: NOW - 1 * H })])],
  ["provedor vazio", rep([ev({ provider: "" })])],
  ["ID negativo", rep([ev({ eventId: -1 })])],
  ["mensagem não texto", rep([ev({ message: 5 })])],
  ["erro de log sem mensagem", rep([], { errors: [{ channel: "System", message: "" }] })],
] as [string, unknown][]) {
  check(`recusada: ${name}`, parseEventReport(v) === null);
}

console.log("--- Eventos conhecidos ---");
check("Kernel-Power 41 = reinício inesperado", lookupKnown("Microsoft-Windows-Kernel-Power", 41)?.topic === "energia");
check("provedor sem diferenciar maiúsculas", lookupKnown("DISK", 153)?.topic === "disco");
check("tela azul", lookupKnown("Microsoft-Windows-WER-SystemErrorReporting", 1001)?.topic === "tela-azul");
check("ID desconhecido do mesmo provedor não casa", lookupKnown("disk", 9999) === null && lookupKnown("Provedor Qualquer", 41) === null);
check("todo evento conhecido tem título e orientação", KNOWN.every((k) => k.title.length > 10 && k.hint.length > 20 && k.ids.length > 0));

console.log("--- Agrupamento e filtros ---");
const events = ok!.events as EventEntry[];
const groups = groupEvents(events);
check("agrupa por provedor + ID", groups.length === 5, groups.map((g) => g.key).join(" | "));
check("crítico primeiro", groups[0].level === 1 && groups[0].provider === "Microsoft-Windows-Kernel-Power");
check("depois o mais frequente", groups[1].provider === "Service Control Manager" && groups[1].count === 2);
check("contagem e datas do grupo", groups[1].firstMs === NOW - 3 * H && groups[1].lastMs === NOW - 2 * H && groups[1].events[0].timeMs === NOW - 2 * H);
check("mensagem de exemplo vem da ocorrência mais recente com texto", groups.find((g) => g.provider === "Microsoft-Windows-DistributedCOM")!.sample === "Permissão de ativação...");
check("grupo sem nenhuma mensagem tem exemplo nulo", groups.find((g) => g.provider === "Application Error")!.sample === null);
check("mesmo ID em logs diferentes não se mistura", groupEvents([ev({ channel: "System" }), ev({ channel: "Application" })] as unknown as EventEntry[]).length === 2);
const all = new Set<EventLevel>([1, 2, 3]);
const f = (o: Partial<Parameters<typeof filterEvents>[1]>) => filterEvents(events, { levels: all, channel: "todos", query: "", hideNoise: false, ...o });
check("filtro de nível", f({ levels: new Set<EventLevel>([1]) }).length === 1);
check("filtro de log", f({ channel: "Application" }).length === 1);
check("busca na mensagem", f({ query: "steam" }).length === 2);
check("busca pela explicação conhecida", f({ query: "reiniciou sem desligar" }).length === 1);
check("busca por ID", f({ query: "10016" }).length === 2);
check("ocultar eventos inofensivos", f({ hideNoise: true }).length === 5);
check("filtros não alteram a lista original", events.length === 7);

console.log("--- Resumo ---");
const s = summarize(events);
check("contagem por nível", s.byLevel[1] === 1 && s.byLevel[2] === 6 && s.byLevel[3] === 0);
check("alertas só dos assuntos de destaque, em ordem", s.alerts.map((a) => a.topic).join(",") === "energia,disco" && s.alerts[0].count === 1);
check("assuntos comuns (serviço, DCOM) não viram alerta", !s.alerts.some((a) => a.topic === "servico" || a.topic === "ruido") && s.topics.servico === 2 && s.topics.ruido === 2);
check("sem eventos: sem alertas", summarize([]).alerts.length === 0);

console.log("--- Texto salvo ---");
const text = buildEventsReport(ok!, events);
for (const part of ["Eventos críticos do Windows", "Computador: PC-TESTE", "últimos 7 dia(s)", "Críticos: 1 | Erros: 6", "Sinais de atenção:", "Reinício ou desligamento inesperado: 1", "[Crítico] Microsoft-Windows-Kernel-Power #41", "O computador reiniciou sem desligar corretamente", "Mensagem: O sistema foi reiniciado", "[Erro] Service Control Manager #7000 (Sistema) — 2x", "omitidos"]) {
  check(`texto contém "${part}"`, text.includes(part), text);
}
check("texto só tem o que foi filtrado", !buildEventsReport(ok!, f({ levels: new Set<EventLevel>([1]) })).includes("Service Control Manager"));
check("sem eventos: texto informa", buildEventsReport(parseEventReport(rep([]))!, []).includes("Nenhum evento no período."));
check("limite de grupos no texto", (buildEventsReport(ok!, Array.from({ length: 60 }, (_, i) => ev({ eventId: 100 + i, timeMs: NOW - i * 1000, recordId: 5000 - i })) as unknown as EventEntry[]).match(/^\[Erro\]/gm) ?? []).length === 40);
check("aviso de log truncado no texto", buildEventsReport(parseEventReport(rep([], { truncated: ["System"] }))!, []).includes("mais eventos do que o limite"));
check("nome do arquivo", /^Eventos_PC-TESTE_\d{4}-\d{2}-\d{2}\.txt$/.test(eventsFileName(ok!)) && !/[\\/:*?"<>|]/.test(eventsFileName({ ...ok!, computer: "PC/..\\X:Y" })));
check("texto vazio explica", emptyHint("", 0).title.includes("Nenhum evento crítico") && emptyHint("zzz", 5).body.includes('"zzz"'));

console.log("--- Fluxo de leitura ---");
const logs: string[] = [];
const logger: EventLogger = {
  info: (m) => logs.push(`INFO ${m}`),
  success: (m) => logs.push(`OK ${m}`),
  warning: (m) => logs.push(`WARN ${m}`),
  error: (m) => logs.push(`ERR ${m}`),
};
{
  const withIssues = parseEventReport(rep(sample(), { truncated: ["System"], errors: [{ channel: "Application", message: "O log \"Application\" não existe." }] }))!;
  const r = await loadEvents(async (d, w) => (d === 7 && w === false ? ({ status: "ok", report: withIssues } as EventsResult) : { status: "error", message: "parâmetros" }), 7, false, logger, "[B6]");
  check("leitura ok: pede o período escolhido e resume no console", r.status === "ok" && logs.some((l) => l.includes("últimos 7 dia(s)")) && logs.some((l) => l.startsWith("OK") && l.includes("1 crítico(s), 6 erro(s)")));
  check("alertas, truncamento e log com erro vão para o console", logs.some((l) => l.startsWith("WARN") && l.includes("Reinício ou desligamento inesperado")) && logs.some((l) => l.includes("mais eventos do que o limite")) && logs.some((l) => l.includes("não existe")));
  logs.length = 0;
  const e = await loadEvents(async () => ({ status: "error", message: "acesso negado" }), 1, false, logger, "[B6]");
  check("erro vira estado de erro, registrado", e.status === "error" && logs.some((l) => l.startsWith("ERR") && l.includes("acesso negado")));
  const u = await loadEvents(async () => ({ status: "unavailable", message: "Disponível apenas no aplicativo desktop." }), 1, false, logger, "[B6]");
  check("indisponível não é erro", u.status === "unavailable");
}
check("navegador: nada é lido", (await readEvents(7, false)).status === "unavailable");

console.log("--- Tela ---");
const feature = SECTIONS.find((s) => s.id === "sistema")!.features.find((f) => f.id === "eventos")!;
check("cartão: 'Eventos Críticos', disponível, somente leitura", feature.title === "Eventos Críticos" && feature.status === "disponivel" && feature.risk === "leitura");
check("tela registrada", FEATURE_PAGES["eventos"] === EventosCriticosPage);
const html = renderToStaticMarkup(
  createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature, runtime: "browser" } }, createElement(EventosCriticosPage))),
);
const plain = html.replace(/<[^>]+>/g, " ");
check("aviso: somente leitura e Segurança nunca é lido", plain.includes("Somente leitura") && plain.includes("Segurança nunca é lido"));
check("períodos e opção de avisos", ["Últimas 24 h", "7 dias", "30 dias", "Incluir avisos"].every((t) => plain.includes(t)));
check("sem leitura: tabela explica e copiar/salvar não aparecem", plain.includes("Eventos não lidos") && !plain.includes("Copiar resumo") && !plain.includes("Salvar como"));

console.log("--- Código: segurança ---");
const rustFiles = ["mod", "parse", "win"].map((f) => read(`src-tauri/src/eventlog/${f}.rs`).replace(/\r\n/g, "\n"));
const rustCode = rustFiles
  .map((x) => x.split("#[cfg(test)]\nmod tests")[0])
  .join("\n")
  .replace(/^\s*\/\/.*$/gm, "");
check("conferência cobre os três arquivos", rustFiles.every((x) => x.length > 300) && rustCode.includes("EvtQuery") && rustCode.includes("fn redact_user_paths"));
for (const bad of ["EvtClearLog", "EvtExportLog", "EvtArchiveExportedLog", "EvtSaveChannelConfig", "EvtSetChannelConfigProperty", "EvtSubscribe", "ReportEvent", "RegisterEventSource", "Command::new", "wevtutil", "remove_file", "remove_dir", "std::fs::write"]) {
  check(`não usa ${bad}`, !rustCode.includes(bad));
}
check("logs consultados: lista fixa Sistema e Aplicativo (sem Segurança)", rustCode.includes('["System", "Application"]') && !/"Security"/.test(rustCode));
check("período validado no backend", rustCode.includes("days_allowed(days)") && rustCode.includes("ALLOWED_DAYS"));
check("limite de eventos por log", rustCode.includes("LIMIT_PER_CHANNEL"));
check("nome do usuário removido das mensagens (toda mensagem passa por clean_message → redact_user_paths)", rustCode.includes("clean_message(&from_wide(&text), MAX_MESSAGE_CHARS)") && rustCode.includes("redact_user_paths(raw)"));
check("execução em thread de bloqueio", /read_critical_events[\s\S]{0,300}spawn_blocking/.test(rustCode));
check("comando registrado", read("src-tauri/src/lib.rs").includes("eventlog::read_critical_events"));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');

process.exit(fail ? 1 : 0);
