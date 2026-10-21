// A4 — Backup de Drivers: validação das respostas, regras de início, operação com DISM simulado,
// tela no navegador e conferências do código (nenhum comando destrutivo).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/components/feature/FeatureContext";
import { SECTIONS } from "../src/data/sections";
import { checkDriverBackup, exportDrivers, openBackupFolder, pickBackupFolder } from "../src/drivers/api";
import { driverBackupOperation, startBlockReason } from "../src/drivers/backup";
import type { BackupCheck, ExportResult } from "../src/drivers/types";
import { parseBackupCheck, parseExportResult } from "../src/drivers/validate";
import { BackupDriversPage } from "../src/features/formatacao/BackupDriversPage";
import { LogProvider } from "../src/logging/LogProvider";
import { toOperationError, type OperationContext, type OperationProgress } from "../src/operations/types";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const dest = (extra: Record<string, unknown> = {}) => ({ status: "ok", detail: null, freeBytes: 50_000_000_000, totalBytes: 64_000_000_000, onSystemDrive: false, ...extra });
const est = (extra: Record<string, unknown> = {}) => ({ packages: 19, bytes: 2_845_649_136, requiredBytes: 3_197_322_913, ...extra });
const raw = (extra: Record<string, unknown> = {}) => ({ elevated: true, destination: dest(), estimate: est(), enoughSpace: true, running: false, ...extra });
const result = (extra: Record<string, unknown> = {}) => ({
  folder: "E:\\Backup\\Drivers_PC_2026-10-16_1030", packages: 19, infFiles: 21, bytes: 2_900_000_000, dismTotal: 19,
  logPath: "E:\\Backup\\Drivers_PC_2026-10-16_1030\\dism-export.log", durationMs: 95_000, ...extra,
});

console.log("--- Validação: verificação prévia ---");
const ok = parseBackupCheck(raw());
check("resposta completa aceita", ok?.estimate?.packages === 19 && ok.destination?.status === "ok");
check("sem destino informado (null) aceita", parseBackupCheck(raw({ destination: null, enoughSpace: null }))?.destination === null);
check("sem estimativa (null) aceita", parseBackupCheck(raw({ estimate: null, enoughSpace: null }))?.estimate === null);
check("privilégios não identificados (null) aceitos", parseBackupCheck(raw({ elevated: null }))?.elevated === null);
check("destino recusado com motivo aceito", parseBackupCheck(raw({ destination: dest({ status: "invalid", detail: "A pasta não existe.", freeBytes: null, totalBytes: null }) }))?.destination?.status === "invalid");
check("campo extra não é repassado", !JSON.stringify(parseBackupCheck(raw({ secret: "XYZ" }))).includes("XYZ"));
for (const [name, v] of [
  ["resposta nula", null],
  ["objeto vazio", {}],
  ["sem 'running'", { ...raw(), running: undefined }],
  ["destino recusado sem motivo", raw({ destination: dest({ status: "invalid", detail: null }) })],
  ["status de destino desconhecido", raw({ destination: dest({ status: "talvez" }) })],
  ["espaço negativo", raw({ destination: dest({ freeBytes: -1 }) })],
  ["estimativa exigindo menos que o tamanho", raw({ estimate: est({ requiredBytes: 1 }) })],
  ["elevated como texto", raw({ elevated: "sim" })],
] as [string, unknown][]) {
  check(`recusada: ${name}`, parseBackupCheck(v) === null);
}

console.log("--- Validação: resultado da exportação ---");
check("resultado coerente aceito", parseExportResult(result())?.packages === 19);
check("zero pacotes (sem drivers de terceiros) aceito", parseExportResult(result({ packages: 0, infFiles: 0, dismTotal: null }))?.packages === 0);
for (const [name, v] of [
  ["resposta nula", null],
  ["sem pasta", result({ folder: "" })],
  ["sem log", result({ logPath: undefined })],
  ["menos .inf que pacotes", result({ infFiles: 3 })],
  ["menos pacotes do que o DISM informou", result({ packages: 10, infFiles: 10 })],
  ["duração inválida", result({ durationMs: -5 })],
] as [string, unknown][]) {
  check(`recusado: ${name}`, parseExportResult(v) === null);
}

console.log("--- Regras para iniciar ---");
const c = (extra: Record<string, unknown> = {}) => parseBackupCheck(raw(extra)) as BackupCheck;
check("tudo certo: pode iniciar", startBlockReason(c(), "E:\\Backup", true) === null);
check("sem destino: bloqueado", startBlockReason(c(), "  ", true) === "Escolha a pasta de destino.");
check("texto inválido: bloqueado", startBlockReason(c(), "Backup", false) === "Corrija a pasta de destino.");
check("sem verificação: bloqueado", startBlockReason(null, "E:\\Backup", true) !== null);
check("sem administrador: bloqueado", startBlockReason(c({ elevated: false }), "E:\\Backup", true)?.includes("administrador") === true);
check("privilégios desconhecidos: não bloqueia (o backend confere de novo)", startBlockReason(c({ elevated: null }), "E:\\Backup", true) === null);
check("em andamento: bloqueado", startBlockReason(c({ running: true }), "E:\\Backup", true)?.includes("andamento") === true);
check("destino recusado: mostra o motivo do backend", startBlockReason(c({ destination: dest({ status: "invalid", detail: "A pasta não existe." }) }), "E:\\X", true) === "A pasta não existe.");
check("espaço insuficiente: bloqueado com valores", /Espaço insuficiente: .* livres, cerca de .* necessários/.test(startBlockReason(c({ enoughSpace: false, destination: dest({ freeBytes: 1_000_000 }) }), "E:\\Backup", true) ?? ""));
check("espaço não comparável: não bloqueia", startBlockReason(c({ enoughSpace: null, estimate: null }), "E:\\Backup", true) === null);

console.log("--- Operação (DISM simulado) ---");
const ctx = () => {
  const progress: Partial<OperationProgress>[] = [];
  const ctx: OperationContext = { signal: new AbortController().signal, progress: (p) => progress.push(p), log: () => {} };
  return { ctx, progress };
};
{
  const saved: ExportResult[] = [];
  const op = driverBackupOperation("  E:\\Backup  ", async (d, onProgress) => {
    check("destino enviado sem espaços nas pontas", d === "E:\\Backup");
    onProgress({ percent: 50, stage: "Exportando 10 de 19: oem9.inf" });
    return parseExportResult(result())!;
  }, (r) => saved.push(r));
  check("definição: A4, exige administrador, sem cancelamento", op.code === "A4" && op.requiresAdmin === "sim" && op.cancelPolicy === "unsafe" && typeof op.run === "function");
  const { ctx: cx, progress } = ctx();
  const r = await op.run!(cx);
  check("sucesso: resultado devolvido e guardado", r.packages === 19 && saved.length === 1 && saved[0].folder === r.folder);
  check("progresso repassado", progress.length === 1 && progress[0].percent === 50);
}
{
  const saved: ExportResult[] = [];
  const op = driverBackupOperation("E:\\Backup", async () => {
    throw { code: "DISM_FAILED", message: "O DISM terminou com erro (código 87).", recoverable: true };
  }, (r) => saved.push(r));
  let err: unknown = null;
  try {
    await op.run!(ctx().ctx);
  } catch (e) {
    err = e;
  }
  const oe = toOperationError(err);
  check("erro do DISM: operação falha (não conta como concluída)", oe.code === "DISM_FAILED" && oe.message.includes("87"));
  check("erro do DISM: nada é guardado como último backup", saved.length === 0);
}

console.log("--- Navegador: nada é executado ---");
check("verificação indisponível", (await checkDriverBackup("E:\\Backup")).status === "unavailable");
check("seletor indisponível", (await pickBackupFolder()).status === "unavailable");
check("abrir pasta indisponível", (await openBackupFolder()).ok === false);
let browserErr: unknown = null;
try {
  await exportDrivers("E:\\Backup", () => {});
} catch (e) {
  browserErr = e;
}
check("exportação recusada com código UNAVAILABLE", toOperationError(browserErr).code === "UNAVAILABLE");

console.log("--- Tela ---");
const feature = SECTIONS.find((s) => s.id === "formatacao")!.features.find((f) => f.id === "backup-drivers")!;
check("cartão: 'Backup de Drivers', disponível", feature.title === "Backup de Drivers" && feature.status === "disponivel");
const html = renderToStaticMarkup(
  createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature, runtime: "browser" } }, createElement(BackupDriversPage))),
);
const plain = html.replace(/<[^>]+>/g, " ");
check("aviso de somente cópia", plain.includes("nenhum driver é removido, alterado ou desinstalado"));
check("botão 'Exportar drivers' desabilitado no navegador", /<button[^>]*disabled=""[^>]*title="disponível apenas no aplicativo desktop."[^>]*>.*?Exportar drivers/.test(html));
check("seletor de pasta indisponível no navegador (botão pendente)", html.includes("seletor de pastas do Windows ainda não integrado"));
check("sem backup anterior: painel de resultado oculto", !plain.includes("Último backup concluído"));

console.log("--- Código: segurança ---");
const rustFiles = ["mod", "parse", "win"].map((f) => read(`src-tauri/src/drivers/${f}.rs`).replace(/\r\n/g, "\n"));
const rust = rustFiles.join("\n");
// Código de produção de cada arquivo (sem os módulos de teste, que criam e apagam pastas temporárias).
const rustCode = rustFiles.map((s) => s.split("#[cfg(test)]\nmod tests")[0]).join("\n");
check("conferência cobre os três arquivos", rustFiles.every((s) => s.length > 500) && rustCode.includes("SHBrowseForFolderW") && rustCode.includes("fn parse_progress"));
check("só /Export-Driver é executado", /\/Online \/Export-Driver \/Destination:/.test(rust));
for (const bad of ["/Remove-Driver", "/Delete-Driver", "/Add-Driver", "pnputil", "remove_dir", "remove_file", "runas", "ShellExecute"]) {
  check(`não usa ${bad}`, !rustCode.toLowerCase().includes(bad.toLowerCase()));
}
check("DISM pelo caminho completo (System32), sem depender do PATH", /join\("System32"\)\.join\("Dism\.exe"\)/.test(rust));
check("código de saída verificado antes de concluir", /if code != 0 \{/.test(rust));
check("arquivos exportados conferidos (NOTHING_EXPORTED / INCOMPLETE)", rust.includes("NOTHING_EXPORTED") && rust.includes("INCOMPLETE"));
check("sem administrador: DISM não é iniciado", /elevated\(\) == Some\(false\)[\s\S]{0,80}ELEVATION_REQUIRED/.test(rust));
check("execução em thread de bloqueio (interface não trava)", /export_drivers[\s\S]{0,200}spawn_blocking/.test(rust));
check("uma exportação por vez (BUSY)", rust.includes('"BUSY"'));
check("'Abrir pasta' só abre o último backup (sem caminho vindo da interface)", /fn open_driver_backup_folder\(app: AppHandle, state: [^)]*\)/.test(rust));
const lib = read("src-tauri/src/lib.rs");
check("comandos da A4 registrados", ["check_driver_backup", "pick_backup_folder", "export_drivers", "open_driver_backup_folder"].every((n) => lib.includes(`drivers::${n}`)));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');
const field = read("src/components/feature/DestinationField.tsx");
check("DestinationField: seletor opcional, padrão continua pendente", /onPick \?/.test(field) && field.includes("<PendingAction"));

process.exit(fail ? 1 : 0);
