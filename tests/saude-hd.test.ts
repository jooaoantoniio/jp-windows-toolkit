// A6 — Saúde do HD: validação, avaliação, exibição e fluxo de "Ler discos" (dados sintéticos).
import { readFileSync, readdirSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { DiskCard } from "../src/modules/sistema/pages/DiskCard";
import { readDiskHealth, type HealthResult } from "../src/core/services/health/api";
import { assessDisk, HEALTH_STATUS } from "../src/core/services/health/assess";
import { readDisks, type ReadLogger } from "../src/core/services/health/reader";
import type { DiskHealth } from "../src/core/services/health/types";
import { parseDiskHealthReport } from "../src/core/services/health/validate";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const NULL_METRICS = {
  temperatureC: null, powerOnHours: null, powerCycles: null, reallocatedSectors: null, pendingSectors: null,
  uncorrectableSectors: null, reportedUncorrectable: null, crcErrors: null, mediaErrors: null, unsafeShutdowns: null,
  percentageUsed: null, availableSpare: null, criticalWarning: null,
};
/** SSD SATA com S.M.A.R.T. (mesmo formato da leitura real; valores sintéticos). */
const sata = (): Record<string, any> => ({
  number: 0, model: "SSD Exemplo SATA", vendor: null, sizeBytes: 480_103_981_056, bus: "SATA", mediaType: "SSD", removable: false,
  smart: {
    status: "available", source: "ata-smart", predictFailure: false,
    metrics: { ...NULL_METRICS, temperatureC: 34, powerOnHours: 945, powerCycles: 20, reportedUncorrectable: 0, crcErrors: 0 },
    attributes: [{ id: 9, name: "Horas ligado", current: 100, worst: 100, raw: 945 }, { id: 168, name: null, current: 100, worst: 100, raw: 0 }],
    detail: null, errorCode: null,
  },
});
const usb = (): Record<string, any> => ({
  number: 1, model: "Pendrive Exemplo", vendor: "Fabricante X", sizeBytes: 8_004_304_896, bus: "USB", mediaType: "Desconhecido", removable: true,
  smart: { status: "unsupported", source: null, predictFailure: null, metrics: { ...NULL_METRICS }, attributes: [], detail: "Consulta não suportada: a ponte USB deste dispositivo não repassa os dados S.M.A.R.T.", errorCode: 1 },
});
const report = (disks: unknown[], extra: Record<string, unknown> = {}) => ({ readAtMs: 1, elevated: false, disks, ...extra });
const withSmart = (d: Record<string, any>, smart: Record<string, unknown>) => ({ ...d, smart: { ...d.smart, ...smart } });
const withMetrics = (d: Record<string, any>, m: Record<string, unknown>) => withSmart(d, { metrics: { ...d.smart.metrics, ...m } });

console.log("--- Validação: respostas válidas ---");
const ok = parseDiskHealthReport(report([sata(), usb()]));
check("resposta válida (SATA com dados + USB não suportado) aceita", ok?.disks.length === 2);
check("dado ausente continua null (não vira 0)", ok?.disks[0].smart.metrics.reallocatedSectors === null && ok?.disks[0].smart.metrics.temperatureC === 34);
check("zero real continua 0", ok?.disks[0].smart.metrics.crcErrors === 0);
check("lista vazia de discos é uma resposta válida", parseDiskHealthReport(report([]))?.disks.length === 0);
check("campo extra não é repassado", !JSON.stringify(parseDiskHealthReport(report([{ ...sata(), serialNumber: "XYZ" }]))).includes("XYZ"));
check("estado 'requer administrador' aceito", parseDiskHealthReport(report([withSmart(usb(), { status: "needsAdmin", errorCode: 5, detail: "negado" })]))?.disks[0].smart.status === "needsAdmin");
check("estado 'erro' aceito", parseDiskHealthReport(report([withSmart(usb(), { status: "error", errorCode: 21, detail: "falha" })]))?.disks[0].smart.status === "error");

console.log("--- Validação: respostas vazias, incompletas ou incoerentes ---");
const bad: [string, unknown][] = [
  ["resposta nula", null],
  ["objeto vazio", {}],
  ["sem lista de discos", { readAtMs: 1, elevated: false }],
  ["disco sem 'smart'", report([{ ...sata(), smart: undefined }])],
  ["métrica ausente (undefined)", report([withSmart(sata(), { metrics: { ...sata().smart.metrics, crcErrors: undefined } })])],
  ["atributo sem valor bruto", report([withSmart(sata(), { attributes: [{ id: 9, name: null, current: 1, worst: 1 }] })])],
  ["atributo com id 0", report([withSmart(sata(), { attributes: [{ id: 0, name: null, current: 1, worst: 1, raw: 1 }] })])],
  ["estado desconhecido", report([withSmart(sata(), { status: "ok" })])],
  ["disponível sem origem", report([withSmart(sata(), { source: null })])],
  ["não suportado COM valores", report([withMetrics(usb(), { temperatureC: 30 })])],
  ["não suportado COM atributos", report([withSmart(usb(), { attributes: [{ id: 9, name: null, current: 1, worst: 1, raw: 1 }] })])],
  ["erro sem explicação", report([withSmart(usb(), { status: "error", detail: null })])],
  ["erro com indicador de falha", report([withSmart(usb(), { status: "error", predictFailure: false })])],
  ["valor negativo", report([withMetrics(sata(), { powerOnHours: -1 })])],
  ["valor fracionário", report([withMetrics(sata(), { powerCycles: 1.5 })])],
  ["valor acima de 2^53", report([withMetrics(sata(), { powerOnHours: 2 ** 53 })])],
  ["temperatura implausível", report([withMetrics(sata(), { temperatureC: 400 })])],
  ["valor como texto", report([withMetrics(sata(), { temperatureC: "34" })])],
  ["números de disco repetidos", report([sata(), sata()])],
  ["tipo de mídia desconhecido", report([{ ...sata(), mediaType: "Fita" }])],
  ["'elevated' inválido", report([sata()], { elevated: "não" })],
];
for (const [name, v] of bad) check(`recusado: ${name}`, parseDiskHealthReport(v) === null);

console.log("--- Avaliação (nunca 'saudável' sem dados) ---");
const A = (d: Record<string, unknown>) => assessDisk(parseDiskHealthReport(report([d]))!.disks[0]);
check("SATA sem falha prevista e contadores zerados: 'Sem alertas'", A(sata()).status === "sem-alerta");
check("contadores não informados são listados", A(sata()).missing.join(",") === "setores realocados,setores pendentes,setores incorrigíveis");
check("falha prevista pelo disco: 'Crítico'", A(withSmart(sata(), { predictFailure: true })).status === "critico");
check("setores realocados > 0: 'Atenção' com motivo", (() => { const a = A(withMetrics(sata(), { reallocatedSectors: 8 })); return a.status === "atencao" && a.reasons.some((r) => r.includes("8 setor(es) realocado(s)")); })());
check("erros de CRC > 0: 'Atenção' citando cabo/porta", A(withMetrics(sata(), { crcErrors: 3 })).reasons.some((r) => /cabo e porta/.test(r)));
check("disponível sem indicador do disco: 'Não verificado'", A(withSmart(sata(), { predictFailure: null })).status === "nao-verificado");
const nvme = withSmart(sata(), { source: "nvme-log", predictFailure: null, attributes: [], metrics: { ...NULL_METRICS, criticalWarning: 0, temperatureC: 41, percentageUsed: 3, mediaErrors: 0 } });
check("NVMe sem aviso crítico: 'Sem alertas'", A(nvme).status === "sem-alerta");
check("NVMe com aviso crítico: 'Crítico'", A(withMetrics(nvme, { criticalWarning: 4 })).status === "critico");
check("NVMe com 95% de vida consumida: 'Atenção'", A(withMetrics(nvme, { percentageUsed: 95 })).status === "atencao");
check("USB não suportado: 'Não suportado'", A(usb()).status === "nao-suportado");
check("acesso negado: 'Requer administrador'", A(withSmart(usb(), { status: "needsAdmin", detail: "negado" })).status === "sem-permissao");
check("falha: 'Erro na leitura'", A(withSmart(usb(), { status: "error", detail: "x" })).status === "erro");
check("nenhum estado se chama 'saudável'", Object.values(HEALTH_STATUS).every((s) => !/^saud/i.test(s.label)));
check("'Sem alertas' avisa que não garante a saúde", /não garante/.test(HEALTH_STATUS["sem-alerta"].detail));

console.log("--- Exibição (componente renderizado) ---");
const html = (d: DiskHealth, example = false) => renderToStaticMarkup(createElement(DiskCard, { disk: d, example }));
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const sataDisk = ok!.disks[0];
const sataHtml = text(html(sataDisk));
check("indicadores reais exibidos (34 °C, 945 h, 20 ciclos)", sataHtml.includes("34 °C") && sataHtml.includes("945 h") && /Ciclos de liga\/desliga 20/.test(sataHtml));
check("ausente aparece como 'Não informado' (3 contadores)", (sataHtml.match(/Não informado(?!s)/g) ?? []).length === 3);
check("ausente NÃO aparece como 0", !/Setores realocados 0/.test(sataHtml) && /Setores realocados Não informado/.test(sataHtml));
check("zero real aparece como 0", /Erros de CRC \(cabo\/porta\) 0/.test(sataHtml));
check("selo 'Dado real' e estado 'Sem alertas'", sataHtml.includes("Dado real") && sataHtml.includes("Sem alertas"));
check("fabricante ausente: 'não informado'", /Fabricante: não informado/.test(sataHtml));
check("tabela de atributos brutos (fabricante)", sataHtml.includes("Atributos S.M.A.R.T. brutos (2)") && sataHtml.includes("Específico do fabricante"));
const usbHtml = text(html(ok!.disks[1]));
check("não suportado: explicação + código, sem indicadores", usbHtml.includes("ponte USB") && usbHtml.includes("(código 1)") && !usbHtml.includes("Temperatura") && usbHtml.includes("Não suportado"));
check("não suportado: 'Nenhum valor S.M.A.R.T. é exibido'", usbHtml.includes("Nenhum valor S.M.A.R.T. é exibido"));
const exHtml = text(html(sataDisk, true));
check("exemplo: selo de dados fictícios e SEM avaliação", exHtml.includes("Exemplo · dados fictícios") && exHtml.includes("Sem avaliação") && !exHtml.includes("Sem alertas") && !exHtml.includes("Dado real"));

console.log("--- Fluxo de 'Ler discos' e console ---");
type Line = [string, string, unknown];
const mkLog = () => {
  const lines: Line[] = [];
  const logger: ReadLogger = {
    info: (m, o) => lines.push(["info", m, o]),
    success: (m, o) => lines.push(["success", m, o]),
    warning: (m, o) => lines.push(["warning", m, o]),
    error: (m, o) => lines.push(["error", m, o]),
  };
  return { lines, logger };
};
let calls = 0;
const responses: HealthResult[] = [
  { status: "ok", report: parseDiskHealthReport(report([sata()]))! },
  { status: "ok", report: parseDiskHealthReport(report([withMetrics(sata(), { temperatureC: 40 }), usb()]))! },
];
const query = async () => responses[calls++];
const l1 = mkLog();
const r1 = await readDisks(query, l1.logger, "[A6]");
const l2 = mkLog();
const r2 = await readDisks(query, l2.logger, "[A6]");
check("cada clique faz uma nova consulta", calls === 2);
check("a segunda leitura substitui a primeira (40 °C, 2 discos)", r1.status === "ok" && r2.status === "ok" && r2.report.disks.length === 2 && r2.report.disks[0].smart.metrics.temperatureC === 40 && r1.report.disks.length === 1);
check("console: início registrado", l1.lines[0][0] === "info" && /Leitura de discos iniciada/.test(l1.lines[0][1]));
check("console: conclusão com resumo", l2.lines.some(([lv, m]) => lv === "success" && /2 discos; S\.M\.A\.R\.T\. lido em 1, não suportado em 1/.test(m)));
const lErr = mkLog();
const rErr = await readDisks(async () => ({ status: "error", message: "backend caiu" }), lErr.logger, "[A6]");
check("console: erro registrado", rErr.status === "error" && lErr.lines.some(([lv, m]) => lv === "error" && /backend caiu/.test(m)));
const lAdm = mkLog();
await readDisks(async () => ({ status: "ok", report: parseDiskHealthReport(report([withSmart(usb(), { status: "needsAdmin", detail: "negado", errorCode: 5 })]))! }), lAdm.logger, "[A6]");
check("console: disco que exige administrador é sinalizado", lAdm.lines.some(([lv, m, o]) => lv === "warning" && /exige administrador/.test(m) && (o as { tag?: string })?.tag === "indisponivel"));
const lWarn = mkLog();
await readDisks(async () => ({ status: "ok", report: parseDiskHealthReport(report([withSmart(sata(), { predictFailure: true })]))! }), lWarn.logger, "[A6]");
check("console: disco crítico gera aviso", lWarn.lines.some(([lv, m]) => lv === "warning" && /Crítico/.test(m)));
const lNa = mkLog();
const rNa = await readDisks(readDiskHealth, lNa.logger, "[A6]");
check("fora do desktop: indisponível, registrado como INDISPONÍVEL", rNa.status === "unavailable" && lNa.lines.some(([lv, , o]) => lv === "warning" && (o as { tag?: string })?.tag === "indisponivel"));

console.log("--- Código: somente leitura e escopo ---");
const page = read("src/modules/sistema/pages/SaudeHdPage.tsx");
check("botão 'Ler discos' chama a leitura real no desktop", /onClick=\{\(\) => void readNow\(\)\}/.test(page) && /readDisks\(readDiskHealth, logger, prefix\)/.test(page));
check("no navegador o botão continua bloqueado (PendingAction)", /<PendingAction[^>]*label="Ler discos"[^>]*reason="disponível apenas no aplicativo desktop\."/.test(page));
check("nenhuma leitura automática ao abrir a tela (sem useEffect)", !/useEffect/.test(page));
const rust = readdirSync("src-tauri/src/modules/sistema/health").map((f) => read(`src-tauri/src/modules/sistema/health/${f}`)).join("\n");
for (const f of ["GENERIC_WRITE", "GENERIC_READ", "WriteFile", "DeleteFile", "SMART_SEND_DRIVE_COMMAND", "SMART_RCV_DRIVE_DATA", "IOCTL_ATA_PASS_THROUGH", "IOCTL_SCSI_PASS_THROUGH", "IOCTL_DISK_SET", "FSCTL_", "chkdsk", "Command::new", "OpenOptions"]) {
  check(`backend da A6 não usa ${f}`, !rust.includes(f));
}
const sections = read("src/modules/sistema/module.ts") + read("src/modules/formatacao/module.ts");
check("A6 marcada como integrada (A5 também, ver backup-usuario.test.ts)", /code: "B7"[^}]*status: "disponivel"/.test(sections) && /code: "A5"[^}]*status: "disponivel"/.test(sections));
check("comando registrado: só read_disk_health", /health::read_disk_health/.test(read("src-tauri/src/lib.rs")));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');
check("nenhuma dependência npm nova", JSON.stringify(Object.keys(JSON.parse(read("package.json")).dependencies).sort()) === JSON.stringify(["@tauri-apps/api", "react", "react-dom"]));

const hdPage = read("src/modules/sistema/pages/SaudeHdPage.tsx");
check("sem o exemplo de interface fictício", !/Exemplo de interface|EXAMPLE_DISK|showExample/.test(hdPage));
check("legenda de estados recolhível (começa recolhida)", /<Panel title="Legenda de estados" icon="list" collapsible>/.test(hdPage));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
