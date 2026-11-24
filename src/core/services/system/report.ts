/**
 * B1 — resumo do diagnóstico em texto (para copiar ou salvar em .txt) e formatações de apoio.
 * Funções puras: o texto só contém o que o `SystemSnapshot` já contém (sem senhas, chave de
 * produto, nome de usuário, números de série ou MAC).
 */
import { formatBytes, orDash } from "../../lib/format";
import type { NetworkInterface, Reading, SystemSnapshot } from "./types";

/** "3 dias, 13 h 45 min", "2 h 05 min", "12 min", "menos de 1 min". */
export function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const total = Math.floor(seconds / 60);
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  if (days > 0) return `${days} ${days === 1 ? "dia" : "dias"}, ${hours} h ${String(minutes).padStart(2, "0")} min`;
  if (hours > 0) return `${hours} h ${String(minutes).padStart(2, "0")} min`;
  return minutes > 0 ? `${minutes} min` : "menos de 1 min";
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("pt-BR");
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/** Endereço automático (APIPA): o adaptador não recebeu IP de um servidor DHCP. */
export const isApipa = (ip: string) => ip.startsWith("169.254.");

export interface NetworkGroups {
  /** Ethernet e Wi-Fi, conectados primeiro. */
  main: NetworkInterface[];
  /** Virtuais e outros (VPN, loopback, máquinas virtuais…). */
  other: NetworkInterface[];
}

const byConnection = (a: NetworkInterface, b: NetworkInterface) => Number(b.connected === true) - Number(a.connected === true);

export function groupNetwork(nics: NetworkInterface[]): NetworkGroups {
  const main = nics.filter((n) => n.kind === "ethernet" || n.kind === "wifi").sort(byConnection);
  const other = nics.filter((n) => n.kind !== "ethernet" && n.kind !== "wifi").sort(byConnection);
  return { main, other };
}

const NETWORK_KIND: Record<NetworkInterface["kind"], string> = { ethernet: "Ethernet", wifi: "Wi-Fi", virtual: "Virtual", outro: "Outro" };

function section(title: string, reading: Reading<unknown> | undefined, lines: (value: never) => string[]): string[] {
  const out = [`[${title}]`];
  if (!reading) out.push("  Não coletado.");
  else if (reading.status === "unavailable") out.push(`  Indisponível: ${reading.reason}`);
  else out.push(...(lines as (v: unknown) => string[])(reading.value).map((l) => `  ${l}`));
  out.push("");
  return out;
}

/** Texto do resumo. Dados de demonstração recebem um aviso no topo. */
export function buildReport(s: SystemSnapshot): string {
  const lines: string[] = ["JP Windows Toolkit — Resumo do diagnóstico do sistema"];
  if (s.source === "demo") lines.push("*** DADOS DE DEMONSTRAÇÃO: valores fictícios, não descrevem este computador. ***");
  lines.push(`Coletado em: ${formatDateTime(s.collectedAt)}`, "=".repeat(54), "");

  lines.push(...section("Computador", s.computerName, (n: string) => [`Nome: ${n}`]));
  lines.push(
    ...section("Windows", s.windows, (w: Extract<typeof s.windows, { status: "available" }>["value"]) => [
      `Produto: ${w.productName}`,
      `Edição: ${orDash(w.edition)}`,
      `Versão: ${orDash(w.displayVersion)}`,
      `Build: ${orDash(w.build)}`,
      `Arquitetura: ${orDash(w.architecture)}`,
      `Instalação (registro do Windows): ${formatDate(w.installDate)}`,
    ]),
  );
  lines.push(
    ...section("Tempo ligado", s.uptime, (u: Extract<typeof s.uptime, { status: "available" }>["value"]) => [
      `${formatUptime(u.seconds)} (desde ${formatDateTime(u.bootedAt)})`,
    ]),
  );
  lines.push(
    ...section("Processador", s.cpu, (c: Extract<typeof s.cpu, { status: "available" }>["value"]) => [
      c.name,
      `Núcleos físicos: ${orDash(c.physicalCores)} | Threads: ${orDash(c.logicalCores)} | Clock base: ${orDash(c.baseClockMhz, (m) => `${(m / 1000).toLocaleString("pt-BR")} GHz`)}`,
    ]),
  );
  lines.push(
    ...section("Memória RAM", s.memory, (m: Extract<typeof s.memory, { status: "available" }>["value"]) => [
      `Total: ${formatBytes(m.totalBytes)}`,
      `Disponível agora: ${orDash(m.availableBytes, formatBytes)}`,
    ]),
  );
  lines.push(
    ...section("Placa-mãe", s.motherboard, (b: Extract<typeof s.motherboard, { status: "available" }>["value"]) => [
      `Fabricante: ${orDash(b.manufacturer)}`,
      `Modelo: ${orDash(b.product)}`,
    ]),
  );
  lines.push(
    ...section("Placa de vídeo", s.gpu, (g: Extract<typeof s.gpu, { status: "available" }>["value"]) =>
      g.map((x) => `${x.name} | Driver: ${orDash(x.driverVersion)} | Memória de vídeo: ${orDash(x.vramBytes, (b) => formatBytes(b, 0))}`),
    ),
  );
  lines.push(
    ...section("Discos", s.disks, (d: Extract<typeof s.disks, { status: "available" }>["value"]) =>
      d.length === 0 ? ["Nenhum disco informado."] : d.map((x) => `${orDash(x.model)} | ${x.mediaType} | ${orDash(x.busType)} | ${formatBytes(x.sizeBytes, 0)}`),
    ),
  );
  lines.push(
    ...section("Espaço livre", s.volumes, (v: Extract<typeof s.volumes, { status: "available" }>["value"]) =>
      v.length === 0
        ? ["Nenhuma unidade informada."]
        : v.map((x) => `${x.mountPoint}${x.label ? ` (${x.label})` : ""}${x.isSystem ? " [Sistema]" : ""} | ${orDash(x.fileSystem)} | ${formatBytes(x.freeBytes)} livres de ${formatBytes(x.totalBytes)}`),
    ),
  );
  lines.push(
    ...section("Rede", s.network, (n: NetworkInterface[]) => {
      const { main, other } = groupNetwork(n);
      const row = (x: NetworkInterface) =>
        `${x.name} | ${NETWORK_KIND[x.kind]} | ${x.connected === null ? "estado desconhecido" : x.connected ? "conectado" : "desconectado"} | ${x.ipv4.length ? x.ipv4.join(", ") : "sem IPv4"}`;
      return [...main.map(row), ...(other.length ? ["Virtuais e outros:", ...other.map((x) => `  ${row(x)}`)] : [])];
    }),
  );
  lines.push(
    ...section("Bateria", s.battery, (b: Extract<typeof s.battery, { status: "available" }>["value"]) => [
      `Carga: ${orDash(b.percent, (p) => `${p}%`)} | ${b.onAc === null ? "fonte desconhecida" : b.onAc ? "na tomada" : "na bateria"}${b.charging ? " (carregando)" : ""}`,
    ]),
  );
  lines.push(
    ...section("Privilégios do app", s.privileges, (p: Extract<typeof s.privileges, { status: "available" }>["value"]) => [
      p.isElevated ? "Executando como administrador" : "Sem privilégios de administrador",
    ]),
  );
  lines.push("Não são coletados: senhas, chave de produto, nome de usuário, números de série, endereços MAC nem arquivos pessoais.");
  return lines.join("\n");
}

/** Nome sugerido para o arquivo: Diagnostico_<PC>_<AAAA-MM-DD>.txt (o backend sanitiza de novo). */
export function reportFileName(s: SystemSnapshot): string {
  const pc = s.computerName.status === "available" ? s.computerName.value.replace(/[^A-Za-z0-9_-]/g, "") : "";
  const d = new Date(s.collectedAt);
  const date = Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return ["Diagnostico", pc || "PC", date].filter(Boolean).join("_") + ".txt";
}
