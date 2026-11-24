/**
 * C5 — regras puras da tela "Buscar Drivers": separa os dispositivos de Rede, Vídeo e Áudio do
 * inventário do B2, avalia o estado do driver de cada um e reconhece o fabricante do chip.
 * Nada aqui acessa o sistema; a leitura vem de `listDevices` (somente leitura).
 */
import type { BadgeKind } from "../../../core/components/feature/Badge";
import { DRIVER_VENDORS, type DriverVendor } from "../data/driverSources";
import type { DeviceInfo } from "../../../core/services/devices/types";

export type DriverCategoryId = "rede" | "video" | "audio";

export const DRIVER_CATEGORIES: { id: DriverCategoryId; label: string; classId: string; note?: string }[] = [
  { id: "rede", label: "Rede", classId: "Net", note: "Instale primeiro: sem rede não há download." },
  { id: "video", label: "Vídeo", classId: "Display" },
  { id: "audio", label: "Áudio", classId: "MEDIA" },
];

/** Dispositivos de software (sem hardware real): adaptadores virtuais, VPN, Hyper-V etc. */
const VIRTUAL_PREFIXES = ["ROOT\\", "SWD\\", "UMB\\", "VMBUS\\"];

export const isPhysical = (d: DeviceInfo): boolean => {
  const first = (d.hardwareIds[0] ?? d.instanceId).toUpperCase();
  return !VIRTUAL_PREFIXES.some((p) => first.startsWith(p) || d.instanceId.toUpperCase().startsWith(p));
};

export type DriverState = "missing" | "problem" | "generic" | "disabled" | "unknown" | "ok";

export interface DriverAssessment {
  state: DriverState;
  label: string;
  kind: BadgeKind;
  /** O que fazer a seguir. */
  advice: string;
  /** Exige atenção (é o que o técnico procura nesta tela). */
  attention: boolean;
}

const META: Record<DriverState, Omit<DriverAssessment, "state">> = {
  missing: { label: "Sem driver", kind: "error", advice: "O Windows não encontrou o driver deste dispositivo (código 28). Procure o driver nas fontes abaixo.", attention: true },
  problem: { label: "Com problema", kind: "error", advice: "O Windows informa um problema com este dispositivo. Reinstalar ou atualizar o driver costuma resolver.", attention: true },
  generic: { label: "Driver básico do Windows", kind: "warn", advice: "Está usando o driver genérico da Microsoft: funciona, mas sem desempenho e recursos completos. Instale o driver do fabricante.", attention: true },
  disabled: { label: "Desativado", kind: "warn", advice: "O dispositivo está desativado. Ative-o no Gerenciador de Dispositivos antes de procurar um driver.", attention: true },
  unknown: { label: "Não identificado", kind: "pending", advice: "O Windows não informou o estado deste dispositivo.", attention: true },
  ok: { label: "Driver instalado", kind: "ok", advice: "Sem problemas informados pelo Windows.", attention: false },
};

const isMicrosoft = (v: string | null) => /microsoft/i.test(v ?? "");

/** Estado do driver. Driver "genérico" só é apontado em Vídeo, onde o da Microsoft limita a placa. */
export function assessDriver(d: DeviceInfo, category: DriverCategoryId): DriverAssessment {
  let state: DriverState;
  if (d.status === "problem") state = d.problemCode === 28 ? "missing" : "problem";
  else if (d.status === "disabled") state = "disabled";
  else if (d.status === "unknown") state = "unknown";
  else if (category === "video" && isMicrosoft(d.driverProvider)) state = "generic";
  else state = "ok";
  return { state, ...META[state] };
}

/** Fabricante do chip pelo código PCI (PCI\VEN_xxxx) ou USB, quando está na lista fixa. */
export function chipVendor(d: DeviceInfo): DriverVendor | null {
  for (const id of d.hardwareIds) {
    const m = /^(?:PCI|USB)\\VEN_([0-9A-F]{4})/i.exec(id);
    const found = m && DRIVER_VENDORS.find((v) => v.kind === "chip" && v.pciVendor === m[1].toUpperCase());
    if (found) return found;
  }
  return null;
}

export interface CategoryGroup {
  id: DriverCategoryId;
  label: string;
  note?: string;
  devices: { device: DeviceInfo; assessment: DriverAssessment; vendor: DriverVendor | null }[];
  attention: number;
}

/** Dispositivos físicos, presentes e visíveis de cada categoria; os que exigem atenção vêm primeiro. */
export function groupDevices(devices: DeviceInfo[]): CategoryGroup[] {
  return DRIVER_CATEGORIES.map((c) => {
    const rows = devices
      .filter((d) => d.classId?.toLowerCase() === c.classId.toLowerCase() && d.present && !d.hidden && isPhysical(d))
      .map((device) => ({ device, assessment: assessDriver(device, c.id), vendor: chipVendor(device) }))
      .sort((a, b) => Number(b.assessment.attention) - Number(a.assessment.attention) || a.device.name.localeCompare(b.device.name, "pt-BR"));
    return { id: c.id, label: c.label, note: c.note, devices: rows, attention: rows.filter((r) => r.assessment.attention).length };
  });
}

/** Fabricantes de chip encontrados nos dispositivos que exigem atenção (sem repetição). */
export function suggestedVendors(groups: CategoryGroup[]): DriverVendor[] {
  const out: DriverVendor[] = [];
  for (const g of groups)
    for (const r of g.devices)
      if (r.assessment.attention && r.vendor && !out.includes(r.vendor)) out.push(r.vendor);
  return out;
}

/** Ordem de busca recomendada. */
export const SOURCE_ORDER: { title: string; detail: string; tag: string; kind: BadgeKind }[] = [
  { title: "Windows Update", detail: "Configurações > Windows Update > Opções avançadas > Atualizações opcionais > Atualizações de driver.", tag: "Oficial", kind: "ok" },
  { title: "Fabricante do computador", detail: "Site de suporte da marca, pelo modelo ou número de série.", tag: "Oficial", kind: "ok" },
  { title: "Fabricante do chip", detail: "Intel, AMD, NVIDIA, Realtek: quando o fabricante do PC não oferece versão atual.", tag: "Fabricante", kind: "neutral" },
  { title: "3DP Chip", detail: "Ferramenta de terceiros para identificar hardware, já incluída no app (botão no topo da tela). Uso opcional; o app não baixa nem instala drivers.", tag: "Terceiros", kind: "warn" },
];

/** Resumo em texto para copiar. Só dados que o Windows informou; nada é inventado. */
export function buildDriverSummary(groups: CategoryGroup[], computer: string | null, readAtMs: number): string {
  const lines = [`Drivers de Rede, Vídeo e Áudio${computer ? ` — ${computer}` : ""}`, `Lido em ${new Date(readAtMs).toLocaleString("pt-BR")}`, ""];
  for (const g of groups) {
    lines.push(`${g.label}: ${g.devices.length} dispositivo(s), ${g.attention} exigem atenção`);
    if (g.devices.length === 0) lines.push("  (nenhum dispositivo físico encontrado)");
    for (const { device: d, assessment: a } of g.devices) {
      const info = [d.driverProvider, d.driverVersion, d.driverDate].filter(Boolean).join(" · ");
      lines.push(`  - ${d.name}: ${a.label}${info ? ` (${info})` : ""}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}
