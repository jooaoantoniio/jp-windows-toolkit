// B3 — Programas Instalados: validação, filtros, texto da lista, fluxo de "Atualizar lista", tela e
// conferências do código. Dados sintéticos no MESMO formato da leitura real (a leitura real é testada no Rust).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/components/feature/FeatureContext";
import { SECTIONS } from "../src/data/sections";
import { FEATURE_PAGES } from "../src/features";
import { ProgramasInstaladosPage } from "../src/features/sistema/ProgramasInstaladosPage";
import { LogProvider } from "../src/logging/LogProvider";
import { listPrograms, type ProgramResult } from "../src/programs/api";
import { buildProgramsReport, emptyHint, filterPrograms, loadPrograms, programsFileName, summarize, type ProgramLogger } from "../src/programs/inventory";
import { parseProgramReport } from "../src/programs/validate";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const prog = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: "Google Chrome", version: "156.0.8078.47", publisher: "Google LLC", installDate: "2026-10-22", sizeBytes: 535_374_848,
  category: "app", scope: "machine", bits: 64, ...extra,
});
const report = (programs: unknown[], extra: Record<string, unknown> = {}) => ({ readAtMs: 1_792_000_000_000, computer: "PC-TESTE", programs, skipped: 0, ...extra });
const sample = () => [
  prog(),
  prog({ name: "7-Zip", version: "24.08", publisher: "Igor Pavlov", installDate: "2025-01-10", sizeBytes: 5_000_000 }),
  prog({ name: "Cursor (User)", version: "3.26", publisher: "Anysphere", installDate: "2026-10-21", sizeBytes: null, scope: "user", bits: null }),
  prog({ name: "Programa sem dados", version: null, publisher: null, installDate: null, sizeBytes: null, bits: null }),
  prog({ name: "KB5034123", category: "update", version: null, publisher: "Microsoft", sizeBytes: null, installDate: null }),
  prog({ name: "Microsoft Visual C++ Runtime", category: "system", sizeBytes: 20_000_000 }),
];

console.log("--- Validação ---");
const ok = parseProgramReport(report(sample()));
check("leitura completa aceita", ok?.programs.length === 6 && ok.computer === "PC-TESTE");
check("dado ausente continua null (não vira texto)", ok?.programs[3].version === null && ok.programs[3].publisher === null && ok.programs[3].installDate === null);
check("lista vazia é uma resposta válida", parseProgramReport(report([]))?.programs.length === 0);
check("computador não informado (null) aceito", parseProgramReport(report([], { computer: null }))?.computer === null);
check("campo extra não é repassado", !JSON.stringify(parseProgramReport(report([prog({ uninstallString: "C:\\Users\\Joao\\x.exe /S" })]))).includes("Joao"));
for (const [name, v] of [
  ["resposta nula", null],
  ["sem programas", { readAtMs: 1, computer: null, skipped: 0 }],
  ["nome vazio", report([prog({ name: "" })])],
  ["categoria inventada", report([prog({ category: "jogo" })])],
  ["origem inventada", report([prog({ scope: "rede" })])],
  ["data inválida", report([prog({ installDate: "14/03/2025" })])],
  ["tamanho zero (deveria ser nulo)", report([prog({ sizeBytes: 0 })])],
  ["tamanho negativo", report([prog({ sizeBytes: -5 })])],
  ["bits inválidos", report([prog({ bits: 16 })])],
  ["programa do usuário com bits", report([prog({ scope: "user", bits: 64 })])],
  ["um item inválido invalida tudo", report([prog(), prog({ name: 5 })])],
  ["computador com tipo errado", report([], { computer: 7 })],
] as [string, unknown][]) {
  check(`recusada: ${name}`, parseProgramReport(v) === null);
}

console.log("--- Resumo e filtros ---");
const list = parseProgramReport(report(sample()))!.programs;
const s = summarize(list);
check("contagem por categoria", s.byCategory.app === 4 && s.byCategory.update === 1 && s.byCategory.system === 1 && s.total === 6);
check("tamanho total soma só programas com tamanho informado", s.appsBytes === 535_374_848 + 5_000_000 && s.appsWithoutSize === 2);
const names = (o: Parameters<typeof filterPrograms>[1]) => filterPrograms(list, o).map((p) => p.name);
check("padrão: só programas, por nome", names({ query: "", category: "app", sort: "nome" }).join(",") === "7-Zip,Cursor (User),Google Chrome,Programa sem dados");
check("atualizações separadas", names({ query: "", category: "update", sort: "nome" }).join(",") === "KB5034123");
check("componentes do sistema separados", names({ query: "", category: "system", sort: "nome" }).join(",") === "Microsoft Visual C++ Runtime");
check("'Todos' mostra tudo", names({ query: "", category: "todos", sort: "nome" }).length === 6);
check("busca por fabricante", names({ query: "igor", category: "app", sort: "nome" }).join(",") === "7-Zip");
check("busca por versão", names({ query: "156.0", category: "app", sort: "nome" }).join(",") === "Google Chrome");
check("busca ignora maiúsculas e espaços nas pontas", names({ query: "  CHROME ", category: "app", sort: "nome" }).join(",") === "Google Chrome");
check("mais recentes primeiro, sem data por último", names({ query: "", category: "app", sort: "data" }).join(",") === "Google Chrome,Cursor (User),7-Zip,Programa sem dados");
check("maiores primeiro, sem tamanho por último", names({ query: "", category: "app", sort: "tamanho" }).join(",") === "Google Chrome,7-Zip,Cursor (User),Programa sem dados");
check("filtrar não altera a lista original", list.length === 6 && list[0].name === "Google Chrome");
check("texto de lista vazia", emptyHint("app", "xyz").body.includes('"xyz"') && emptyHint("update", "").title.includes("atualiza"));

console.log("--- Texto da lista (copiar/salvar) ---");
const rows = filterPrograms(list, { query: "", category: "app", sort: "nome" });
const text = buildProgramsReport(rows, { category: "app", query: "", readAtMs: 1_792_000_000_000, computer: "PC-TESTE" });
for (const part of ["Programas instalados", "Computador: PC-TESTE", "Exibindo: programas — 4 item(ns)", "- 7-Zip | versão 24.08 | Igor Pavlov", "4,8 MB", "- Cursor (User)", "usuário atual", "todos os usuários, 64 bits", "- Programa sem dados | todos os usuários", "Microsoft Store"]) {
  check(`lista contém "${part}"`, text.includes(part), text);
}
check("a lista não inclui itens fora do filtro", !text.includes("KB5034123"));
check("busca aparece no cabeçalho", buildProgramsReport(rows.slice(0, 1), { category: "todos", query: "zip", readAtMs: 0 }).includes('(busca: "zip")'));
check("nome do arquivo", /^Programas_PC-TESTE_\d{4}-\d{2}-\d{2}\.txt$/.test(programsFileName("PC-TESTE", 1_792_000_000_000)));
check("nome do arquivo sem caracteres perigosos e com padrão", programsFileName("PC/..\\X:Y", 0).startsWith("Programas_PC..X") === false && !/[\\/:*?"<>|]/.test(programsFileName("PC/..\\X:Y", 0)) && programsFileName(null, 0).startsWith("Programas_PC_"));

console.log("--- Fluxo de 'Atualizar lista' ---");
const logs: string[] = [];
const logger: ProgramLogger = {
  info: (m) => logs.push(`INFO ${m}`),
  success: (m) => logs.push(`OK ${m}`),
  warning: (m) => logs.push(`WARN ${m}`),
  error: (m) => logs.push(`ERR ${m}`),
};
{
  const r = await loadPrograms(async () => ({ status: "ok", report: parseProgramReport(report(sample(), { skipped: 2 }))! }) as ProgramResult, logger, "[B3]");
  check("leitura ok devolve o relatório", r.status === "ok" && r.report.programs.length === 6);
  check("log: início, resumo e entradas ignoradas", logs.some((l) => l.includes("iniciada")) && logs.some((l) => l.startsWith("OK") && l.includes("4 programa(s), 1 atualização(ões) e 1 componente(s)")) && logs.some((l) => l.startsWith("WARN") && l.includes("2 entrada(s)")));
}
{
  logs.length = 0;
  const r = await loadPrograms(async () => ({ status: "error", message: "acesso negado" }), logger, "[B3]");
  check("erro vira estado de erro, registrado no console", r.status === "error" && logs.some((l) => l.startsWith("ERR") && l.includes("acesso negado")));
  const u = await loadPrograms(async () => ({ status: "unavailable", message: "Disponível apenas no aplicativo desktop." }), logger, "[B3]");
  check("indisponível não é tratado como erro", u.status === "unavailable");
}
check("navegador: nada é lido", (await listPrograms()).status === "unavailable");

console.log("--- Tela ---");
const feature = SECTIONS.find((s) => s.id === "sistema")!.features.find((f) => f.id === "programas")!;
check("cartão: 'Programas Instalados', disponível, somente leitura", feature.title === "Programas Instalados" && feature.status === "disponivel" && feature.risk === "leitura");
check("tela registrada", FEATURE_PAGES["programas"] === ProgramasInstaladosPage);
const html = renderToStaticMarkup(
  createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature, runtime: "browser" } }, createElement(ProgramasInstaladosPage))),
);
const plain = html.replace(/<[^>]+>/g, " ");
check("aviso de somente leitura", plain.includes("Nenhum programa é aberto, instalado") && plain.includes("Microsoft Store"));
check("sem leitura: tabela explica que a lista não foi carregada", plain.includes("Lista não carregada") && plain.includes("apenas no aplicativo desktop"));
check("sem leitura: copiar e salvar não aparecem", !plain.includes("Copiar lista") && !plain.includes("Salvar como"));

console.log("--- Código: segurança ---");
const rustFiles = ["mod", "parse", "win"].map((f) => read(`src-tauri/src/programs/${f}.rs`).replace(/\r\n/g, "\n"));
const rustCode = rustFiles.map((x) => x.split("#[cfg(test)]\nmod tests")[0]).join("\n");
check("conferência cobre os três arquivos", rustFiles.every((x) => x.length > 300) && rustCode.includes("RegEnumKeyExW") && rustCode.includes("fn classify"));
for (const bad of ["Command::new", "RegSetValue", "RegDeleteKey", "RegCreateKey", "remove_file", "remove_dir", "ShellExecute", "UninstallString", "InstallLocation", "KEY_WRITE", "KEY_ALL_ACCESS"]) {
  check(`não usa ${bad}`, !rustCode.includes(bad));
}
check("chaves abertas só para leitura (KEY_READ)", rustCode.includes("KEY_READ |") && !rustCode.includes("KEY_SET_VALUE"));
check("execução em thread de bloqueio (interface não trava)", /list_programs[\s\S]{0,200}spawn_blocking/.test(rustCode));
check("comando registrado", read("src-tauri/src/lib.rs").includes("programs::list_programs"));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');

process.exit(fail ? 1 : 0);
