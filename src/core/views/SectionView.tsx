import type { ReactNode } from "react";
import { FeatureGrid } from "../components/cards/FeatureGrid";
import type { Feature, Section } from "../types";
import "./SectionView.css";

interface SectionViewProps {
  section: Section;
  onActivate: (feature: Feature) => void;
  /** Painel ao lado dos cartões (ex.: checklist da Formatação); em janela estreita vai para baixo. */
  aside?: ReactNode;
}

export function SectionView({ section, onActivate, aside }: SectionViewProps) {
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

  return (
    <div className={`section-view${aside ? " has-aside" : ""}`}>
      <header className="section-view__header">
        <div>
          <h1 className="section-view__title">{section.label}</h1>
          <p className="section-view__subtitle">{section.subtitle}</p>
        </div>
      </header>

      {aside ? (
        <div className="section-view__layout">
          <div className="section-view__main">{cards}</div>
          {aside}
        </div>
      ) : (
        cards
      )}
    </div>
  );
}
