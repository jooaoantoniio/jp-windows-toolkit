/** B5 — formatos recebidos do backend (ver `src-tauri/src/netdiag/mod.rs`). O MAC nunca é lido. */

export type AdapterKind = "ethernet" | "wifi" | "virtual" | "outro";

export interface Ipv4Entry {
  address: string;
  mask: string | null;
}

export interface AdapterDetail {
  name: string;
  description: string | null;
  kind: AdapterKind;
  connected: boolean | null;
  ipv4: Ipv4Entry[];
  /** Sem endereços link-local. */
  ipv6: string[];
  gateways: string[];
  dns: string[];
  dhcp: boolean | null;
  dhcpServer: string | null;
  linkSpeedBps: number | null;
  dnsSuffix: string | null;
}

export interface AdapterReport {
  readAtMs: number;
  computer: string | null;
  adapters: AdapterDetail[];
}

export type TestGroup = "gateway" | "dns-server" | "internet" | "name";
export type TestMethod = "ping" | "tcp" | "dns";

export interface TestResult {
  group: TestGroup;
  label: string;
  method: TestMethod;
  target: string;
  ok: boolean;
  latencyMs: number | null;
  sent: number;
  received: number;
  detail: string | null;
}

export interface ConnectivityReport {
  startedAtMs: number;
  durationMs: number;
  results: TestResult[];
}
