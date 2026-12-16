import type { Feature, FeatureTag } from "../types";

export const TAG_LABELS: Record<FeatureTag, string> = {
  admin: "Requer admin",
  internet: "Usa internet",
  offline: "Funciona offline",
  disco: "Altera o disco",
};

/** Ordem da legenda: verde (offline), azul (internet), amarelo (admin), vermelho (altera o disco). */
export const TAG_ORDER: FeatureTag[] = ["offline", "internet", "admin", "disco"];

/** Ícone vermelho só para ferramentas que alteram o disco ou são destrutivas. */
export const isDestructive = (feature: Pick<Feature, "tags">): boolean => feature.tags.includes("disco");
