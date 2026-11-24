import type { ComponentType } from "react";
import type { RiskLevel, Section } from "../types";
import type { ModuleDefinition } from "./module";

export const RISK_LABELS: Record<RiskLevel, string> = {
  leitura: "Somente leitura",
  escrita: "Altera arquivos",
  critico: "Crítico",
};

/**
 * Registro automático dos módulos do menu lateral: todo `src/modules/<pasta>/module.ts` é carregado,
 * ordenado pela tecla de atalho (A, B, C…). Nenhum outro arquivo precisa ser alterado.
 */
const found = import.meta.glob<{ default: ModuleDefinition }>("../../modules/*/module.ts", { eager: true });

/** Todos os módulos carregados (inclusive os que não aparecem no menu desta edição). */
export const ALL_MODULES: ModuleDefinition[] = Object.values(found)
  .map((m) => m.default)
  .sort((a, b) => a.key.localeCompare(b.key));

/**
 * Edição do app: `VITE_TOOLKIT_MODULES` (definida no build; ex.: "formatacao") lista os módulos que aparecem
 * no menu. Vazia = app completo. Os demais módulos continuam no pacote só para as telas que os atalhos e o
 * checklist abrem (ex.: Formatação abre Programas Instalados, Rufus, BitLocker e Licença).
 */
export function selectModules(all: ModuleDefinition[], list: string | undefined): ModuleDefinition[] {
  const ids = (list ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (ids.length === 0) return all;
  const unknown = ids.filter((id) => !all.some((m) => m.id === id));
  if (unknown.length) throw new Error(`Módulo(s) inexistente(s) em VITE_TOOLKIT_MODULES: ${unknown.join(", ")}`);
  return all.filter((m) => ids.includes(m.id));
}

/** Módulos exibidos no menu desta edição. */
export const MODULES: ModuleDefinition[] = selectModules(ALL_MODULES, import.meta.env?.VITE_TOOLKIT_MODULES);

/** `null` no app completo; nos .exe de um módulo, o nome do(s) módulo(s) (ex.: "Formatação"). */
export const EDITION: string | null = MODULES.length === ALL_MODULES.length ? null : MODULES.map((m) => m.label).join(" + ");

/** Módulos exibidos na interface (menu lateral, cartões, atalhos A–E e busca). */
export const SECTIONS: Section[] = MODULES;

/** Todos os módulos carregados: usado para resolver atalhos e telas de outros módulos. */
export const ALL_SECTIONS: Section[] = ALL_MODULES;

/** Telas de função de todos os módulos, indexadas pelo `id` do cartão. */
export const FEATURE_PAGES: Partial<Record<string, ComponentType>> = Object.assign({}, ...ALL_MODULES.map((m) => m.pages));
