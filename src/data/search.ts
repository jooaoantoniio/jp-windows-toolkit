import type { Feature, Section } from "../types";

export interface SearchHit {
  section: Section;
  feature: Feature;
}

/** Minúsculas e sem acentos: "licenca" encontra "Licença". */
export const normalize = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Busca por título e descrição em TODOS os módulos. Cada palavra digitada precisa aparecer no título,
 * na descrição ou no código do cartão. Resultados com a palavra no início do título vêm primeiro.
 */
export function searchFeatures(sections: Section[], query: string, limit = 8): SearchHit[] {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const scored: { hit: SearchHit; score: number; order: number }[] = [];
  let order = 0;
  for (const section of sections) {
    for (const feature of section.features) {
      if (feature.opens) continue; // atalho: a ferramenta de origem já é encontrada
      const title = normalize(feature.title);
      const hay = `${title} ${normalize(feature.description)} ${normalize(feature.code)}`;
      order++;
      if (!tokens.every((t) => hay.includes(t))) continue;
      const score = title.startsWith(tokens[0]) ? 0 : tokens.every((t) => title.includes(t)) ? 1 : 2;
      scored.push({ hit: { section, feature }, score, order });
    }
  }
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  return scored.slice(0, limit).map((s) => s.hit);
}
