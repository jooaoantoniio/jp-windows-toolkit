import type { ReactNode } from "react";
import { FeatureGrid } from "../components/cards/FeatureGrid";
import { Icon } from "../components/common/Icon";
import { TAG_LABELS, TAG_ORDER } from "../registry/featureTags";
import type { Feature, Section } from "../types";
import "./SectionView.css";

interface SectionViewProps {
  section: Section;
  onActivate: (feature: Feature) => void;
  /** Painel ao lado dos cartões (ex.: checklist da Formatação); em janela estreita vai para baixo. */
  aside?: ReactNode;
  /** Faixa acima dos cartões (ex.: indicadores do computador). */
  top?: ReactNode;
}

/** Legenda única das etiquetas dos cartões: a mesma cor significa a mesma coisa em todos os módulos. */
export function TagLegend() {
  return (
    <ul className="tag-legend" aria-label="Legenda das etiquetas">
      {TAG_ORDER.map((tag) => (
        <li key={tag} className={`tag-legend__item tag-${tag}`}>
          {TAG_LABELS[tag]}
        </li>
      ))}
    </ul>
  );
}

export function SectionView({ section, onActivate, aside, top }: SectionViewProps) {
  const cards = section.groups ? (
    <div className="section-view__groups">
      {section.groups.map((group) => {
        const features = section.features.filter((f) => f.group === group.id);
        if (features.length === 0) return null;
        return (
          <section key={group.id} className="section-view__group" aria-labelledby={`group-${group.id}`}>
            <header className="section-view__group-head">
              <h2 id={`group-${group.id}`}>{group.title}</h2>
              <p>{group.hint}</p>
            </header>
            <FeatureGrid features={features} onActivate={onActivate} />
          </section>
        );
      })}
    </div>
  ) : (
    <FeatureGrid features={section.features} onActivate={onActivate} />
  );

  const tools = (
    <section className="section-view__tools" aria-labelledby={`tools-${section.id}`}>
      <header className="section-view__tools-head">
        <h2 id={`tools-${section.id}`}>Ferramentas</h2>
        <TagLegend />
      </header>
      {cards}
    </section>
  );

  return (
    <div className={`section-view${aside ? " has-aside" : ""}`}>
      <header className="section-view__header">
        <span className="section-view__icon" aria-hidden="true">
          <Icon name={section.icon} size={24} />
        </span>
        <div className="section-view__heading">
          <h1 className="section-view__title">{section.label}</h1>
          <p className="section-view__subtitle">{section.subtitle}</p>
        </div>
      </header>

      {top}

      {aside ? (
        <div className="section-view__layout">
          <div className="section-view__main">{tools}</div>
          {aside}
        </div>
      ) : (
        tools
      )}
    </div>
  );
}
