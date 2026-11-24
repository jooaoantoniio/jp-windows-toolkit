import { createContext, useContext } from "react";
import type { Feature, RuntimeKind } from "../../types";

export interface FeatureContextValue {
  feature: Feature;
  runtime: RuntimeKind;
}

export const FeatureContext = createContext<FeatureContextValue | null>(null);

/** Função aberta no momento (usada para identificar eventos no console). */
export function useCurrentFeature(): FeatureContextValue {
  const ctx = useContext(FeatureContext);
  if (!ctx) throw new Error("useCurrentFeature deve ser usado dentro de uma tela de função.");
  return ctx;
}
