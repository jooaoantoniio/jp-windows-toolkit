import { createContext, useContext } from "react";
import type { SummarySources } from "./chips";

export interface SummaryContextValue {
  sources: SummarySources;
  reload: () => void;
}

/** Leituras da faixa de resumo, compartilhadas com o checklist e o relatório do equipamento. */
export const SummaryContext = createContext<SummaryContextValue | null>(null);

export function useSummary(): SummaryContextValue | null {
  return useContext(SummaryContext);
}
