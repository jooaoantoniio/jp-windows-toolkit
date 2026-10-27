// A3 — Remover Boot: leitura do BCD (validação, exibição, fluxo de "Carregar lista") com dados sintéticos.
import { readFileSync, readdirSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { readBootEntries, type BcdResult } from "../src/boot/api";
import { loadBootEntries, type BootLogger } from "../src/boot/reader";
import { canRemove, parseBcdReport } from "../src/boot/validate";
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
  inToolsMenu: false, isCurrent: false, removable: false, protections: ["Teste: protegida."], role: null, ...o,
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
const text = (r: unknown) =>
  renderToStaticMarkup(createElement(BootEntriesTable, { report: r as never })).replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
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

console.log("--- Proteções (dados sintéticos) ---");
const WINRE = "{20000000-0000-4000-8000-000000000001}";
const RESUME = "{30000000-0000-4000-8000-000000000001}";
const OLDOS = "{10000000-0000-4000-8000-000000000002}";
const protReport = (extra: Record<string, unknown>[] = [], o: Record<string, unknown> = {}) =>
  okReport({
    entries: [
      ...(okReport().entries as Record<string, unknown>[]).slice(0, 2).map((e) => ({ ...e, protections: ["Essencial."] })),
      entry({ id: WINRE, description: "Windows Recovery Environment", role: "recovery", protections: ['Ambiente de Recuperação (WinRE) usado por "Windows 11".', "Inicia um ambiente WinPE/WinRE (recuperação do Windows)."] }),
      entry({ id: RESUME, description: "Windows Resume Application", kind: "resume", kindLabel: "Retomada da hibernação", role: "resume", protections: ["Retomada da hibernação do Windows.", 'Retomada da hibernação usada por "Windows 11".'] }),
      entry({ id: OLDOS, description: "Windows 10 (instalação antiga)", menuPosition: 2, removable: true, protections: [] }),
      ...extra,
    ],
    ...o,
  });
const pr = parseBcdReport(protReport());
check("leitura com proteções aceita", pr?.entries.length === 5);
const winre = pr?.entries.find((e) => e.id === WINRE);
check("WinRE: protegido, papel 'recovery', motivos preservados", winre?.removable === false && winre.role === "recovery" && winre.protections.length === 2);
check("hibernação: protegida, papel 'resume'", pr?.entries.find((e) => e.id === RESUME)?.removable === false && pr?.entries.find((e) => e.id === RESUME)?.role === "resume");
const old = pr!.entries.find((e) => e.id === OLDOS)!;
check("Windows antigo sem vínculos: removível (só elegível)", old.removable && old.protections.length === 0 && canRemove(old, pr!));
check("canRemove é falso para entrada protegida", !canRemove(winre!, pr!) && !canRemove(pr!.entries.find((e) => e.isCurrent)!, pr!));
// 2ª camada: o frontend recusa a resposta inteira se o backend marcar algo essencial como removível.
const tamper: [string, Record<string, unknown>][] = [
  ["removível COM motivos", entry({ id: "{70000000-0000-4000-8000-000000000001}", removable: true, protections: ["x"] })],
  ["protegida SEM motivos", entry({ id: "{70000000-0000-4000-8000-000000000002}", removable: false, protections: [] })],
  ["WinRE marcado removível", entry({ id: "{70000000-0000-4000-8000-000000000003}", role: "recovery", removable: true, protections: [] })],
  ["hibernação marcada removível", entry({ id: "{70000000-0000-4000-8000-000000000004}", kind: "resume", kindLabel: "Retomada", removable: true, protections: [] })],
  ["firmware (UEFI) marcado removível", entry({ id: "{70000000-0000-4000-8000-000000000005}", kind: "firmware", kindLabel: "UEFI", removable: true, protections: [] })],
  ["{bootmgr} marcado removível", entry({ id: "{70000000-0000-4000-8000-000000000006}", alias: "{bootmgr}", kind: "bootmgr", kindLabel: "Gerenciador", removable: true, protections: [] })],
  ["tipo desconhecido marcado removível", entry({ id: "{70000000-0000-4000-8000-000000000007}", kind: "unknown", kindLabel: "?", removable: true, protections: [] })],
  ["legado marcado removível", entry({ id: "{70000000-0000-4000-8000-000000000008}", kind: "legacy", kindLabel: "NTLDR", removable: true, protections: [] })],
  ["sem descrição marcado removível", entry({ id: "{70000000-0000-4000-8000-000000000009}", description: null, removable: true, protections: [] })],
  ["ferramenta marcada removível", entry({ id: "{70000000-0000-4000-8000-00000000000a}", inToolsMenu: true, removable: true, protections: [] })],
  ["motivo vazio", entry({ id: "{70000000-0000-4000-8000-00000000000b}", protections: ["  "] })],
  ["papel desconhecido", entry({ id: "{70000000-0000-4000-8000-00000000000c}", role: "boot" })],
];
for (const [n, e] of tamper) check(`recusado: ${n}`, parseBcdReport(protReport([e])) === null);
check("recusado: entrada atual/padrão marcada removível", parseBcdReport(okReport({ entries: [entry({ isCurrent: true, isDefault: true, menuPosition: 1, removable: true, protections: [] })] })) === null);
check("recusado: removível sem a entrada atual confirmada", parseBcdReport(okReport({ currentFound: false, defaultId: null, entries: [entry({ id: OLDOS, removable: true, protections: [] })] })) === null);
const tp = text(pr);
check("tabela: WinRE com selo 'Recuperação (WinRE)', 'Protegida' e motivo", /Windows Recovery Environment .*Recuperação \(WinRE\).*Protegida .*usado por "Windows 11"/.test(tp));
check("tabela: hibernação com selo 'Hibernação' e 'Protegida'", /Windows Resume Application .*Hibernação .*Protegida/.test(tp));
check("tabela: elegível aparece como 'Removível' (sem seleção, sem botão nem opção)", tp.includes("Removível") && !tp.includes("desabilitado") && !/<button|type="radio"/.test(renderToStaticMarkup(createElement(BootEntriesTable, { report: pr }))));
const withSel = renderToStaticMarkup(createElement(BootEntriesTable, { report: pr, selection: { selectedId: null, onSelect: () => {}, disabled: false } }));
check("tabela: com seleção, só a entrada elegível ganha a opção 'Selecionar para remover'", (withSel.match(/type="radio"/g) ?? []).length === 1 && withSel.includes("Selecionar para remover"));
const lp = mk();
await loadBootEntries(async () => ({ status: "ok", report: pr! }), lp.log, "[A3]");
check("console: resumo das proteções", lp.lines.some(([lv, m]) => lv === "success" && /Proteções: 4 protegida\(s\), 1 elegível\(is\) para remoção \(exige cópia de segurança e confirmação\)/.test(m)));

console.log("--- Código: leitura sem efeitos colaterais; remoção só pelo módulo próprio ---");
const page = read("src/features/formatacao/RemoverBootPage.tsx");
check("'Carregar lista' chama a leitura real no desktop", /onClick=\{\(\) => void load\(\)\}/.test(page) && /loadBootEntries\(readBootEntries, logger, prefix\)/.test(page));
check("no navegador a remoção continua indisponível (PendingAction 'Remover entrada')", /<PendingAction label="Remover entrada"/.test(page));
check("nenhuma leitura automática ao abrir (sem useEffect)", !/useEffect/.test(page));
const bcdFiles = readdirSync("src-tauri/src/bcd");
const noComments = (src: string) => src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
// A leitura (mod.rs, parse.rs, protect.rs) nunca grava nem executa nada; só remove.rs executa o bcdedit.
const rust = bcdFiles.filter((f) => f !== "remove.rs").map((f) => read(`src-tauri/src/bcd/${f}`)).join("\n");
const code = noComments(rust);
for (const f of ["RegSetValue", "RegDeleteKey", "RegDeleteValue", "RegCreateKey", "KEY_WRITE", "KEY_ALL_ACCESS", "KEY_SET_VALUE", "SetFirmwareEnvironmentVariable", "bcdedit", "Command::new", "ShellExecute", "OpenOptions", "WriteFile", "DeleteFile"]) {
  check(`backend da A3 não usa ${f}`, !code.includes(f));
}
check("registro aberto somente com KEY_READ", /RegOpenKeyExW\(parent, p\.as_ptr\(\), 0, KEY_READ, &mut h\)/.test(rust));
check("comando registrado: read_boot_entries", /bcd::read_boot_entries/.test(read("src-tauri/src/lib.rs")));

console.log("--- Remoção de uma entrada ---");
const rm = noComments(read("src-tauri/src/bcd/remove.rs").split("#[cfg(test)]")[0]);
const lib = read("src-tauri/src/lib.rs");
check("comando registrado: remove_boot_entry", /bcd::remove::remove_boot_entry/.test(lib) && /bcd::remove::BcdState/.test(lib));
check("só o bcdedit do Windows (uma única chamada de processo)", (rm.match(/Command::new/g) ?? []).length === 1 && rm.includes('"bcdedit.exe"'));
check("remove só uma entrada: /delete {id} sem /f nem /cleanup", rm.includes('"/delete".into()') && !/"\/f"|\/cleanup|\/deletevalue|\/set|\/default|\/displayorder|\/import/.test(rm));
check("o backend refaz as proteções (releitura + approve) e exige administrador", rm.includes("approve(&before") && rm.includes("read_all()") && rm.includes("ELEVATION_REQUIRED"));
check("a cópia de segurança é obrigatória e vem antes de apagar", rm.indexOf("export_args(&backup)") > 0 && rm.indexOf("export_args(&backup)") < rm.indexOf("delete_args(&approved.id)") && rm.includes("BACKUP_FAILED"));
check("conferência final depois de apagar", rm.indexOf("delete_args(&approved.id)") < rm.indexOf("verify_after(&before"));
check("a interface envia só o identificador", /invoke<unknown>\("remove_boot_entry", \{ id \}\)/.test(read("src/boot/api.ts")));
check("remover pede revisão marcada e confirmação em diálogo de perigo", /reviewed/.test(page) && page.includes("<ConfirmDialog") && /danger/.test(page) && /setConfirm\(true\)/.test(page));
check("o botão só habilita com entrada elegível, revisada, administrador e sem operação em andamento", /const canRemoveSelected = desktop && selected !== null && reviewed && report\?\.elevated !== false && !removing && !loading/.test(page));
check("a seleção só vale para entrada ainda removível", /e\.id === selectedId && e\.removable/.test(page));
check("a tela mostra a cópia de segurança e como restaurar (bcdedit /import)", page.includes("bcdedit /import") && page.includes("backupPath"));
check("a lista é recarregada depois da remoção", /setRead\(await loadBootEntries\(readBootEntries, logger, prefix\)\)/.test(page) && page.indexOf("removeBootEntry(selectedId)") < page.lastIndexOf("loadBootEntries(readBootEntries"));
check("A3 marcada como integrada (leitura)", /code: "A3"[^}]*status: "disponivel"/.test(read("src/data/sections.ts")));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');
// Política atual (decisão do dono do projeto): a VERSÃO FINAL abre sempre como administrador (manifesto do Windows).
// O modo de desenvolvimento não pede elevação (o Windows não a faz via cargo run) e o código do app nunca se eleva sozinho.
const buildRs = read("src-tauri/build.rs");
check(
  "administrador só no manifesto da versão final (build.rs, apenas em release)",
  /requireAdministrator/.test(buildRs) && /"release"/.test(buildRs) && !/requireAdministrator|requestedExecutionLevel/i.test(read("src-tauri/tauri.conf.json")),
);
check("o código do A3 não se eleva sozinho (sem runas/ShellExecute)", !/runas|ShellExecute/i.test(rust));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
