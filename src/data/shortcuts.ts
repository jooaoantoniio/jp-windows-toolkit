import type { Feature, Section } from "../types";

/** Procura um cartão pelo id em todos os módulos. */
export function findFeature(sections: Section[], id: string): { section: Section; feature: Feature } | null {
  for (const section of sections) {
    const feature = section.features.find((f) => f.id === id);
    if (feature) return { section, feature };
  }
  return null;
}

/**
 * Atalhos (cartões com `opens`) abrem a MESMA ferramenta de outro módulo, não uma cópia: a tela, o estado
 * da sessão e o código do console são os da ferramenta de origem.
 */
export function resolveFeature(sections: Section[], feature: Feature): Feature {
  return feature.opens ? (findFeature(sections, feature.opens)?.feature ?? feature) : feature;
}
