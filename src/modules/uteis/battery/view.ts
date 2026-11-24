/**
 * D6 — regras puras da tela: faixa de saúde da bateria e texto do resumo. A saúde só é calculada com a capacidade
 * de projeto e a capacidade atual REAIS (`batteryHealth`); sem elas, nada é estimado.
 */
import type { BadgeKind } from "../../../core/components/feature/Badge";
import { batteryHealth } from "../../../core/lib/battery";
import { formatPercent } from "../../../core/lib/format";
import type { BatteryReport } from "./api";

export interface HealthBand {
  label: string;
  kind: BadgeKind;
  advice: string;
}

/** Faixas de referência (não são norma): 80% ou mais, 60% a 80% e menos de 60% da capacidade de projeto. */
export function healthBand(ratio: number): HealthBand {
  if (ratio >= 0.8) return { label: "Boa", kind: "ok", advice: "A bateria mantém boa parte da capacidade original." };
  if (ratio >= 0.6) return { label: "Desgaste moderado", kind: "warn", advice: "A autonomia já caiu de forma perceptível; vale avisar o cliente." };
  return { label: "Desgaste alto", kind: "error", advice: "A bateria retém pouca carga: considere recomendar a troca." };
}

export const mWhText = (v: number | null): string => (v === null ? "Não informado" : `${v.toLocaleString("pt-BR")} mWh`);

/** Ciclos: o Windows costuma informar 0 quando o fabricante não reporta; o texto deixa isso claro. */
export function cyclesText(v: number | null): string {
  if (v === null) return "Não informado";
  return v === 0 ? "0 (o fabricante pode não informar os ciclos)" : v.toLocaleString("pt-BR");
}

/** Resumo em texto para copiar. Só dados do relatório; nada é inventado. */
export function buildBatterySummary(r: BatteryReport): string {
  const lines = [`Bateria${r.computer ? ` — ${r.computer}` : ""}`, `Gerado em ${new Date(r.readAtMs).toLocaleString("pt-BR")}`, ""];
  for (const b of r.batteries) {
    const h = batteryHealth(b.designMWh, b.fullChargeMWh);
    lines.push(`${b.id}${b.manufacturer ? ` (${b.manufacturer}${b.chemistry ? `, ${b.chemistry}` : ""})` : ""}`);
    lines.push(`  Capacidade de projeto: ${mWhText(b.designMWh)}`);
    lines.push(`  Capacidade total atual: ${mWhText(b.fullChargeMWh)}`);
    lines.push(`  Saúde: ${h ? `${formatPercent(h.ratio)} (${healthBand(h.ratio).label})` : "não calculada"}`);
    lines.push(`  Desgaste: ${h ? formatPercent(h.wear) : "não calculado"}`);
    lines.push(`  Ciclos: ${cyclesText(b.cycleCount)}`);
    lines.push("");
  }
  lines.push(`Relatório HTML oficial do Windows: ${r.htmlPath}`);
  return lines.join("\n") + "\n";
}
