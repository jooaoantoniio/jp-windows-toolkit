/**
 * Relatório do equipamento (TXT): resumo da máquina, status do checklist e lista de programas.
 * NUNCA inclui chave de produto nem chave de recuperação do BitLocker (os dados usados aqui não as têm).
 */
import { formatBytes } from "../../../core/lib/format";
import { formatInstallDate } from "../../../core/services/programs/inventory";
import type { ProgramInfo } from "../../../core/services/programs/types";
import type { ChipView } from "../../../core/summary/chips";
import type { ItemView } from "../../../core/checklist/store";

const STATUS_TEXT = { done: "Concluído", pending: "Pendente", na: "Não se aplica" } as const;

export interface ReportInput {
  chips: ChipView[];
  items: ItemView[];
  /** `null` = não foi possível ler a lista de programas. */
  programs: ProgramInfo[] | null;
  programsNote?: string;
  computer: string | null;
  generatedAt: Date;
}

const chipText = (c: ChipView): string => (c.state === "ready" ? c.value : c.state === "loading" ? "ainda carregando" : "indisponível");

export function buildEquipmentReport(r: ReportInput): string {
  const when = r.generatedAt.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const lines = ["JP Windows Toolkit — Relatório do equipamento", `${r.computer ? `Computador: ${r.computer} | ` : ""}Gerado em: ${when}`, "=".repeat(54), "", "RESUMO DA MÁQUINA"];
  for (const c of r.chips) lines.push(`- ${c.label}: ${chipText(c)}`);

  const done = r.items.filter((i) => i.status !== "pending").length;
  lines.push("", `CHECKLIST PRÉ-FORMATAÇÃO (${done} de ${r.items.length})`);
  for (const i of r.items) lines.push(`[${i.status === "pending" ? " " : "x"}] ${i.def.label} — ${STATUS_TEXT[i.status]}`);

  lines.push("", "PROGRAMAS INSTALADOS");
  if (r.programs === null) {
    lines.push(r.programsNote ?? "A lista de programas não pôde ser lida.");
  } else {
    const apps = r.programs.filter((p) => p.category === "app").sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    lines.push(`${apps.length} programa(s)`);
    for (const p of apps) {
      const extra = [
        p.version ? `versão ${p.version}` : null,
        p.publisher,
        p.installDate ? `instalado em ${formatInstallDate(p.installDate)}` : null,
        p.sizeBytes !== null ? formatBytes(p.sizeBytes) : null,
      ].filter(Boolean);
      lines.push(`- ${p.name}${extra.length ? ` | ${extra.join(" | ")}` : ""}`);
    }
  }
  lines.push("", "Este relatório não contém chave de produto, chave de recuperação do BitLocker, senhas nem arquivos pessoais.");
  return lines.join("\n");
}

export function equipmentFileName(computer: string | null, at: Date): string {
  const pc = (computer ?? "").replace(/[^A-Za-z0-9_-]/g, "") || "PC";
  const date = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  return `Equipamento_${pc}_${date}.txt`;
}
