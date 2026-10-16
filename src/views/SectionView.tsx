import { FeatureGrid } from "../components/cards/FeatureGrid";
import type { Feature, Section } from "../types";
import "./SectionView.css";

interface SectionViewProps {
  section: Section;
  onActivate: (feature: Feature) => void;
}

export function SectionView({ section, onActivate }: SectionViewProps) {
  const available = section.features.filter((f) => f.status === "disponivel").length;
  const withScreen = section.features.filter((f) => f.status === "interface").length;

  return (
    <div className="section-view">
      <header className="section-view__header">
        <div>
          <div className="section-view__eyebrow">Módulo {section.key}</div>
          <h1 className="section-view__title">{section.label}</h1>
          <p className="section-view__subtitle">{section.subtitle}</p>
        </div>

        <div className="section-view__counts">
          {withScreen > 0 && (
            <div className="section-view__count">
              <strong>{withScreen}</strong>/{section.features.length} com tela
            </div>
          )}
          <div className="section-view__count">
            <strong>{available}</strong>/{section.features.length} integradas
          </div>
        </div>
      </header>

      {section.groups ? (
        <div className="section-view__groups">
          {section.groups.map((group) => {
            const features = section.features.filter((f) => f.group === group.id);
            if (features.length === 0) return null;
            return (
              <section key={group.id} className="section-view__group" aria-labelledby={`group-${group.id}`}>
                <header className="section-view__group-head">
                  <h2 id={`group-${group.id}`}>
                    {group.title}
                  </h2>
                  <p>{group.hint}</p>
                </header>
                <FeatureGrid features={features} onActivate={onActivate} />
              </section>
            );
          })}
        </div>
      ) : (
        <FeatureGrid features={section.features} onActivate={onActivate} />
      )}
    </div>
  );
}
