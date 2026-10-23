// B5 — Rede: validação, diagnóstico, texto salvo, fluxos, tela e conferências do código (alvos fixos do
// teste, sem MAC). Dados sintéticos no MESMO formato da leitura real (a leitura real é testada no Rust).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/components/feature/FeatureContext";
import { SECTIONS } from "../src/data/sections";
import { FEATURE_PAGES } from "../src/features";
import { RedePage } from "../src/features/sistema/RedePage";
import { LogProvider } from "../src/logging/LogProvider";
import { listAdapters, runConnectivityTest, type AdaptersResult, type TestResultState } from "../src/netdiag/api";
import { parseAdapterReport, parseConnectivityReport } from "../src/netdiag/validate";
import { buildNetworkReport, diagnoseAdapters, diagnoseTest, formatSpeed, groupAdapters, loadAdapters, loadTest, networkFileName, type NetLogger } from "../src/netdiag/view";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const nic = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: "Wi-Fi", description: "Intel(R) Wi-Fi 6 AX201 160MHz", kind: "wifi", connected: true,
  ipv4: [{ address: "192.168.15.100", mask: "255.255.255.0" }], ipv6: ["2804:7f5:b100:c09d::1"],
  gateways: ["fe80::dac6:78ff:fe60:5720", "192.168.15.1"], dns: ["192.168.15.1"], dhcp: true, dhcpServer: "192.168.15.1",
  linkSpeedBps: 866_700_000, dnsSuffix: null, ...extra,
});
const eth = () => nic({ name: "Ethernet", kind: "ethernet", connected: false, description: "Intel I219-V", ipv4: [{ address: "169.254.183.105", mask: "255.255.0.0" }], ipv6: [], gateways: [], dns: [], dhcp: true, dhcpServer: null, linkSpeedBps: null });
const virt = () => nic({ name: "Topaz Loopback", kind: "virtual", description: "Microsoft KM-TEST Loopback Adapter", ipv4: [{ address: "54.232.189.113", mask: "255.255.255.255" }], ipv6: [], gateways: [], dns: [], dhcpServer: null });
const rep = (adapters: unknown[], extra: Record<string, unknown> = {}) => ({ readAtMs: 1_792_000_000_000, computer: "PC-TESTE", adapters, ...extra });

const t = (group: string, ok: boolean, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  group, label: `Teste ${group}`, method: group === "name" ? "dns" : "ping", target: group === "name" ? "www.google.com" : "192.168.15.1", ok,
  latencyMs: ok ? 12 : null, sent: 3, received: ok ? 3 : 0, detail: ok ? null : "Tempo esgotado: sem resposta.", ...extra,
});
const test = (results: unknown[]) => ({ startedAtMs: 1_792_000_100_000, durationMs: 2_400, results });
const allOk = () => test([t("gateway", true), t("dns-server", true), t("internet", true), t("internet", true, { target: "8.8.8.8" }), t("name", true), t("name", true, { target: "www.microsoft.com" })]);

console.log("--- Validação: adaptadores ---");
const ok = parseAdapterReport(rep([nic(), eth(), virt()]));
check("leitura completa aceita", ok?.adapters.length === 3 && ok.computer === "PC-TESTE");
check("IPv6 e gateway IPv6 aceitos", ok?.adapters[0].ipv6.length === 1 && ok.adapters[0].gateways.includes("fe80::dac6:78ff:fe60:5720"));
check("lista vazia é válida", parseAdapterReport(rep([]))?.adapters.length === 0);
check("MAC e campos extras nunca são repassados", !JSON.stringify(parseAdapterReport(rep([nic({ physicalAddress: "AA-BB-CC-DD-EE-FF", macAddress: "AA:BB" })]))).toLowerCase().includes("aa-bb"));
for (const [name, v] of [
  ["resposta nula", null],
  ["tipo inventado", rep([nic({ kind: "satélite" })])],
  ["IPv4 inválido", rep([nic({ ipv4: [{ address: "999.1.1.1", mask: null }] })])],
  ["máscara inválida", rep([nic({ ipv4: [{ address: "10.0.0.1", mask: "abc" }] })])],
  ["gateway com texto", rep([nic({ gateways: ["roteador"] })])],
  ["DNS inválido", rep([nic({ dns: ["<script>"] })])],
  ["velocidade zero", rep([nic({ linkSpeedBps: 0 })])],
  ["nome vazio", rep([nic({ name: "" })])],
  ["DHCP como texto", rep([nic({ dhcp: "sim" })])],
  ["um adaptador inválido invalida tudo", rep([nic(), nic({ kind: "x" })])],
] as [string, unknown][]) {
  check(`recusada: ${name}`, parseAdapterReport(v) === null);
}

console.log("--- Validação: teste ---");
check("teste completo aceito", parseConnectivityReport(allOk())?.results.length === 6);
check("falha com motivo aceita", parseConnectivityReport(test([t("gateway", false)]))?.results[0].ok === false);
for (const [name, v] of [
  ["sem resultados", test([])],
  ["grupo inventado", test([t("lua", true)])],
  ["método inventado", test([t("gateway", true, { method: "telnet" })])],
  ["recebidos > enviados", test([t("gateway", true, { received: 5 })])],
  ["ok sem resposta", test([t("gateway", true, { received: 0 })])],
  ["falha com tempo de resposta", test([t("gateway", false, { latencyMs: 5 })])],
  ["falha sem motivo", test([t("gateway", false, { detail: null })])],
  ["enviados zero", test([t("gateway", false, { sent: 0 })])],
] as [string, unknown][]) {
  check(`recusado: ${name}`, parseConnectivityReport(v) === null);
}

console.log("--- Agrupamento e velocidade ---");
const adapters = ok!.adapters;
const g = groupAdapters(adapters);
check("principais: Wi-Fi conectado antes da Ethernet desconectada", g.main.map((a) => a.name).join(",") === "Wi-Fi,Ethernet");
check("virtuais separados", g.other.map((a) => a.name).join(",") === "Topaz Loopback");
check("velocidade", formatSpeed(866_700_000) === "866,7 Mb/s" && formatSpeed(1_000_000_000) === "1 Gb/s" && formatSpeed(null) === "—" && formatSpeed(64_000) === "64 kb/s");

console.log("--- Diagnóstico (adaptadores) ---");
const d = (list: unknown[]) => diagnoseAdapters(parseAdapterReport(rep(list))!.adapters);
check("sem adaptadores Ethernet/Wi-Fi", d([virt()]).level === "warn");
check("nenhum conectado", d([eth()]).level === "error" && d([eth()]).title.includes("Nenhum adaptador conectado"));
check("conectado com 169.254: sem DHCP", d([nic({ ipv4: [{ address: "169.254.1.2", mask: null }], ipv6: [] })]).title.includes("169.254"));
check("IP sem gateway", d([nic({ gateways: [] })]).level === "warn");
check("tudo configurado: pede o teste", d([nic()]).level === "info");

console.log("--- Diagnóstico (teste) ---");
const dt = (results: unknown[], list: unknown[] = [nic()]) => diagnoseTest(parseAdapterReport(rep(list))!.adapters, parseConnectivityReport(test(results))!);
check("tudo OK", diagnoseTest(adapters, parseConnectivityReport(allOk())!).level === "ok");
check("roteador não responde", dt([t("gateway", false), t("internet", false), t("name", false)]).title === "O roteador não responde.");
check("roteador ok, internet não", dt([t("gateway", true), t("internet", false), t("internet", false), t("name", false)]).title.includes("não há internet"));
check("internet ok, DNS não resolve", dt([t("gateway", true), t("internet", true), t("name", false), t("name", false)]).title.includes("DNS"));
check("falha parcial: atenção", dt([t("gateway", true), t("internet", true), t("internet", false), t("name", true)]).level === "warn");
check("DNS não responde ao ping mas resolve: atenção leve", dt([t("gateway", true), t("dns-server", false), t("internet", true), t("name", true)]).title.includes("DNS não respondem ao ping"));
check("sem gateway e internet ok: informa", dt([t("internet", true), t("name", true)], [nic({ gateways: [] })]).level === "info");
check("problema nos adaptadores prevalece sobre o teste", dt([t("gateway", true), t("internet", true), t("name", true)], [eth()]).level === "error");

console.log("--- Texto salvo ---");
const text = buildNetworkReport(ok!, parseConnectivityReport(allOk()));
for (const part of ["Rede", "Computador: PC-TESTE", "Wi-Fi (Wi-Fi, conectado, 866,7 Mb/s)", "IPv4: 192.168.15.100 / 255.255.255.0", "Gateway: fe80::dac6:78ff:fe60:5720, 192.168.15.1", "DHCP: ativado (servidor 192.168.15.1)", "(sem DHCP)", "Virtuais e outros:", "Topaz Loopback", "Diagnóstico: Conectividade OK.", "Teste de conectividade", "OK — 12 ms", "O endereço MAC não é coletado."]) {
  check(`texto contém "${part}"`, text.includes(part), text);
}
check("sem teste: informa que não foi executado", buildNetworkReport(ok!, null).includes("Teste de conectividade: não executado."));
check("texto não contém padrão de MAC", !/([0-9A-F]{2}[-:]){5}[0-9A-F]{2}/i.test(text));
check("nome do arquivo", /^Rede_PC-TESTE_\d{4}-\d{2}-\d{2}\.txt$/.test(networkFileName(ok!)) && !/[\\/:*?"<>|]/.test(networkFileName({ ...ok!, computer: "PC/..\\X:Y" })));

console.log("--- Fluxos ---");
const logs: string[] = [];
const logger: NetLogger = {
  info: (m) => logs.push(`INFO ${m}`),
  success: (m) => logs.push(`OK ${m}`),
  warning: (m) => logs.push(`WARN ${m}`),
  error: (m) => logs.push(`ERR ${m}`),
};
{
  const r = await loadAdapters(async () => ({ status: "ok", report: ok! }) as AdaptersResult, logger, "[B5]");
  check("leitura ok: resumo no console", r.status === "ok" && logs.some((l) => l.startsWith("OK") && l.includes("3 adaptador(es), 2 conectado(s)")) && logs.some((l) => l.includes("MAC não é lido")));
  logs.length = 0;
  const e = await loadAdapters(async () => ({ status: "error", message: "falhou" }), logger, "[B5]");
  check("leitura com erro registra", e.status === "error" && logs.some((l) => l.startsWith("ERR") && l.includes("falhou")));
}
{
  logs.length = 0;
  const bad = parseConnectivityReport(test([t("gateway", true), t("internet", false), t("internet", false), t("name", false)]))!;
  const r = await loadTest(async () => ({ status: "ok", report: bad }) as TestResultState, adapters, logger, "[B5]");
  check("teste: cada resultado e o diagnóstico vão para o console", r.status === "ok" && logs.filter((l) => l.includes("FALHOU")).length === 3 && logs.some((l) => l.startsWith("ERR") && l.includes("Diagnóstico")));
  logs.length = 0;
  await loadTest(async () => ({ status: "ok", report: parseConnectivityReport(allOk())! }), adapters, logger, "[B5]");
  check("teste ok: diagnóstico de sucesso", logs.some((l) => l.startsWith("OK") && l.includes("Conectividade OK")));
}
check("navegador: nada é lido", (await listAdapters()).status === "unavailable");
check("navegador: nenhum pacote é enviado", (await runConnectivityTest()).status === "unavailable");

console.log("--- Tela ---");
const feature = SECTIONS.find((s) => s.id === "sistema")!.features.find((f) => f.id === "rede")!;
check("cartão: 'Rede', disponível, somente leitura", feature.title === "Rede" && feature.status === "disponivel" && feature.risk === "leitura");
check("tela registrada", FEATURE_PAGES["rede"] === RedePage);
const html = renderToStaticMarkup(
  createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature, runtime: "browser" } }, createElement(RedePage))),
);
const plain = html.replace(/<[^>]+>/g, " ");
check("aviso: nada é alterado e MAC não é lido", plain.includes("Nenhuma configuração de rede é alterada") && plain.includes("MAC não é lido"));
check("mostra o que o teste contata ANTES de executar", plain.includes("1.1.1.1") && plain.includes("8.8.8.8") && plain.includes("www.microsoft.com") && plain.includes("roteador"));
check("navegador: botão de teste pendente (desktop)", plain.includes("Executar teste") && plain.includes("apenas no aplicativo desktop") === false || html.includes("Indisponível nesta versão"));
check("sem leitura: copiar e salvar não aparecem", !plain.includes("Copiar resumo") && !plain.includes("Salvar como"));

console.log("--- Código: segurança ---");
const rustFiles = ["mod", "parse", "win"].map((f) => read(`src-tauri/src/netdiag/${f}.rs`).replace(/\r\n/g, "\n"));
const rustCode = rustFiles
  .map((x) => x.split("#[cfg(test)]\nmod tests")[0])
  .join("\n")
  .replace(/^\s*\/\/.*$/gm, "");
check("conferência cobre os três arquivos", rustFiles.every((x) => x.length > 300) && rustCode.includes("GetAdaptersAddresses") && rustCode.includes("fn pick_targets"));
for (const bad of ["Command::new", "netsh", "ipconfig", "route add", "SetAdapterAddresses", "SetIpForwardEntry", "CreateUnicastIpAddressEntry", "DeleteIpAddress", "FlushIpNetTable", "DnsFlushResolverCache", "remove_file", "PhysicalAddress", "bind(", "listen("]) {
  check(`não usa ${bad}`, !rustCode.includes(bad));
}
check("comandos sem parâmetros de endereço: a interface não escolhe alvos", /fn run_connectivity_test\(\)/.test(rustCode) && /fn list_network_adapters\(\)/.test(rustCode));
check("alvos públicos fixos e limitados", rustCode.includes("PUBLIC_PING") && rustCode.includes("MAX_GATEWAYS") && rustCode.includes("MAX_DNS"));
check("sem varredura: só alvos de pick_targets, públicos fixos e nomes fixos", !/for .* in .*\.\.=?25[0-9]/.test(rustCode) && rustCode.includes("pick_targets(&parsed)"));
check("teste em thread de bloqueio, em paralelo", /run_connectivity_test[\s\S]{0,200}spawn_blocking/.test(rustCode) && rustCode.includes("std::thread::scope"));
check("tempos limite definidos (ping, TCP, DNS)", rustCode.includes("PING_TIMEOUT_MS") && rustCode.includes("TCP_TIMEOUT") && rustCode.includes("DNS_TIMEOUT"));
const lib = read("src-tauri/src/lib.rs");
check("comandos registrados", lib.includes("netdiag::list_network_adapters") && lib.includes("netdiag::run_connectivity_test"));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');

process.exit(fail ? 1 : 0);
