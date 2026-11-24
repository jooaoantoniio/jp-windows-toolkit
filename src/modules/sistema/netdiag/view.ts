/**
 * B5 — regras puras da tela: agrupamento dos adaptadores, diagnóstico a partir do teste de
 * conectividade, texto para copiar/salvar e os fluxos de leitura/teste (com registro no console).
 */
import type { LogOptions } from "../../../core/logging/LogProvider";
import type { AdaptersResult, TestResultState } from "./api";
import type { AdapterDetail, AdapterReport, ConnectivityReport, TestGroup, TestResult } from "./types";

export const KIND_LABEL: Record<AdapterDetail["kind"], string> = { ethernet: "Ethernet", wifi: "Wi-Fi", virtual: "Virtual", outro: "Outro" };
export const GROUP_LABEL: Record<TestGroup, string> = {
  gateway: "Roteador (rede local)",
  "dns-server": "Servidores DNS configurados",
  internet: "Internet (endereços públicos)",
  name: "Resolução de nomes (DNS)",
};

/** O que o teste contata — exibido ANTES de executar. */
export const TEST_DISCLOSURE = [
  "o roteador (gateway) e os servidores DNS configurados nos adaptadores conectados",
  "dois endereços públicos: 1.1.1.1 (Cloudflare) e 8.8.8.8 (Google) — 3 pings cada e uma conexão HTTPS ao 1.1.1.1",
  "a resolução dos nomes www.microsoft.com e www.google.com",
];

export const isApipa = (ip: string) => ip.startsWith("169.254.");
const byConnection = (a: AdapterDetail, b: AdapterDetail) => Number(b.connected === true) - Number(a.connected === true);

export interface AdapterGroups {
  /** Ethernet e Wi-Fi, conectados primeiro. */
  main: AdapterDetail[];
  /** Virtuais e outros. */
  other: AdapterDetail[];
}

export function groupAdapters(list: AdapterDetail[]): AdapterGroups {
  const main = list.filter((a) => a.kind === "ethernet" || a.kind === "wifi").sort(byConnection);
  const other = list.filter((a) => a.kind !== "ethernet" && a.kind !== "wifi").sort(byConnection);
  return { main, other };
}

/** "866,7 Mb/s", "1 Gb/s". */
export function formatSpeed(bps: number | null): string {
  if (bps === null || !Number.isFinite(bps) || bps <= 0) return "—";
  if (bps >= 1e9) return `${(bps / 1e9).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} Gb/s`;
  if (bps >= 1e6) return `${(bps / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} Mb/s`;
  return `${Math.round(bps / 1e3)} kb/s`;
}

export type Level = "ok" | "info" | "warn" | "error";
export interface Diagnosis {
  level: Level;
  title: string;
  detail: string;
}

const hasGlobalIp = (a: AdapterDetail) => a.ipv4.some((i) => !isApipa(i.address)) || a.ipv6.length > 0;

/** Diagnóstico só com os adaptadores (antes de qualquer teste). */
export function diagnoseAdapters(adapters: AdapterDetail[]): Diagnosis {
  const main = groupAdapters(adapters).main;
  const up = main.filter((a) => a.connected === true);
  if (main.length === 0) return { level: "warn", title: "Nenhum adaptador Ethernet ou Wi-Fi encontrado.", detail: "Verifique o driver da placa de rede em B2 (Dispositivos e Drivers)." };
  if (up.length === 0) return { level: "error", title: "Nenhum adaptador conectado.", detail: "Confira o cabo de rede ou a conexão Wi-Fi do computador." };
  const noIp = up.filter((a) => !hasGlobalIp(a));
  if (noIp.length === up.length) {
    return { level: "error", title: "Conectado, mas sem endereço IP válido (169.254.x.x).", detail: "O adaptador não recebeu IP de um servidor DHCP. Verifique o roteador/modem ou configure um IP fixo." };
  }
  if (up.every((a) => a.gateways.length === 0)) {
    return { level: "warn", title: "Há IP, mas nenhum gateway configurado.", detail: "Sem gateway o computador só alcança a rede local, não a internet." };
  }
  return { level: "info", title: "Adaptadores configurados.", detail: "Execute o teste de conectividade para verificar roteador, internet e DNS." };
}

const inGroup = (r: ConnectivityReport, g: TestGroup) => r.results.filter((x) => x.group === g);
const allFail = (l: TestResult[]) => l.length > 0 && l.every((x) => !x.ok);
const anyOk = (l: TestResult[]) => l.some((x) => x.ok);

/** Interpreta o teste: aponta onde a comunicação deixa de funcionar. */
export function diagnoseTest(adapters: AdapterDetail[], report: ConnectivityReport): Diagnosis {
  const base = diagnoseAdapters(adapters);
  if (base.level === "error") return base;
  const gw = inGroup(report, "gateway");
  const dnsServers = inGroup(report, "dns-server");
  const internet = inGroup(report, "internet");
  const names = inGroup(report, "name");

  if (gw.length === 0) {
    if (anyOk(internet)) return { level: "info", title: "Internet acessível.", detail: "Nenhum gateway foi encontrado para testar (rede sem roteador padrão informado)." };
    return { level: "error", title: "Sem gateway e sem internet.", detail: "Nenhum roteador padrão está configurado e os endereços públicos não responderam." };
  }
  if (allFail(gw)) {
    return { level: "error", title: "O roteador não responde.", detail: "Problema na rede local: cabo, sinal Wi-Fi, roteador desligado ou IP/gateway incorretos. Alguns roteadores bloqueiam ping; se a internet funciona, ignore." };
  }
  if (allFail(internet)) {
    return { level: "error", title: "O roteador responde, mas não há internet.", detail: "A falha está depois do roteador: modem/provedor, cabo WAN ou bloqueio de rede. Reinicie o modem e confira com o provedor." };
  }
  if (allFail(names)) {
    return { level: "error", title: "A internet responde, mas os nomes não são resolvidos (DNS).", detail: "Os servidores DNS configurados não estão resolvendo. Troque o DNS do adaptador (ex.: 1.1.1.1 e 8.8.8.8) ou verifique o roteador." };
  }
  if (names.some((n) => !n.ok) || internet.some((i) => !i.ok)) {
    return { level: "warn", title: "Conectividade parcial.", detail: "Parte dos testes falhou (veja a tabela). Pode ser instabilidade, perda de pacotes ou bloqueio de ping/HTTPS." };
  }
  if (dnsServers.length > 0 && allFail(dnsServers)) {
    return { level: "warn", title: "Tudo funciona, mas os servidores DNS não respondem ao ping.", detail: "Provavelmente apenas bloqueiam ICMP, pois os nomes são resolvidos normalmente." };
  }
  return { level: "ok", title: "Conectividade OK.", detail: "Roteador, internet e resolução de nomes responderam." };
}

export type AdapterReadState =
  | { status: "never" }
  | { status: "ok"; report: AdapterReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export type TestState =
  | { status: "never" }
  | { status: "ok"; report: ConnectivityReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

type Log = (message: string, options?: LogOptions) => void;
export interface NetLogger {
  info: Log;
  success: Log;
  warning: Log;
  error: Log;
}

export async function loadAdapters(query: () => Promise<AdaptersResult>, log: NetLogger, prefix: string): Promise<AdapterReadState> {
  const op = { operation: "rede" };
  log.info(`${prefix} Leitura dos adaptadores de rede iniciada (somente leitura; o endereço MAC não é lido).`, op);
  const r = await query();
  if (r.status === "unavailable") {
    log.warning(`${prefix} Atualizar adaptadores: ${r.message}`, { ...op, tag: "indisponivel" });
    return { status: "unavailable", message: r.message };
  }
  if (r.status === "error") {
    log.error(`${prefix} Falha ao ler os adaptadores de rede: ${r.message}`, op);
    return { status: "error", message: r.message };
  }
  const up = r.report.adapters.filter((a) => a.connected === true).length;
  log.success(`${prefix} Leitura concluída: ${r.report.adapters.length} adaptador(es), ${up} conectado(s).`, op);
  return { status: "ok", report: r.report };
}

export async function loadTest(query: () => Promise<TestResultState>, adapters: AdapterDetail[], log: NetLogger, prefix: string): Promise<TestState> {
  const op = { operation: "rede" };
  log.info(`${prefix} Teste de conectividade iniciado: roteador, DNS configurado, 1.1.1.1, 8.8.8.8 e nomes de teste.`, op);
  const r = await query();
  if (r.status === "unavailable") {
    log.warning(`${prefix} Teste de conectividade: ${r.message}`, { ...op, tag: "indisponivel" });
    return { status: "unavailable", message: r.message };
  }
  if (r.status === "error") {
    log.error(`${prefix} Falha no teste de conectividade: ${r.message}`, op);
    return { status: "error", message: r.message };
  }
  for (const t of r.report.results) {
    const line = `${prefix} ${t.label} (${t.target}): ${t.ok ? `OK${t.latencyMs !== null ? `, ${t.latencyMs} ms` : ""}` : `FALHOU — ${t.detail ?? "sem resposta"}`}`;
    if (t.ok) log.info(line, op);
    else log.warning(line, op);
  }
  const d = diagnoseTest(adapters, r.report);
  const line = `${prefix} Diagnóstico: ${d.title}`;
  if (d.level === "ok") log.success(line, op);
  else if (d.level === "error") log.error(line, op);
  else log.warning(line, op);
  return { status: "ok", report: r.report };
}

function adapterLines(a: AdapterDetail): string[] {
  const status = a.connected === null ? "estado desconhecido" : a.connected ? "conectado" : "desconectado";
  const lines = [`- ${a.name} (${KIND_LABEL[a.kind]}, ${status}${a.linkSpeedBps ? `, ${formatSpeed(a.linkSpeedBps)}` : ""})`];
  if (a.description) lines.push(`    Placa: ${a.description}`);
  if (a.ipv4.length) lines.push(`    IPv4: ${a.ipv4.map((i) => (i.mask ? `${i.address} / ${i.mask}` : i.address)).join(", ")}${a.ipv4.every((i) => isApipa(i.address)) ? " (sem DHCP)" : ""}`);
  if (a.ipv6.length) lines.push(`    IPv6: ${a.ipv6.join(", ")}`);
  if (a.gateways.length) lines.push(`    Gateway: ${a.gateways.join(", ")}`);
  if (a.dns.length) lines.push(`    DNS: ${a.dns.join(", ")}`);
  if (a.dhcp !== null) lines.push(`    DHCP: ${a.dhcp ? `ativado${a.dhcpServer ? ` (servidor ${a.dhcpServer})` : ""}` : "desativado (IP fixo)"}`);
  if (a.dnsSuffix) lines.push(`    Sufixo DNS: ${a.dnsSuffix}`);
  return lines;
}

/** Texto para copiar/salvar. Não contém endereço MAC. */
export function buildNetworkReport(report: AdapterReport, test: ConnectivityReport | null): string {
  const when = new Date(report.readAtMs).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const { main, other } = groupAdapters(report.adapters);
  const lines = [
    "JP Windows Toolkit — Rede",
    `${report.computer ? `Computador: ${report.computer} | ` : ""}Lido em: ${when}`,
    "=".repeat(54),
    "",
    "[Adaptadores]",
    ...(main.length ? main.flatMap(adapterLines) : ["  Nenhum adaptador Ethernet ou Wi-Fi."]),
  ];
  if (other.length) lines.push("Virtuais e outros:", ...other.flatMap(adapterLines));
  const d = test ? diagnoseTest(report.adapters, test) : diagnoseAdapters(report.adapters);
  lines.push("", `Diagnóstico: ${d.title}`, `  ${d.detail}`);
  if (test) {
    lines.push("", `[Teste de conectividade — ${new Date(test.startedAtMs).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}, ${(test.durationMs / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s]`);
    for (const t of test.results) {
      lines.push(`- ${t.label} (${t.target}): ${t.ok ? `OK${t.latencyMs !== null ? ` — ${t.latencyMs} ms` : ""}${t.received < t.sent ? ` — ${t.received}/${t.sent} respostas` : ""}` : `FALHOU — ${t.detail ?? "sem resposta"}`}`);
    }
  } else {
    lines.push("", "Teste de conectividade: não executado.");
  }
  lines.push("", "O endereço MAC não é coletado.");
  return lines.join("\n");
}

export function networkFileName(report: AdapterReport): string {
  const pc = (report.computer ?? "").replace(/[^A-Za-z0-9_-]/g, "") || "PC";
  const d = new Date(report.readAtMs);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `Rede_${pc}_${date}.txt`;
}
