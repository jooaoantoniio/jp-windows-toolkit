/**
 * Faixa de resumo da máquina: converte as leituras que o app já faz (Diagnóstico, Saúde do HD, Licença,
 * BitLocker) em "chips". Só lógica pura, sem interface. Nunca lê nem exibe chave de produto ou chave de
 * recuperação (esses dados nem existem nos tipos usados aqui).
 */
import type { BitlockerReport } from "../services/bitlocker/types";
import { assessDisk, HEALTH_STATUS } from "../services/health/assess";
import type { DiskHealthReport } from "../services/health/types";
import { formatGiB } from "../lib/format";
import type { LicenseInfo } from "../services/license/types";
import type { SystemSnapshot } from "../services/system/types";

/** ok = verde, warn = amarelo (atenção), bad = vermelho (problema), neutral = sem juízo. */
export type ChipTone = "ok" | "warn" | "bad" | "neutral";

export type ChipId = "windows" | "cpu" | "ram" | "disco" | "ativacao" | "bitlocker";

export type ChipView =
  | { id: ChipId; label: string; state: "loading" }
  | { id: ChipId; label: string; state: "unavailable"; reason?: string }
  | { id: ChipId; label: string; state: "ready"; value: string; tone: ChipTone; hint?: string };

export const CHIP_LABELS: Record<ChipId, string> = {
  windows: "Windows",
  cpu: "CPU",
  ram: "RAM",
  disco: "Disco",
  ativacao: "Ativação",
  bitlocker: "BitLocker",
};

/** Estado de uma fonte de dados: ainda carregando, lida ou indisponível (com o motivo). */
export type Source<T> = { status: "loading" } | { status: "ok"; data: T } | { status: "unavailable"; reason: string };

export interface SummarySources {
  snapshot: Source<SystemSnapshot>;
  health: Source<DiskHealthReport>;
  license: Source<LicenseInfo>;
  bitlocker: Source<BitlockerReport>;
}

const loading = (id: ChipId): ChipView => ({ id, label: CHIP_LABELS[id], state: "loading" });
const unavailable = (id: ChipId, reason?: string): ChipView => ({ id, label: CHIP_LABELS[id], state: "unavailable", reason });
const ready = (id: ChipId, value: string, tone: ChipTone, hint?: string): ChipView => ({ id, label: CHIP_LABELS[id], state: "ready", value, tone, hint });

export function windowsChip(src: Source<SystemSnapshot>): ChipView {
  if (src.status === "loading") return loading("windows");
  if (src.status === "unavailable") return unavailable("windows", src.reason);
  const r = src.data.windows;
  if (r.status !== "available") return unavailable("windows", r.reason);
  const w = r.value;
  const parts = [w.productName, w.displayVersion].filter((p): p is string => Boolean(p));
  return ready("windows", parts.join(" · "), "neutral", w.build ? `Compilação ${w.build}` : undefined);
}

export function cpuChip(src: Source<SystemSnapshot>): ChipView {
  if (src.status === "loading") return loading("cpu");
  if (src.status === "unavailable") return unavailable("cpu", src.reason);
  const r = src.data.cpu;
  return r.status === "available" ? ready("cpu", r.value.name, "neutral") : unavailable("cpu", r.reason);
}

export function ramChip(src: Source<SystemSnapshot>): ChipView {
  if (src.status === "loading") return loading("ram");
  if (src.status === "unavailable") return unavailable("ram", src.reason);
  const r = src.data.memory;
  return r.status === "available" ? ready("ram", formatGiB(r.value.totalBytes), "neutral") : unavailable("ram", r.reason);
}

/**
 * Disco principal: o primeiro não removível da leitura de saúde. Mostra "tipo · saúde %" quando o disco
 * informa a vida útil (NVMe); sem esse número, mostra o veredito em texto em vez de inventar um percentual.
 */
export function diskChip(snap: Source<SystemSnapshot>, health: Source<DiskHealthReport>): ChipView {
  const id = "disco";
  if (health.status === "loading") return loading(id);

  const snapDisks = snap.status === "ok" && snap.data.disks.status === "available" ? snap.data.disks.value : null;
  const snapType = snapDisks?.find((d) => d.mediaType !== "Desconhecido" && d.busType !== "USB")?.mediaType ?? null;

  if (health.status === "ok") {
    const d = health.data.disks.find((x) => x.removable !== true) ?? health.data.disks[0];
    if (d) {
      const type = d.mediaType !== "Desconhecido" ? d.mediaType : (snapType ?? "Tipo desconhecido");
      const a = assessDisk(d);
      const info = HEALTH_STATUS[a.status];
      const used = d.smart.metrics.percentageUsed;
      const tone: ChipTone = a.status === "sem-alerta" ? "ok" : a.status === "critico" ? "bad" : "warn";
      const value = d.smart.status === "available" && used !== null ? `${type} · ${Math.max(0, 100 - used)}%` : `${type} · ${info.label}`;
      return ready(id, value, tone, a.reasons.join(" ") || info.detail);
    }
  }
  const reason = health.status === "unavailable" ? health.reason : undefined;
  if (snapType) return ready(id, `${snapType} · saúde indisponível`, "warn", reason);
  return unavailable(id, reason);
}

export function activationChip(src: Source<LicenseInfo>): ChipView {
  const id = "ativacao";
  if (src.status === "loading") return loading(id);
  if (src.status === "unavailable") return unavailable(id, src.reason);
  switch (src.data.status) {
    case "licensed":
      return ready(id, "Ativado", "ok");
    case "unlicensed":
      return ready(id, "Não ativado", "bad");
    case "grace":
      return ready(id, "Período de carência", "warn");
    case "notification":
      return ready(id, "Aviso de ativação", "warn");
    default:
      return ready(id, "Status desconhecido", "warn");
  }
}

/**
 * Ligado = amarelo (atenção): a chave de recuperação precisa ser salva ANTES de formatar.
 * Desligado = verde. A chave em si nunca é lida nem exibida.
 */
export function bitlockerChip(src: Source<BitlockerReport>): ChipView {
  const id = "bitlocker";
  if (src.status === "loading") return loading(id);
  if (src.status === "unavailable") return unavailable(id, src.reason);
  const vols = src.data.volumes;
  const on = vols.filter((v) => v.protection === "on");
  if (on.length > 0) return ready(id, "Ligado", "warn", `Unidades protegidas: ${on.map((v) => v.drive).join(", ")}. Salve a chave de recuperação antes de formatar.`);
  if (vols.length > 0 && vols.every((v) => v.protection === "off")) return ready(id, "Desligado", "ok");
  return unavailable(id, "O Windows não informou o estado de proteção das unidades.");
}

export function buildChips(s: SummarySources): ChipView[] {
  return [windowsChip(s.snapshot), cpuChip(s.snapshot), ramChip(s.snapshot), diskChip(s.snapshot, s.health), activationChip(s.license), bitlockerChip(s.bitlocker)];
}
