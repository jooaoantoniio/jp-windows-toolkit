/**
 * B5 — validação das respostas do backend. Os objetos são reconstruídos só com os campos conhecidos
 * (um MAC enviado por engano nunca chega à interface); formato incoerente descarta a resposta inteira.
 */
import type { AdapterDetail, AdapterKind, AdapterReport, ConnectivityReport, Ipv4Entry, TestGroup, TestMethod, TestResult } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const optText = (v: unknown): v is string | null => v === null || text(v);
const optBool = (v: unknown): v is boolean | null => v === null || typeof v === "boolean";

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
/** IPv6 em texto: só hexadecimais e dois-pontos (a validação completa é do Windows). */
const IPV6 = /^[0-9a-fA-F:]{2,45}$/;
export const isIp = (s: unknown): s is string => typeof s === "string" && (IPV4.test(s) || (s.includes(":") && IPV6.test(s)));

const KINDS: readonly AdapterKind[] = ["ethernet", "wifi", "virtual", "outro"];
const GROUPS: readonly TestGroup[] = ["gateway", "dns-server", "internet", "name"];
const METHODS: readonly TestMethod[] = ["ping", "tcp", "dns"];

function ipv4Entry(v: unknown): Ipv4Entry | null {
  if (!isObj(v) || typeof v.address !== "string" || !IPV4.test(v.address)) return null;
  if (!(v.mask === null || (typeof v.mask === "string" && IPV4.test(v.mask)))) return null;
  return { address: v.address, mask: v.mask };
}

function ipList<T>(v: unknown, ok: (x: unknown) => x is T): T[] | null {
  return Array.isArray(v) && v.every(ok) ? [...v] : null;
}

function adapter(v: unknown): AdapterDetail | null {
  if (!isObj(v) || !text(v.name) || !optText(v.description) || !optText(v.dhcpServer) || !optText(v.dnsSuffix)) return null;
  const kind = KINDS.find((k) => k === v.kind);
  if (!kind || !optBool(v.connected) || !optBool(v.dhcp)) return null;
  if (!(v.linkSpeedBps === null || (nonNegInt(v.linkSpeedBps) && v.linkSpeedBps > 0))) return null;
  if (!Array.isArray(v.ipv4)) return null;
  const ipv4 = v.ipv4.map(ipv4Entry);
  const ipv6 = ipList(v.ipv6, isIp);
  const gateways = ipList(v.gateways, isIp);
  const dns = ipList(v.dns, isIp);
  if (ipv4.some((i) => i === null) || !ipv6 || !gateways || !dns) return null;
  if (v.dhcpServer !== null && !isIp(v.dhcpServer)) return null;
  return {
    name: v.name,
    description: v.description,
    kind,
    connected: v.connected,
    ipv4: ipv4 as Ipv4Entry[],
    ipv6,
    gateways,
    dns,
    dhcp: v.dhcp,
    dhcpServer: v.dhcpServer,
    linkSpeedBps: v.linkSpeedBps,
    dnsSuffix: v.dnsSuffix,
  };
}

export function parseAdapterReport(v: unknown): AdapterReport | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !optText(v.computer) || !Array.isArray(v.adapters)) return null;
  const adapters = v.adapters.map(adapter);
  if (adapters.some((a) => a === null)) return null;
  return { readAtMs: v.readAtMs, computer: v.computer, adapters: adapters as AdapterDetail[] };
}

function result(v: unknown): TestResult | null {
  if (!isObj(v) || !text(v.label) || !text(v.target) || !optText(v.detail)) return null;
  const group = GROUPS.find((g) => g === v.group);
  const method = METHODS.find((m) => m === v.method);
  if (!group || !method || typeof v.ok !== "boolean") return null;
  if (!nonNegInt(v.sent) || !nonNegInt(v.received) || v.received > v.sent || v.sent === 0) return null;
  if (!(v.latencyMs === null || nonNegInt(v.latencyMs))) return null;
  // Coerência: só há tempo de resposta quando algo respondeu, e "ok" exige resposta.
  if (v.ok !== v.received > 0) return null;
  if (!v.ok && v.latencyMs !== null) return null;
  if (!v.ok && v.detail === null) return null;
  return { group, label: v.label, method, target: v.target, ok: v.ok, latencyMs: v.latencyMs, sent: v.sent, received: v.received, detail: v.detail };
}

export function parseConnectivityReport(v: unknown): ConnectivityReport | null {
  if (!isObj(v) || !nonNegInt(v.startedAtMs) || !nonNegInt(v.durationMs) || !Array.isArray(v.results)) return null;
  const results = v.results.map(result);
  if (results.length === 0 || results.some((r) => r === null)) return null;
  return { startedAtMs: v.startedAtMs, durationMs: v.durationMs, results: results as TestResult[] };
}
