/**
 * B3 — regras puras da tela: resumo, filtros/ordenação, texto da lista (copiar/salvar) e o fluxo do
 * botão "Atualizar lista" (com registro no console). Separado da tela para ser testado.
 */
import { formatBytes } from "../../lib/format";
import type { LogOptions } from "../../logging/LogProvider";
import type { ProgramResult } from "./api";
import type { ProgramCategory, ProgramInfo, ProgramReport } from "./types";

export type CategoryFilter = "app" | "update" | "system" | "todos";
export type SortKey = "nome" | "data" | "tamanho";

export const CATEGORY_LABEL: Record<ProgramCategory, string> = { app: "Programas", update: "Atualizações", system: "Componentes do sistema" };

export interface Summary {
  total: number;
  byCategory: Record<ProgramCategory, number>;
  /** Soma dos tamanhos informados dos programas (não inclui atualizações e componentes). */
  appsBytes: number;
  /** Programas sem tamanho informado. */
  appsWithoutSize: number;
}

export function summarize(programs: ProgramInfo[]): Summary {
  const byCategory: Record<ProgramCategory, number> = { app: 0, update: 0, system: 0 };
  let appsBytes = 0;
  let appsWithoutSize = 0;
  for (const p of programs) {
    byCategory[p.category]++;
    if (p.category === "app") {
      if (p.sizeBytes === null) appsWithoutSize++;
      else appsBytes += p.sizeBytes;
    }
  }
  return { total: programs.length, byCategory, appsBytes, appsWithoutSize };
}

export interface FilterOptions {
  query: string;
  category: CategoryFilter;
  sort: SortKey;
}

const byName = (a: ProgramInfo, b: ProgramInfo) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });

/** Busca por nome, fabricante e versão; ordena por nome, data (mais recente primeiro) ou tamanho (maior primeiro). */
export function filterPrograms(programs: ProgramInfo[], { query, category, sort }: FilterOptions): ProgramInfo[] {
  const q = query.trim().toLowerCase();
  const rows = programs
    .filter((p) => category === "todos" || p.category === category)
    .filter((p) => !q || [p.name, p.publisher, p.version].some((v) => v?.toLowerCase().includes(q)));
  if (sort === "data") {
    // Sem data vai para o fim.
    return rows.sort((a, b) => (b.installDate ?? "").localeCompare(a.installDate ?? "") || byName(a, b));
  }
  if (sort === "tamanho") return rows.sort((a, b) => (b.sizeBytes ?? -1) - (a.sizeBytes ?? -1) || byName(a, b));
  return rows.sort(byName);
}

export type ProgramReadState =
  | { status: "never" }
  | { status: "ok"; report: ProgramReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

type Log = (message: string, options?: LogOptions) => void;
export interface ProgramLogger {
  info: Log;
  success: Log;
  warning: Log;
  error: Log;
}

/** Fluxo de "Atualizar lista": consulta e registra início, resumo e erros. */
export async function loadPrograms(query: () => Promise<ProgramResult>, log: ProgramLogger, prefix: string): Promise<ProgramReadState> {
  const op = { operation: "programas" };
  log.info(`${prefix} Leitura de programas instalados iniciada (somente leitura, nada é executado ou desinstalado).`, op);
  const r = await query();
  if (r.status === "unavailable") {
    log.warning(`${prefix} Atualizar lista: ${r.message}`, { ...op, tag: "indisponivel" });
    return { status: "unavailable", message: r.message };
  }
  if (r.status === "error") {
    log.error(`${prefix} Falha ao ler os programas instalados: ${r.message}`, op);
    return { status: "error", message: r.message };
  }
  const s = summarize(r.report.programs);
  log.success(
    `${prefix} Leitura concluída: ${s.byCategory.app} programa(s), ${s.byCategory.update} atualização(ões) e ${s.byCategory.system} componente(s) do sistema.`,
    op,
  );
  if (r.report.skipped > 0) log.warning(`${prefix} ${r.report.skipped} entrada(s) do registro não puderam ser lidas e foram ignoradas.`, op);
  return { status: "ok", report: r.report };
}

export function emptyHint(category: CategoryFilter, query: string): { title: string; body: string } {
  if (query.trim()) return { title: "Nenhum programa encontrado", body: `Nenhum resultado para "${query.trim()}" nesta categoria.` };
  if (category === "update") return { title: "Nenhuma atualização listada", body: "O Windows não registra atualizações em Programas e Recursos neste computador." };
  return { title: "Nenhum item nesta categoria", body: "O Windows não informou itens nesta categoria." };
}

const SCOPE_LABEL = { machine: "todos os usuários", user: "usuário atual" } as const;

export function formatInstallDate(iso: string | null): string {
  return iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR") : "—";
}

/** Texto da lista exibida, para copiar ou salvar. Não inclui caminhos nem comandos de desinstalação. */
export function buildProgramsReport(
  rows: ProgramInfo[],
  opts: { category: CategoryFilter; query: string; readAtMs: number; computer?: string | null },
): string {
  const cat = opts.category === "todos" ? "todos os itens" : CATEGORY_LABEL[opts.category].toLowerCase();
  const when = new Date(opts.readAtMs).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const lines = [
    "JP Windows Toolkit — Programas instalados",
    `${opts.computer ? `Computador: ${opts.computer} | ` : ""}Lido em: ${when}`,
    `Exibindo: ${cat}${opts.query.trim() ? ` (busca: "${opts.query.trim()}")` : ""} — ${rows.length} item(ns)`,
    "=".repeat(54),
    "",
  ];
  for (const p of rows) {
    const extra = [
      p.version ? `versão ${p.version}` : null,
      p.publisher,
      p.installDate ? `instalado em ${formatInstallDate(p.installDate)}` : null,
      p.sizeBytes !== null ? formatBytes(p.sizeBytes) : null,
      `${SCOPE_LABEL[p.scope]}${p.bits ? `, ${p.bits} bits` : ""}`,
    ].filter(Boolean);
    lines.push(`- ${p.name} | ${extra.join(" | ")}`);
  }
  lines.push(
    "",
    "Não são coletados: comandos de desinstalação, pastas de instalação, chaves de produto nem arquivos pessoais. Aplicativos da Microsoft Store não fazem parte desta lista.",
  );
  return lines.join("\n");
}

/** Nome sugerido para o arquivo (o backend sanitiza de novo). */
export function programsFileName(computer: string | null, readAtMs: number): string {
  const pc = (computer ?? "").replace(/[^A-Za-z0-9_-]/g, "") || "PC";
  const d = new Date(readAtMs);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `Programas_${pc}_${date}.txt`;
}
