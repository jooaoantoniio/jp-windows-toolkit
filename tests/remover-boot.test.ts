// A3 — Remover Boot: leitura do BCD (validação, exibição, fluxo de "Carregar lista") com dados sintéticos.
import { readFileSync, readdirSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { readBootEntries, type BcdResult } from "../src/boot/api";
import { loadBootEntries, type BootLogger } from "../src/boot/reader";
import { parseBcdReport } from "../src/boot/validate";
import { BootEntriesTable } from "../src/features/formatacao/BootEntriesTable";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const CUR = "{12345678-9abc-4def-8123-456789abcdef}";
const OLD = "{11111111-2222-3333-4444-555555555555}";
const BOOTMGR = "{9dea862c-5cdd-4e70-acc1-f32b344d4795}";
const entry = (o: Record<string, unknown>): Record<string, unknown> => ({
  id: CUR, alias: null, description: "Windows 11", kind: "osloader", kindLabel: "Carregador do Windows", objectType: 0x10200003,
  path: "\\WINDOWS\\system32\\winload.efi", systemRoot: "\\WINDOWS", isDefault: false, menuPosition: null, firmwarePosition: null,
  inToolsMenu: false, isCurrent: false, ...o,
});
const okReport = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  readAtMs: 1, status: "ok", detail: null, errorCode: null, elevated: true, firmware: "UEFI", currentId: CUR, currentFound: true,
  defaultId: CUR, timeoutSeconds: 30, hiddenObjects: 3,
  entries: [
    entry({ id: BOOTMGR, alias: "{bootmgr}", description: "Windows Boot Manager", kind: "bootmgr", kindLabel: "Gerenciador de Inicialização do Windows", path: "\\EFI\\Microsoft\\Boot\\bootmgfw.efi", systemRoot: null, firmwarePosition: 1 }),
    entry({ isCurrent: true, isDefault: true, menuPosition: 1 }),
    entry({ id: OLD, description: null, path: null, systemRoot: null, menuPosition: null }),
  ],
  ...o,
});
const adminReport = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  readAtMs: 1, status: "needsAdmin", detail: "O Windows só permite ler o BCD a administradores.", errorCode: 5, elevated: false,
  firmware: "UEFI", currentId: CUR, currentFound: false, defaultId: null, timeoutSeconds: null, hiddenObjects: 0, entries: [], ...o,
});

console.log("--- Validação ---");
const ok = parseBcdReport(okReport());
check("leitura válida aceita (3 entradas)", ok?.entries.length === 3);
check("'requer administrador' válido aceito, com firmware e entrada atual", parseBcdReport(adminReport())?.firmware === "UEFI" && parseBcdReport(adminReport())?.currentId === CUR);
check("leitura válida sem entradas aceita", parseBcdReport(okReport({ entries: [], currentFound: false, defaultId: null }))?.entries.length === 0);
check("campo extra não repassado", !JSON.stringify(parseBcdReport(okReport({ segredo: "X1" }))).includes("X1"));
const bad: [string, unknown][] = [
  ["nulo", null],
  ["vazio", {}],
  ["estado desconhecido", okReport({ status: "talvez" })],
  ["'requer administrador' COM entradas", adminReport({ entries: okReport().entries })],
  ["'requer administrador' sem explicação", adminReport({ detail: null })],
  ["'requer administrador' com padrão", adminReport({ defaultId: CUR })],
  ["duas entradas 'em uso'", okReport({ entries: [entry({ isCurrent: true }), entry({ id: OLD, isCurrent: true })] })],
  ["'em uso' diferente do identificador informado", okReport({ currentId: OLD })],
  ["currentFound incoerente", okReport({ currentFound: false })],
  ["padrão diferente do informado", okReport({ defaultId: OLD })],
  ["ids repetidos", okReport({ entries: [entry({}), entry({})], currentFound: false, defaultId: null })],
  ["GUID inválido", okReport({ entries: [entry({ id: "{xyz}" })], currentFound: false, defaultId: null })],
  ["GUID em maiúsculas", okReport({ entries: [entry({ id: "{AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE}" })], currentFound: false, defaultId: null })],
  ["tipo desconhecido", okReport({ entries: [entry({ kind: "virus" })], currentFound: false, defaultId: null })],
  ["posição de menu 0", okReport({ entries: [entry({ menuPosition: 0 })], currentFound: false, defaultId: null })],
  ["campo de entrada ausente", okReport({ entries: [(({ path: _p, ...r }) => r)(entry({}))], currentFound: false, defaultId: null })],
  ["firmware inválido", okReport({ firmware: "EFI2" })],
];
for (const [n, v] of bad) check(`recusado: ${n}`, parseBcdReport(v) === null);

console.log("--- Exibição (tabela renderizada) ---");
const text = (r: unknown) => renderToStaticMarkup(createElement(BootEntriesTable, { report: r as never })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const t = text(ok);
check("identificador, alias, descrição e tipo exibidos", t.includes("{bootmgr}") && t.includes(BOOTMGR) && t.includes("Windows Boot Manager") && t.includes("Carregador do Windows"));
check("entrada atual marcada 'Em uso' + 'Padrão' + 'Menu nº 1'", /Windows 11 .*Em uso Padrão Menu nº 1/.test(t));
check("descrição e caminho ausentes: 'Sem descrição' / 'Não informado' (nada inventado)", t.includes("Sem descrição") && t.includes("Não informado"));
check("entrada fora de menus sinalizada", t.includes("Fora dos menus"));
check("bootmgr na ordem do firmware", t.includes("Firmware nº 1"));
check("sem leitura: tabela vazia com instrução", text(null).includes("Nenhuma entrada lida") && text(null).includes("Carregar lista"));
const ta = text(parseBcdReport(adminReport()));
check("sem administrador: 'Requer administrador' e nenhuma linha", ta.includes("Requer administrador") && !ta.includes("Em uso") && !ta.includes("Windows 11"));
const html = renderToStaticMarkup(createElement(BootEntriesTable, { report: ok }));
check("tabela não tem botões nem ações", !/<button/.test(html));

console.log("--- Fluxo de 'Carregar lista' e console ---");
type Line = [string, string, unknown];
const mk = () => {
  const lines: Line[] = [];
  const log: BootLogger = { info: (m, o) => lines.push(["info", m, o]), success: (m, o) => lines.push(["success", m, o]), warning: (m, o) => lines.push(["warning", m, o]), error: (m, o) => lines.push(["error", m, o]) };
  return { lines, log };
};
let calls = 0;
const seq: BcdResult[] = [{ status: "ok", report: parseBcdReport(adminReport())! }, { status: "ok", report: ok! }];
const q = async () => seq[calls++];
const a = mk();
const r1 = await loadBootEntries(q, a.log, "[A3]");
const b = mk();
const r2 = await loadBootEntries(q, b.log, "[A3]");
check("cada clique faz nova consulta", calls === 2);
check("leitura nova substitui a anterior", r1.status === "ok" && r1.report.status === "needsAdmin" && r2.status === "ok" && r2.report.entries.length === 3);
check("console: início registrado", a.lines[0][0] === "info" && /iniciada — somente leitura/.test(a.lines[0][1]));
check("console: sem administrador → aviso INDISPONÍVEL", a.lines.some(([lv, m, o]) => lv === "warning" && /requer administrador/.test(m) && (o as { tag?: string }).tag === "indisponivel"));
check("console: conclusão cita atual e padrão", b.lines.some(([lv, m]) => lv === "success" && /3 entrada\(s\) lida\(s\), 1 no menu do Windows\. Atual: Windows 11\. Padrão: Windows 11\./.test(m)));
const c = mk();
await loadBootEntries(async () => ({ status: "ok", report: parseBcdReport(okReport({ currentId: "{99999999-9999-9999-9999-999999999999}", currentFound: false, entries: okReport().entries.map((e: any) => ({ ...e, isCurrent: false })) }))! }), c.log, "[A3]");
check("console: entrada atual não encontrada é avisada", c.lines.some(([lv, m]) => lv === "warning" && /não foi encontrada no BCD/.test(m)));
const d = mk();
const rErr = await loadBootEntries(async () => ({ status: "error", message: "backend caiu" }), d.log, "[A3]");
check("console: falha registrada como erro", rErr.status === "error" && d.lines.some(([lv, m]) => lv === "error" && /backend caiu/.test(m)));
const e = mk();
const rNa = await loadBootEntries(readBootEntries, e.log, "[A3]");
check("fora do desktop: indisponível", rNa.status === "unavailable" && e.lines.some(([lv, , o]) => lv === "warning" && (o as { tag?: string }).tag === "indisponivel"));

console.log("--- Código: somente leitura ---");
const page = read("src/features/formatacao/RemoverBootPage.tsx");
check("'Carregar lista' chama a leitura real no desktop", /onClick=\{\(\) => void load\(\)\}/.test(page) && /loadBootEntries\(readBootEntries, logger, prefix\)/.test(page));
check("remoção continua bloqueada (PendingAction 'Remover entrada')", /<PendingAction label="Remover entrada"/.test(page));
check("nenhuma leitura automática ao abrir (sem useEffect)", !/useEffect/.test(page));
const rust = readdirSync("src-tauri/src/bcd").map((f) => read(`src-tauri/src/bcd/${f}`)).join("\n");
const code = rust.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
for (const f of ["RegSetValue", "RegDeleteKey", "RegDeleteValue", "RegCreateKey", "KEY_WRITE", "KEY_ALL_ACCESS", "KEY_SET_VALUE", "SetFirmwareEnvironmentVariable", "bcdedit", "Command::new", "ShellExecute", "OpenOptions", "WriteFile", "DeleteFile"]) {
  check(`backend da A3 não usa ${f}`, !code.includes(f));
}
check("registro aberto somente com KEY_READ", /RegOpenKeyExW\(parent, p\.as_ptr\(\), 0, KEY_READ, &mut h\)/.test(rust));
check("comando registrado: read_boot_entries", /bcd::read_boot_entries/.test(read("src-tauri/src/lib.rs")));
check("A3 marcada como integrada (leitura)", /code: "A3"[^}]*status: "disponivel"/.test(read("src/data/sections.ts")));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');
check("app não pede elevação (sem requireAdministrator)", !/requireAdministrator|requestedExecutionLevel/i.test(read("src-tauri/tauri.conf.json") + read("src-tauri/build.rs")));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
