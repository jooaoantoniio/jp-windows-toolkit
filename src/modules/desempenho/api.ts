/**
 * F — chamadas ao backend do módulo Desempenho. Toda resposta é conferida e reconstruída só com os campos
 * conhecidos: formato incoerente descarta a resposta inteira. No navegador, nada é lido nem alterado.
 */
import { detectRuntime } from "../../core/lib/runtime";

export type ApiResult<T> =
  | { status: "ok"; value: T }
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

/* ---------- Validação ---------- */

class Bad extends Error {}
const fail = (): never => {
  throw new Bad();
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const obj = (v: unknown) => (isObj(v) ? v : fail());
const str = (v: unknown): string => (typeof v === "string" ? v : fail());
const optStr = (v: unknown): string | null => (v === null || v === undefined ? null : str(v));
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : fail());
const optNum = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const uint = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : fail());
const optUint = (v: unknown): number | null => (v === null || v === undefined ? null : uint(v));
const bool = (v: unknown): boolean => (typeof v === "boolean" ? v : fail());
const arr = <T>(v: unknown, f: (x: unknown) => T): T[] => (Array.isArray(v) ? v.map(f) : fail());
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T => list.find((x) => x === v) ?? fail();
const pct = (v: unknown): number | null => {
  const n = optNum(v);
  return n === null ? null : n >= 0 && n <= 100 ? n : fail();
};

/** Converte um leitor que lança `Bad` num que devolve `null`. */
export function guard<T>(f: (v: unknown) => T): (v: unknown) => T | null {
  return (v) => {
    try {
      return f(v);
    } catch (e) {
      if (e instanceof Bad) return null;
      throw e;
    }
  };
}

async function call<T>(command: string, args: Record<string, unknown> | undefined, parse: (v: unknown) => T | null, what: string): Promise<ApiResult<T>> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const value = parse(await invoke<unknown>(command, args));
    return value !== null ? { status: "ok", value } : { status: "error", code: "INVALID_RESPONSE", message: `Resposta inválida do backend: ${what} foi descartado.` };
  } catch (err) {
    if (isObj(err) && typeof err.code === "string" && typeof err.message === "string") return { status: "error", code: err.code, message: err.message };
    return { status: "error", code: "UNEXPECTED", message: String(err) };
  }
}

async function fire(command: string): Promise<void> {
  if (detectRuntime() !== "tauri") return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke(command);
  } catch {
    /* cancelamento sem efeito: a operação termina normalmente */
  }
}

/* ---------- Painel em tempo real ---------- */

export interface LiveSample {
  cpuPercent: number | null;
  ramPercent: number | null;
  ramUsedBytes: number | null;
  ramTotalBytes: number | null;
  diskPercent: number | null;
  systemDrive: string | null;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  uptimeSeconds: number | null;
  processes: number | null;
}

export const parseLive = guard((v): LiveSample => {
  const o = obj(v);
  return {
    cpuPercent: pct(o.cpuPercent),
    ramPercent: pct(o.ramPercent),
    ramUsedBytes: optUint(o.ramUsedBytes),
    ramTotalBytes: optUint(o.ramTotalBytes),
    diskPercent: pct(o.diskPercent),
    systemDrive: optStr(o.systemDrive),
    diskFreeBytes: optUint(o.diskFreeBytes),
    diskTotalBytes: optUint(o.diskTotalBytes),
    uptimeSeconds: optUint(o.uptimeSeconds),
    processes: optUint(o.processes),
  };
});

export interface Temperatures {
  cpuCelsius: number | null;
  gpuCelsius: number | null;
  note: string;
}

export const parseTemperatures = guard((v): Temperatures => {
  const o = obj(v);
  return { cpuCelsius: optNum(o.cpuCelsius), gpuCelsius: optNum(o.gpuCelsius), note: str(o.note) };
});

export const readLive = () => call("perf_live", undefined, parseLive, "a leitura do painel");
export const readTemperatures = () => call("perf_temperatures", undefined, parseTemperatures, "a leitura de temperatura");

/* ---------- C1 Diagnóstico ---------- */

export type Rating = "excelente" | "bom" | "atencao" | "critico";
export type FindingLevel = "ok" | "atencao" | "critico";

export interface Finding {
  level: FindingLevel;
  area: string;
  message: string;
  recommendation: string | null;
  tool: string | null;
}

export interface Assessment {
  score: number;
  rating: Rating;
  label: string;
  findings: Finding[];
}

export interface ProcessUse {
  name: string;
  pid: number | null;
  cpuPercent: number | null;
  memoryBytes: number | null;
}

export interface DiskInfo {
  model: string;
  kind: string;
  sizeBytes: number | null;
  health: string | null;
}

export interface VolumeInfo {
  letter: string;
  label: string | null;
  fileSystem: string | null;
  sizeBytes: number;
  freeBytes: number;
  system: boolean;
}

export interface SecurityInfo {
  defenderRealtime: boolean | null;
  defenderSignatureAgeDays: number | null;
  antivirus: [string, boolean][];
  firewall: [string, boolean][];
}

export interface Diagnosis {
  readAtMs: number;
  computer: string;
  model: string | null;
  domain: string | null;
  os: string;
  osBuild: string | null;
  architecture: string | null;
  cpuName: string | null;
  cpuCores: number | null;
  cpuThreads: number | null;
  cpuMhz: number | null;
  ramTotalBytes: number | null;
  ramFreeBytes: number | null;
  disks: DiskInfo[];
  systemDiskKind: string | null;
  volumes: VolumeInfo[];
  topCpu: ProcessUse[];
  topMemory: ProcessUse[];
  processes: number | null;
  backgroundCount: number | null;
  backgroundTop: ProcessUse[];
  servicesRunning: number | null;
  servicesTotal: number | null;
  autoServicesStopped: string[];
  startupEnabled: number | null;
  startupHeavy: string[];
  rebootPending: string[];
  imageHealth: string | null;
  security: SecurityInfo;
  powerPlan: string | null;
  powerPlanGuid: string | null;
  highPerformanceAvailable: boolean;
  hasBattery: boolean;
  uptimeSeconds: number | null;
  elevated: boolean;
  assessment: Assessment;
}

const RATINGS: readonly Rating[] = ["excelente", "bom", "atencao", "critico"];
const LEVELS: readonly FindingLevel[] = ["ok", "atencao", "critico"];

const proc = (v: unknown): ProcessUse => {
  const o = obj(v);
  return { name: str(o.name), pid: optUint(o.pid), cpuPercent: optNum(o.cpuPercent), memoryBytes: optUint(o.memoryBytes) };
};
const pair = (v: unknown): [string, boolean] => (Array.isArray(v) && v.length === 2 ? [str(v[0]), bool(v[1])] : fail());
const optBool = (v: unknown): boolean | null => (v === null || v === undefined ? null : bool(v));

export const parseDiagnosis = guard((v): Diagnosis => {
  const o = obj(v);
  const a = obj(o.assessment);
  const s = obj(o.security);
  const score = uint(a.score);
  if (score > 100) fail();
  return {
    readAtMs: uint(o.readAtMs),
    computer: str(o.computer),
    model: optStr(o.model),
    domain: optStr(o.domain),
    os: str(o.os),
    osBuild: optStr(o.osBuild),
    architecture: optStr(o.architecture),
    cpuName: optStr(o.cpuName),
    cpuCores: optUint(o.cpuCores),
    cpuThreads: optUint(o.cpuThreads),
    cpuMhz: optUint(o.cpuMhz),
    ramTotalBytes: optUint(o.ramTotalBytes),
    ramFreeBytes: optUint(o.ramFreeBytes),
    disks: arr(o.disks, (x) => {
      const d = obj(x);
      return { model: str(d.model), kind: str(d.kind), sizeBytes: optUint(d.sizeBytes), health: optStr(d.health) };
    }),
    systemDiskKind: optStr(o.systemDiskKind),
    volumes: arr(o.volumes, (x) => {
      const d = obj(x);
      return { letter: str(d.letter), label: optStr(d.label), fileSystem: optStr(d.fileSystem), sizeBytes: uint(d.sizeBytes), freeBytes: uint(d.freeBytes), system: bool(d.system) };
    }),
    topCpu: arr(o.topCpu, proc),
    topMemory: arr(o.topMemory, proc),
    processes: optUint(o.processes),
    backgroundCount: optUint(o.backgroundCount),
    backgroundTop: arr(o.backgroundTop, proc),
    servicesRunning: optUint(o.servicesRunning),
    servicesTotal: optUint(o.servicesTotal),
    autoServicesStopped: arr(o.autoServicesStopped, str),
    startupEnabled: optUint(o.startupEnabled),
    startupHeavy: arr(o.startupHeavy, str),
    rebootPending: arr(o.rebootPending, str),
    imageHealth: optStr(o.imageHealth),
    security: { defenderRealtime: optBool(s.defenderRealtime), defenderSignatureAgeDays: optUint(s.defenderSignatureAgeDays), antivirus: arr(s.antivirus, pair), firewall: arr(s.firewall, pair) },
    powerPlan: optStr(o.powerPlan),
    powerPlanGuid: optStr(o.powerPlanGuid),
    highPerformanceAvailable: bool(o.highPerformanceAvailable),
    hasBattery: bool(o.hasBattery),
    uptimeSeconds: optUint(o.uptimeSeconds),
    elevated: bool(o.elevated),
    assessment: {
      score,
      rating: oneOf(a.rating, RATINGS),
      label: str(a.label),
      findings: arr(a.findings, (x) => {
        const f = obj(x);
        return { level: oneOf(f.level, LEVELS), area: str(f.area), message: str(f.message), recommendation: optStr(f.recommendation), tool: optStr(f.tool) };
      }),
    },
  };
});

export interface PendingUpdates {
  count: number | null;
  titles: string[];
  note: string | null;
}

export const parsePendingUpdates = guard((v): PendingUpdates => {
  const o = obj(v);
  return { count: optUint(o.count), titles: arr(o.titles, str), note: optStr(o.note) };
});

export const runDiagnosis = () => call("perf_diagnose", undefined, parseDiagnosis, "o diagnóstico");
export const readPendingUpdates = () => call("perf_pending_updates", undefined, parsePendingUpdates, "a lista de atualizações");

/* ---------- C2/C3 Otimização ---------- */

export type StepStatus = "ok" | "aviso" | "ignorado" | "erro" | "cancelado";
export type Profile = "equilibrado" | "alto-desempenho" | "personalizado";

export interface StepResult {
  id: string;
  label: string;
  status: StepStatus;
  message: string;
  freedBytes: number;
  details: string[];
}

export interface OptimizeResult {
  profile: string;
  startedAtMs: number;
  finishedAtMs: number;
  cancelled: boolean;
  freedBytes: number;
  steps: StepResult[];
}

const STEP_STATUSES: readonly StepStatus[] = ["ok", "aviso", "ignorado", "erro", "cancelado"];

export const parseOptimizeResult = guard((v): OptimizeResult => {
  const o = obj(v);
  return {
    profile: str(o.profile),
    startedAtMs: uint(o.startedAtMs),
    finishedAtMs: uint(o.finishedAtMs),
    cancelled: bool(o.cancelled),
    freedBytes: uint(o.freedBytes),
    steps: arr(o.steps, (x) => {
      const s = obj(x);
      return { id: str(s.id), label: str(s.label), status: oneOf(s.status, STEP_STATUSES), message: str(s.message), freedBytes: uint(s.freedBytes), details: arr(s.details, str) };
    }),
  };
});

export const runOptimize = (profile: Profile, steps: string[], authorizeRecycle: boolean) =>
  call("perf_optimize", { profile, steps, authorizeRecycle }, parseOptimizeResult, "o resultado da otimização");
export const cancelOptimize = () => fire("perf_optimize_cancel");

export interface Progress {
  percent: number;
  stage: string;
}

export const PROGRESS_EVENT = "desempenho:progresso";

/** Escuta o progresso da otimização. Devolve a função que para de escutar. */
export async function listenProgress(onProgress: (p: Progress) => void): Promise<() => void> {
  if (detectRuntime() !== "tauri") return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen<unknown>(PROGRESS_EVENT, (e) => {
    const p = guard((v): Progress => {
      const o = obj(v);
      return { percent: Math.min(100, uint(o.percent)), stage: str(o.stage) };
    })(e.payload);
    if (p) onProgress(p);
  });
}

/* ---------- C4 Limpeza e armazenamento ---------- */

export type CategoryStatus = "ok" | "missing" | "denied" | "partial";
export type CleanStatus = "ok" | "missing" | "admin-required" | "service-error" | "cancelled";

export interface CategorySize {
  id: string;
  status: CategoryStatus;
  bytes: number;
  files: number;
  unreadable: number;
}

export type FailReason = "in-use" | "denied" | "other";

/** Arquivo que ficou (amostra; caminho relativo à pasta da categoria). */
export interface FailedFile {
  path: string;
  reason: FailReason;
}

export interface CategoryResult {
  id: string;
  status: CleanStatus;
  freedBytes: number;
  removedFiles: number;
  failedFiles: number;
  failedSamples: FailedFile[];
}

export interface CleanupResult {
  finishedAtMs: number;
  cancelled: boolean;
  categories: CategoryResult[];
}

const unique = <T extends { id: string }>(list: T[]) => (new Set(list.map((x) => x.id)).size === list.length ? list : fail());

export const parseAnalysis = (known: readonly string[]) =>
  guard((v): CategorySize[] => {
    const o = obj(v);
    uint(o.readAtMs);
    return unique(
      arr(o.categories, (x) => {
        const c = obj(x);
        return { id: oneOf(c.id, known), status: oneOf(c.status, ["ok", "missing", "denied", "partial"] as const), bytes: uint(c.bytes), files: uint(c.files), unreadable: uint(c.unreadable) };
      }),
    );
  });

export const parseCleanup = (known: readonly string[]) =>
  guard((v): CleanupResult => {
    const o = obj(v);
    return {
      finishedAtMs: uint(o.finishedAtMs),
      cancelled: bool(o.cancelled),
      categories: unique(
        arr(o.categories, (x) => {
          const c = obj(x);
          const failedFiles = uint(c.failedFiles);
          const failedSamples = arr(c.failedSamples, (f) => {
            const s = obj(f);
            return { path: str(s.path), reason: oneOf(s.reason, ["in-use", "denied", "other"] as const) };
          });
          // Mais amostras do que falhas contadas = resposta incoerente.
          if (failedSamples.length > failedFiles) fail();
          return {
            id: oneOf(c.id, known),
            status: oneOf(c.status, ["ok", "missing", "admin-required", "service-error", "cancelled"] as const),
            freedBytes: uint(c.freedBytes),
            removedFiles: uint(c.removedFiles),
            failedFiles,
            failedSamples,
          };
        }),
      ),
    };
  });

export const analyzeCleanup = (ids: readonly string[]) => call("analyze_cleanup", { ids }, parseAnalysis(ids), "a análise da limpeza");
export const runCleanup = (ids: readonly string[]) => call("run_cleanup", { ids }, parseCleanup(ids), "o resultado da limpeza");
export const cancelCleanup = () => fire("cancel_cleanup");

export type MediaKind = "ssd" | "hdd" | "unknown";
export type DriveAction = "trim" | "defrag" | "none";

export interface DriveOptimization {
  drive: string;
  media: MediaKind;
  fileSystem: string | null;
  action: DriveAction;
  done: boolean | null;
  error: string | null;
}

/** Ação incoerente com o tipo de mídia (desfragmentar SSD, TRIM em HD) descarta a leitura inteira. */
export const parseDrives = guard((v): DriveOptimization[] => {
  const rows = arr(v, (x) => {
    const r = obj(x);
    const drive = str(r.drive);
    if (!/^[A-Z]:$/.test(drive)) fail();
    const media = oneOf(r.media, ["ssd", "hdd", "unknown"] as const);
    const action = oneOf(r.action, ["trim", "defrag", "none"] as const);
    if ((action === "trim" && media !== "ssd") || (action === "defrag" && media !== "hdd")) fail();
    return { drive, media, fileSystem: optStr(r.fileSystem), action, done: optBool(r.done), error: optStr(r.error) };
  });
  return new Set(rows.map((r) => r.drive)).size === rows.length ? rows : fail();
});

export const listDrives = () => call("list_optimization", undefined, parseDrives, "a leitura das unidades");
export const optimizeDrives = (drives: string[]) => call("run_optimization", { drives }, parseDrives, "o resultado da otimização das unidades");

/* ---------- C5 Inicialização ---------- */

export type Impact = "alto" | "medio" | "baixo" | "nenhum";

export interface StartupEntry {
  id: string;
  source: string;
  sourceLabel: string;
  scope: "user" | "machine";
  name: string;
  command: string;
  path: string | null;
  exists: boolean;
  enabled: boolean;
  company: string | null;
  description: string | null;
  product: string | null;
  version: string | null;
  sizeBytes: number | null;
  signer: string | null;
  signed: boolean;
  protected: boolean;
  protectReason: string | null;
  impact: Impact;
  recommendation: string | null;
}

const SOURCES = ["hkcu-run", "hklm-run", "hklm-run32", "user-folder", "common-folder"] as const;

export const parseStartup = guard((v): StartupEntry[] =>
  unique(
    arr(v, (x) => {
      const e = obj(x);
      const source = oneOf(e.source, SOURCES);
      const id = str(e.id);
      if (!id.startsWith(`${source}|`)) fail();
      return {
        id,
        source,
        sourceLabel: str(e.sourceLabel),
        scope: oneOf(e.scope, ["user", "machine"] as const),
        name: str(e.name),
        command: str(e.command),
        path: optStr(e.path),
        exists: bool(e.exists),
        enabled: bool(e.enabled),
        company: optStr(e.company),
        description: optStr(e.description),
        product: optStr(e.product),
        version: optStr(e.version),
        sizeBytes: optUint(e.sizeBytes),
        signer: optStr(e.signer),
        signed: bool(e.signed),
        protected: bool(e.protected),
        protectReason: optStr(e.protectReason),
        impact: oneOf(e.impact, ["alto", "medio", "baixo", "nenhum"] as const),
        recommendation: optStr(e.recommendation),
      };
    }),
  ),
);

export const listStartup = () => call("perf_startup_list", undefined, parseStartup, "a lista de inicialização");
export const setStartup = (id: string, enabled: boolean) => call("perf_startup_set", { id, enabled }, parseStartup, "a lista de inicialização");
export const openStartupLocation = (id: string) => call("perf_startup_open", { id }, guard(str), "o caminho aberto");

/* ---------- C6 Serviços ---------- */

export type ServiceCategory = "essenciais" | "seguranca" | "rede" | "corporativos" | "opcionais" | "outros";
export type StartType = "auto" | "delayed-auto" | "demand" | "disabled" | "unknown";

export interface ServiceInfo {
  name: string;
  displayName: string;
  state: string;
  start: StartType;
  description: string | null;
  category: ServiceCategory;
  changeable: boolean;
  impact: string;
  recommendation: string;
}

export const SERVICE_CATEGORIES: readonly ServiceCategory[] = ["essenciais", "seguranca", "rede", "corporativos", "opcionais", "outros"];
const START_TYPES: readonly StartType[] = ["auto", "delayed-auto", "demand", "disabled", "unknown"];

export const parseServices = guard((v): ServiceInfo[] =>
  arr(v, (x) => {
    const s = obj(x);
    const category = oneOf(s.category, SERVICE_CATEGORIES);
    const changeable = bool(s.changeable);
    // Só os opcionais podem ser alterados: qualquer outro marcado como alterável é resposta incoerente.
    if (changeable && category !== "opcionais") fail();
    return {
      name: str(s.name),
      displayName: str(s.displayName),
      state: str(s.state),
      start: oneOf(s.start, START_TYPES),
      description: optStr(s.description),
      category,
      changeable,
      impact: str(s.impact),
      recommendation: str(s.recommendation),
    };
  }),
);

export const listServices = () => call("perf_services_list", undefined, parseServices, "a lista de serviços");
export const setServiceStart = (name: string, start: Exclude<StartType, "unknown">) => call("perf_service_set", { name, start }, parseServices, "a lista de serviços");

/* ---------- C7 Rede ---------- */

export type NetTool = "ipconfig" | "flushdns" | "ping" | "tracert" | "pathping" | "nslookup" | "testnet";
export const NET_TOOLS: readonly NetTool[] = ["ipconfig", "flushdns", "ping", "tracert", "pathping", "nslookup", "testnet"];

export interface ToolResult {
  tool: NetTool;
  target: string | null;
  ok: boolean;
  cancelled: boolean;
  output: string;
  durationMs: number;
}

export const parseToolResult = guard((v): ToolResult => {
  const o = obj(v);
  return { tool: oneOf(o.tool, NET_TOOLS), target: optStr(o.target), ok: bool(o.ok), cancelled: bool(o.cancelled), output: str(o.output), durationMs: uint(o.durationMs) };
});

export type Verdict = "boa" | "regular" | "ruim" | "sem-resposta";

export interface QualityResult {
  label: string;
  target: string;
  sent: number;
  received: number;
  lossPercent: number;
  minMs: number | null;
  avgMs: number | null;
  maxMs: number | null;
  jitterMs: number | null;
  verdict: Verdict;
}

export interface DnsResult {
  name: string;
  ok: boolean;
  ms: number | null;
  addresses: string[];
}

export interface QualityReport {
  results: QualityResult[];
  dns: DnsResult[];
}

export const parseQuality = guard((v): QualityReport => {
  const o = obj(v);
  return {
    results: arr(o.results, (x) => {
      const r = obj(x);
      const sent = uint(r.sent);
      const received = uint(r.received);
      if (received > sent) fail();
      return {
        label: str(r.label),
        target: str(r.target),
        sent,
        received,
        lossPercent: pct(r.lossPercent) ?? fail(),
        minMs: optUint(r.minMs),
        avgMs: optUint(r.avgMs),
        maxMs: optUint(r.maxMs),
        jitterMs: optUint(r.jitterMs),
        verdict: oneOf(r.verdict, ["boa", "regular", "ruim", "sem-resposta"] as const),
      };
    }),
    dns: arr(o.dns, (x) => {
      const d = obj(x);
      return { name: str(d.name), ok: bool(d.ok), ms: optUint(d.ms), addresses: arr(d.addresses, str) };
    }),
  };
});

/** Mesmo critério do backend: IPv4 válido ou nome de host (sem espaços, aspas ou opções). */
export function validTarget(t: string): boolean {
  const s = t.trim();
  if (!s || s.length > 253 || s.startsWith("-")) return false;
  if (/^[\d.]+$/.test(s)) {
    const parts = s.split(".");
    return parts.length === 4 && parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255);
  }
  return /^[A-Za-z0-9][A-Za-z0-9-]{0,62}(\.[A-Za-z0-9][A-Za-z0-9-]{0,62})*$/.test(s);
}

export const runNetTool = (tool: NetTool, target: string | null) => call("perf_net_tool", { tool, target }, parseToolResult, "o resultado da ferramenta");
export const cancelNetTool = () => fire("perf_net_cancel");
export const testQuality = () => call("perf_net_quality", undefined, parseQuality, "o teste de conexão");

/* ---------- C9 Histórico e restauração ---------- */

export interface Change {
  id: string;
  atMs: number;
  atText: string;
  kind: string;
  target: string;
  label: string;
  before: string | null;
  after: string | null;
  revertable: boolean;
  reverted: boolean;
  backupFile: string | null;
}

export const parseHistory = guard((v): Change[] =>
  unique(
    arr(v, (x) => {
      const c = obj(x);
      return {
        id: str(c.id),
        atMs: uint(c.atMs),
        atText: str(c.atText),
        kind: str(c.kind),
        target: str(c.target),
        label: str(c.label),
        before: optStr(c.before),
        after: optStr(c.after),
        revertable: bool(c.revertable),
        reverted: bool(c.reverted),
        backupFile: optStr(c.backupFile),
      };
    }),
  ),
);

export interface RestorePointResult {
  status: "created" | "skipped" | "unavailable";
  message: string;
}

export interface RestorePointInfo {
  sequence: number;
  description: string;
  created: string;
}

export const readHistory = () => call("perf_history", undefined, parseHistory, "o histórico");
export const revertChanges = (ids: string[]) => call("perf_history_revert", { ids }, parseHistory, "o histórico");
export const createRestorePoint = () =>
  call(
    "perf_restore_point",
    undefined,
    guard((v): RestorePointResult => {
      const o = obj(v);
      return { status: oneOf(o.status, ["created", "skipped", "unavailable"] as const), message: str(o.message) };
    }),
    "o resultado do ponto de restauração",
  );
export const listRestorePoints = () =>
  call(
    "perf_restore_points",
    undefined,
    guard((v): RestorePointInfo[] =>
      arr(v, (x) => {
        const p = obj(x);
        return { sequence: uint(p.sequence), description: str(p.description), created: str(p.created) };
      }),
    ),
    "a lista de pontos de restauração",
  );
export const openSystemRestore = () => call("perf_open_system_restore", undefined, () => true, "a abertura da Restauração do Sistema");

/* ---------- C8 Relatório ---------- */

export interface SavedReport {
  txtPath: string;
  htmlPath: string;
}

export const saveReport = (destination: string, computer: string, txt: string, html: string) =>
  call(
    "perf_save_report",
    { destination, computer, txt, html },
    guard((v): SavedReport => {
      const o = obj(v);
      return { txtPath: str(o.txtPath), htmlPath: str(o.htmlPath) };
    }),
    "o resultado do relatório",
  );
export const openReport = (path: string) => call("perf_open_report", { path }, () => true, "a abertura do relatório");
