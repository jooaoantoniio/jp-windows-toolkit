/**
 * Painel "Computador" da barra lateral: Windows, processador, RAM e disco principal com o percentual usado.
 * Só lógica pura, a partir das MESMAS leituras do resumo da máquina (nenhuma leitura nova, nenhum valor inventado):
 * o que o Windows não informou aparece como indisponível.
 */
import { formatBytes } from "../lib/format";
import type { SystemSnapshot } from "../services/system/types";
import { windowsChip, type ChipTone, type Source, type SummarySources } from "./chips";

export type InfoView =
  | { state: "loading" }
  | { state: "unavailable"; reason?: string }
  | { state: "ready"; value: string; hint?: string };

export interface DiskUsage {
  /** 0–100, arredondado. */
  percent: number;
  tone: ChipTone;
  text: string;
}

export interface ComputerView {
  windows: InfoView;
  cpu: InfoView;
  ram: InfoView;
  disk: InfoView;
  /** Uso do volume do Windows; `null` enquanto carrega ou quando não foi lido. */
  usage: DiskUsage | null;
}

const LOADING: InfoView = { state: "loading" };

/** "Intel(R) Core(TM) i5-10400 CPU @ 2.90GHz" → "Intel Core i5-10400". Nome completo fica na dica. */
export function shortCpuName(name: string): string {
  const short = name
    .replace(/\((R|TM|C)\)/gi, "")
    .replace(/®|™/g, "")
    .replace(/@.*$/, "")
    .replace(/\b(CPU|Processor)\b/gi, "")
    .replace(/\b\d+-Core\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return short || name.trim();
}

/** Volume do Windows: o marcado como do sistema; sem a marca, o "C:\". */
function systemVolume(snap: SystemSnapshot) {
  if (snap.volumes.status !== "available") return null;
  const vols = snap.volumes.value;
  return vols.find((v) => v.isSystem) ?? vols.find((v) => /^c:/i.test(v.mountPoint)) ?? null;
}

/** Tipo do disco interno (SSD/HDD/NVMe), quando o Windows informa. */
function mainDiskType(snap: SystemSnapshot): string | null {
  if (snap.disks.status !== "available") return null;
  return snap.disks.value.find((d) => d.mediaType !== "Desconhecido" && d.busType !== "USB")?.mediaType ?? null;
}

export function diskUsageTone(percent: number): ChipTone {
  return percent >= 90 ? "bad" : percent >= 80 ? "warn" : "ok";
}

export function buildComputer(sources: Pick<SummarySources, "snapshot">): ComputerView {
  const src: Source<SystemSnapshot> = sources.snapshot;
  if (src.status === "loading") return { windows: LOADING, cpu: LOADING, ram: LOADING, disk: LOADING, usage: null };
  if (src.status === "unavailable") {
    const off: InfoView = { state: "unavailable", reason: src.reason };
    return { windows: off, cpu: off, ram: off, disk: off, usage: null };
  }
  const snap = src.data;

  const w = windowsChip(src);
  const windows: InfoView = w.state === "ready" ? { state: "ready", value: w.value, hint: w.hint } : { state: "unavailable", reason: w.state === "unavailable" ? w.reason : undefined };

  const cpu: InfoView =
    snap.cpu.status === "available"
      ? { state: "ready", value: shortCpuName(snap.cpu.value.name), hint: snap.cpu.value.name }
      : { state: "unavailable", reason: snap.cpu.reason };

  const ram: InfoView =
    snap.memory.status === "available" && snap.memory.value.totalBytes > 0
      ? { state: "ready", value: formatBytes(snap.memory.value.totalBytes, 0) }
      : { state: "unavailable", reason: snap.memory.status === "available" ? undefined : snap.memory.reason };

  const vol = systemVolume(snap);
  const type = mainDiskType(snap);
  let disk: InfoView;
  let usage: DiskUsage | null = null;
  if (vol && vol.totalBytes > 0) {
    const drive = vol.mountPoint.replace(/\\$/, "");
    disk = { state: "ready", value: [drive, type, formatBytes(vol.totalBytes, 0)].filter(Boolean).join(" · "), hint: vol.label ?? undefined };
    const used = Math.min(100, Math.max(0, Math.round(((vol.totalBytes - vol.freeBytes) / vol.totalBytes) * 100)));
    usage = { percent: used, tone: diskUsageTone(used), text: `${used}% usado · ${formatBytes(vol.freeBytes)} livres` };
  } else {
    disk = { state: "unavailable", reason: snap.volumes.status === "available" ? "O Windows não informou o volume do sistema." : snap.volumes.reason };
  }

  return { windows, cpu, ram, disk, usage };
}
