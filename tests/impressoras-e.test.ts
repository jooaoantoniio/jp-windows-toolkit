// E — Impressoras: classificação (verde/amarelo/vermelho), validação das respostas, telas e garantias do código.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/core/components/feature/FeatureContext";
import { SECTIONS } from "../src/core/registry";
import { FEATURE_PAGES } from "../src/core/registry";
import { validIp } from "../src/modules/impressoras/pages/CorrecoesAvancadasPage";
import { blockReason } from "../src/modules/impressoras/pages/shared";
import { writeSessionState } from "../src/core/lib/sessionState";
import { LogProvider } from "../src/core/logging/LogProvider";
import { parseOutcome, parseScan, scanPrinters, type PrinterInfo, type ScanReport } from "../src/modules/impressoras/printers/api";
import { assessPrinter, assessService, detectProblems, networkAdvice, overallTone, printerIps, registryAdvice } from "../src/modules/impressoras/printers/view";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const printer = (over: Partial<PrinterInfo> = {}): PrinterInfo => ({
  name: "HP Recepção",
  driver: "HP Universal",
  port: "IP_192.168.0.50",
  ip: "192.168.0.50",
  host: null,
  shared: false,
  network: false,
  isDefault: false,
  workOffline: false,
  status: "Normal",
  printerStatus: 3,
  errorState: 2,
  jobs: { total: 0, problem: 0 },
  snmp: true,
  ...over,
});
const svc = (name: string, status = "Running") => ({ name, displayName: name, status, startType: "Automatic" });
const scan = (printers: PrinterInfo[], over: Partial<ScanReport> = {}): ScanReport => ({
  elevated: true,
  printers,
  services: [svc("Spooler"), svc("PrintNotify", "Stopped"), svc("SSDPSRV", "Stopped")],
  spoolFiles: 0,
  readAtMs: 1,
  ...over,
});
const net = (ip: string, ping: boolean, open: number[] = []) => ({ ip, ping, latencyMs: ping ? 3 : null, ports: [9100, 515, 631].map((port) => ({ port, open: open.includes(port) })) });

console.log("--- Aba e telas ---");
const e = SECTIONS.find((s) => s.id === "impressoras");
check("aba Impressoras existe, com a tecla E, depois de Úteis", !!e && e.key === "E" && SECTIONS.map((s) => s.id).join() === "formatacao,sistema,manutencao,uteis,impressoras,desempenho");
check("3 telas: Diagnóstico e Ações, Correção Automática, Correções Avançadas", e?.features.map((f) => f.title).join("|") === "Diagnóstico e Ações|Correção Automática|Correções Avançadas");
check("todas as telas registradas", !!e && e.features.every((f) => FEATURE_PAGES[f.id] !== undefined));
check("todas exigem admin (etiqueta)", !!e && e.features.every((f) => f.tags.includes("admin")));
check("as outras abas não mudaram de tecla", SECTIONS.slice(0, 4).map((s) => s.key).join("") === "ABCD");

console.log("--- Classificação ---");
check("impressora normal = verde", assessPrinter(printer()).tone === "ok");
check("modo offline = vermelho", assessPrinter(printer({ workOffline: true })).tone === "error");
check("papel atolado = vermelho; pouco toner = amarelo", assessPrinter(printer({ errorState: 8 })).tone === "error" && assessPrinter(printer({ errorState: 5 })).tone === "warn");
check("fila com trabalho = amarelo; trabalho travado = vermelho", assessPrinter(printer({ jobs: { total: 2, problem: 0 } })).tone === "warn" && assessPrinter(printer({ jobs: { total: 2, problem: 1 } })).tone === "error");
check("sem ping e sem portas = vermelho (não responde)", assessPrinter(printer(), net("192.168.0.50", false)).issues.some((i) => /Não responde/.test(i)));
check("ping ok mas nenhuma porta aberta = amarelo", assessPrinter(printer(), net("192.168.0.50", true)).tone === "warn");
check("ping e porta 9100 abertos = verde", assessPrinter(printer(), net("192.168.0.50", true, [9100])).tone === "ok");
check("Spooler parado = vermelho; descoberta parada = amarelo; PrintNotify parado = neutro", assessService(svc("Spooler", "Stopped")) === "error" && assessService(svc("SSDPSRV", "Stopped")) === "warn" && assessService(svc("PrintNotify", "Stopped")) === "neutral");
check("situação geral pega o pior caso", overallTone(scan([printer(), printer({ name: "B", workOffline: true })])) === "error" && overallTone(scan([printer()])) === "ok");
check("IPs únicos para o teste de rede", printerIps(scan([printer(), printer({ name: "B" }), printer({ name: "USB", ip: null, port: "USB001" })])).join() === "192.168.0.50");

console.log("--- Resumo da correção automática ---");
const bad = scan([printer({ workOffline: true, jobs: { total: 3, problem: 2 } })], { services: [svc("Spooler", "Stopped")], spoolFiles: 4 });
const probs = detectProblems(bad);
check("detecta Spooler parado, arquivos no spool, modo offline e trabalhos travados", probs.length === 4 && /Spooler/.test(probs[0]) && /4 arquivo/.test(probs[1]));
check("sugere conferir ligada/IP/mesma rede quando não responde", /ligada.*IP mudou.*mesma rede/.test(networkAdvice(bad, [net("192.168.0.50", false)])[0] ?? ""));
check("não sugere nada de rede quando responde", networkAdvice(bad, [net("192.168.0.50", true, [9100])]).length === 0);
check("correções de registro só como sugestão, e só com impressora compartilhada", registryAdvice(scan([printer()])).length === 0 && /0x0000011b/.test(registryAdvice(scan([printer({ network: true, ip: null })]))[0] ?? ""));
const auto = read("src/modules/impressoras/pages/CorrecaoAutomaticaPage.tsx");
check("correção automática NÃO aplica correções de registro", !/applyRegistryFix|runAdvanced/.test(auto));
check("pergunta antes da página de teste", /Imprimir página de teste\?/.test(auto) && /const yes = await ask\(\)/.test(auto));
check("ordem dos passos: spooler → fila → offline → rede → teste", ["\"ensure-spooler\"", "\"clear-queue\"", "\"set-online\"", "await testNetwork(after)", "\"test-page\", selected"].map((k) => auto.indexOf(k)).every((v, i, a) => v > 0 && (i === 0 || v > a[i - 1])));

console.log("--- Validação ---");
const raw = { elevated: false, printers: [{ ...printer(), extra: "x" }], services: [svc("Spooler")], spoolFiles: 2, readAtMs: 5 };
const ok = parseScan(raw);
check("varredura válida e campos desconhecidos descartados", ok?.printers.length === 1 && !("extra" in ok.printers[0]) && ok.spoolFiles === 2 && ok.elevated === false);
check("recusa varredura sem 'elevated' ou com impressora sem nome", parseScan({ printers: [], services: [] }) === null && parseScan({ ...raw, printers: [{ jobs: {} }] }) === null);
check("resultado de ação: nível desconhecido vira info; exige ok", parseOutcome({ ok: true, steps: [{ level: "x", message: "m" }], data: { removed: 3 } })?.steps[0].level === "info" && parseOutcome({ steps: [] }) === null);
check("IP: aceita válido, recusa inválido (igual ao backend)", validIp("192.168.0.50") && !validIp("192.168.0.256") && !validIp("192.168.00.5") && !validIp("127.0.0.1") && !validIp("0.0.0.0") && !validIp("abc"));
check("botões: sem varredura, sem admin, sem impressora e ocupado têm motivo", blockReason(null) !== undefined && blockReason(scan([]), { admin: true, printer: "x" }) === undefined && blockReason({ ...scan([]), elevated: false }, { admin: true }) !== undefined && blockReason(scan([]), { printer: null }) !== undefined && blockReason(scan([]), { busy: true }) !== undefined);
check("no navegador, nada é lido", (await scanPrinters()).status === "unavailable");

console.log("--- Telas renderizam ---");
const feat = (id: string) => e!.features.find((f) => f.id === id)!;
const render = (id: string, runtime: "browser" | "tauri" = "browser") =>
  renderToStaticMarkup(createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature: feat(id), runtime } }, createElement(FEATURE_PAGES[id]!))));
writeSessionState("e.scan", { status: "ok", scan: { ...scan([printer({ workOffline: true }), printer({ name: "Local", ip: null, port: "USB001", snmp: null })]), elevated: false } });
writeSessionState("e.selected", "HP Recepção");
const diag = render("impressoras-diagnostico", "tauri");
check("diagnóstico: tabela com as impressoras, serviços e aviso de administrador", diag.includes("HP Recepção") && diag.includes("Local/USB") && diag.includes("Spooler de Impressão") && diag.includes("Abra o app como administrador"));
check("sem admin, as ações de serviço ficam desativadas e as de impressora comum não", /disabled=""[^>]*title="Precisa do app aberto como administrador\."[^>]*>.*?Limpar fila travada/s.test(diag) && !/disabled=""[^>]*>[^<]*<svg[^>]*>.*?Definir como padrão/s.test(diag.slice(diag.indexOf("Imprimir página de teste") - 400)));
check("linha da impressora offline em vermelho", /printer-row is-error is-selected/.test(diag));
check("atalhos do Windows", ["Dispositivos e Impressoras", "Gerenciamento de Impressão", "services.msc", "Pasta do spool"].every((t) => diag.includes(t)));
check("registro de atividades na tela", diag.includes("Registro de atividades"));
const adv = render("impressoras-avancadas", "tauri");
check("avançadas: aviso vermelho do PrintNightmare e botão de reverter", adv.includes("notice-danger") && adv.includes("PRINTNIGHTMARE") && adv.includes("Reverter última correção de registro"));
check("avançadas: as 3 correções de registro e o backup em ProgramData", ["0x0000011b", "0x00000709", "0x00000bcb"].every((c) => adv.includes(c)) && adv.includes("ToolkitTecnico\\Backups"));
check("correção automática renderiza os 5 passos", (render("impressoras-automatica", "tauri").match(/class="auto-step /g) ?? []).length === 5);

console.log("--- Backend ---");
const rust = read("src-tauri/src/modules/impressoras/printers/mod.rs") + read("src-tauri/src/modules/impressoras/printers/scripts.rs") + read("src-tauri/src/modules/impressoras/printers/registry.rs");
check("comandos registrados", ["printers_scan", "printers_net_test", "printers_action", "printers_list_drivers", "printers_advanced", "printers_registry_fix", "printers_registry_revert", "printers_registry_last", "printers_open"].every((c) => read("src-tauri/src/lib.rs").includes(`printers::${c}`)));
check("portas 9100, 515 e 631 com tempo curto", /PRINTER_PORTS: \[u16; 3\] = \[9100, 515, 631\]/.test(rust) && /TCP_TIMEOUT: Duration = Duration::from_millis\(900\)/.test(rust));
check("Spooler: espera parar, mata spoolsv só como último recurso, confirma Running", /Wait-Svc 'Spooler' 'Stopped' 20/.test(rust) && /Get-Process -Name spoolsv/.test(rust) && /Wait-Svc 'Spooler' 'Running' 20/.test(rust));
const clear = rust.slice(rust.indexOf("pub fn clear_queue"), rust.indexOf("pub fn cancel_jobs"));
check("limpeza: só arquivos de spool\\PRINTERS", /Get-ChildItem -LiteralPath \$dir -File/.test(clear) && !/-Recurse/.test(clear) && clear.includes("spool\\PRINTERS"));
check("backup .reg em ProgramData\\ToolkitTecnico\\Backups antes de alterar", /"ToolkitTecnico"\)\.join\("Backups"\)/.test(rust) && /"export"/.test(rust));
check("App atende o pedido de reinício das telas", /jp:restart-request/.test(read("src/core/App.tsx")));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
