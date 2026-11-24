/**
 * E — Impressoras: chamadas ao backend (`src-tauri/src/printers`). No navegador, nada é lido nem alterado.
 * Todas as respostas são validadas e reconstruídas só com os campos conhecidos.
 */
import { detectRuntime } from "../../../core/lib/runtime";

export type StepLevel = "info" | "success" | "warning" | "error";
export interface Step {
  level: StepLevel;
  message: string;
}

export interface PrinterInfo {
  name: string;
  driver: string | null;
  port: string | null;
  ip: string | null;
  host: string | null;
  shared: boolean;
  network: boolean;
  isDefault: boolean;
  workOffline: boolean;
  status: string | null;
  printerStatus: number | null;
  errorState: number | null;
  jobs: { total: number; problem: number };
  snmp: boolean | null;
}

export interface ServiceInfo {
  name: string;
  displayName: string | null;
  status: string;
  startType: string | null;
}

export interface ScanReport {
  elevated: boolean;
  printers: PrinterInfo[];
  services: ServiceInfo[];
  spoolFiles: number | null;
  readAtMs: number;
}

export interface NetTest {
  ip: string;
  ping: boolean;
  latencyMs: number | null;
  ports: { port: number; open: boolean }[];
}

export interface ActionOutcome {
  ok: boolean;
  steps: Step[];
  data: { removed?: number; count?: number };
}

export interface RegistryOutcome {
  ok: boolean;
  steps: Step[];
  suggestsRestart: boolean;
}

export interface DriverInfo {
  name: string;
  usedBy: number;
  /** Driver do próprio Windows (nunca oferecido para remoção). */
  builtin: boolean;
}

export interface LastRegistryFix {
  fixId: string;
  title: string;
  appliedAt: string;
  backupFiles: string[];
}

export type Result<T> = { status: "ok"; value: T } | { status: "error"; code: string; message: string } | { status: "unavailable"; message: string };

const BROWSER = "Disponível apenas no aplicativo desktop.";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const LEVELS: StepLevel[] = ["info", "success", "warning", "error"];

function parseSteps(v: unknown): Step[] | null {
  if (!Array.isArray(v)) return null;
  const out: Step[] = [];
  for (const s of v) {
    if (!isObj(s) || typeof s.message !== "string") return null;
    out.push({ level: LEVELS.includes(s.level as StepLevel) ? (s.level as StepLevel) : "info", message: s.message });
  }
  return out;
}

export function parseScan(v: unknown): ScanReport | null {
  if (!isObj(v) || typeof v.elevated !== "boolean" || !Array.isArray(v.printers) || !Array.isArray(v.services)) return null;
  const printers: PrinterInfo[] = [];
  for (const p of v.printers) {
    if (!isObj(p) || !str(p.name) || !isObj(p.jobs)) return null;
    printers.push({
      name: p.name as string,
      driver: str(p.driver),
      port: str(p.port),
      ip: str(p.ip),
      host: str(p.host),
      shared: p.shared === true,
      network: p.network === true,
      isDefault: p.isDefault === true,
      workOffline: p.workOffline === true,
      status: str(p.status),
      printerStatus: int(p.printerStatus),
      errorState: int(p.errorState),
      jobs: { total: int(p.jobs.total) ?? 0, problem: int(p.jobs.problem) ?? 0 },
      snmp: typeof p.snmp === "boolean" ? p.snmp : null,
    });
  }
  const services: ServiceInfo[] = [];
  for (const s of v.services) {
    if (!isObj(s) || !str(s.name) || !str(s.status)) return null;
    services.push({ name: s.name as string, displayName: str(s.displayName), status: s.status as string, startType: str(s.startType) });
  }
  return { elevated: v.elevated, printers, services, spoolFiles: int(v.spoolFiles), readAtMs: int(v.readAtMs) ?? Date.now() };
}

export function parseOutcome(v: unknown): ActionOutcome | null {
  if (!isObj(v) || typeof v.ok !== "boolean") return null;
  const steps = parseSteps(v.steps);
  if (!steps) return null;
  const data = isObj(v.data) ? v.data : {};
  return { ok: v.ok, steps, data: { removed: int(data.removed) ?? undefined, count: int(data.count) ?? undefined } };
}

function parseRegistry(v: unknown): RegistryOutcome | null {
  if (!isObj(v) || typeof v.ok !== "boolean" || typeof v.suggestsRestart !== "boolean") return null;
  const steps = parseSteps(v.steps);
  return steps ? { ok: v.ok, steps, suggestsRestart: v.suggestsRestart } : null;
}

function parseNet(v: unknown): NetTest[] | null {
  if (!Array.isArray(v)) return null;
  const out: NetTest[] = [];
  for (const t of v) {
    if (!isObj(t) || !str(t.ip) || typeof t.ping !== "boolean" || !Array.isArray(t.ports)) return null;
    const ports = t.ports.filter(isObj).map((p) => ({ port: int(p.port) ?? 0, open: p.open === true }));
    out.push({ ip: t.ip as string, ping: t.ping, latencyMs: int(t.latencyMs), ports });
  }
  return out;
}

function parseDrivers(v: unknown): DriverInfo[] | null {
  if (!Array.isArray(v)) return null;
  const out: DriverInfo[] = [];
  for (const d of v) {
    if (!isObj(d) || !str(d.name)) return null;
    out.push({ name: d.name as string, usedBy: int(d.usedBy) ?? 0, builtin: d.builtin === true });
  }
  return out;
}

function parseLast(v: unknown): LastRegistryFix | null | undefined {
  if (v === null) return null;
  if (!isObj(v) || !str(v.fix_id) || !str(v.title) || !str(v.applied_at)) return undefined;
  const files = Array.isArray(v.backup_files) ? v.backup_files.filter((f): f is string => typeof f === "string") : [];
  return { fixId: v.fix_id as string, title: v.title as string, appliedAt: v.applied_at as string, backupFiles: files };
}

async function call<T>(cmd: string, args: Record<string, unknown>, parse: (v: unknown) => T | null | undefined): Promise<Result<T>> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const value = parse(await invoke<unknown>(cmd, args));
    return value === undefined || (value === null && cmd !== "printers_registry_last")
      ? { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o resultado foi descartado." }
      : { status: "ok", value: value as T };
  } catch (err) {
    if (isObj(err) && typeof err.code === "string" && typeof err.message === "string") return { status: "error", code: err.code, message: err.message };
    return { status: "error", code: "UNEXPECTED", message: String(err) };
  }
}

export type QuickAction = "restart-spooler" | "ensure-spooler" | "clear-queue" | "cancel-jobs" | "set-online" | "disable-snmp" | "test-page" | "set-default";
export type AdvancedAction = "reinstall" | "recreate-port" | "add-by-ip" | "remove-orphan-drivers" | "enable-discovery";
export type RegistryFixId = "erro-11b" | "erro-709" | "erro-bcb";
export type OpenTarget = "devices" | "printmanagement" | "services" | "spool";

export const scanPrinters = () => call("printers_scan", {}, parseScan);
export const netTest = (ips: string[]) => call("printers_net_test", { ips }, parseNet);
export const runQuickAction = (action: QuickAction, printer?: string) => call("printers_action", { action, printer: printer ?? null }, parseOutcome);
export const listDrivers = () => call("printers_list_drivers", {}, parseDrivers);
export const runAdvanced = (action: AdvancedAction, opts: { printer?: string; ip?: string; driver?: string; drivers?: string[] } = {}) =>
  call("printers_advanced", { action, printer: opts.printer ?? null, ip: opts.ip ?? null, driver: opts.driver ?? null, drivers: opts.drivers ?? null }, parseOutcome);
export const applyRegistryFix = (fix: RegistryFixId) => call("printers_registry_fix", { fix }, parseRegistry);
export const revertRegistryFix = () => call("printers_registry_revert", {}, parseRegistry);
export const lastRegistryFix = () => call("printers_registry_last", {}, parseLast);
export const openShortcut = (target: OpenTarget) => call("printers_open", { target }, (v) => (typeof v === "string" ? v : undefined));
