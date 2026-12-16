import { isDestructive, TAG_LABELS, TAG_ORDER } from "../../registry/featureTags";
import type { Feature } from "../../types";
import { Icon } from "../common/Icon";
import "./FeatureCard.css";

interface FeatureCardProps {
  feature: Feature;
  onActivate: (feature: Feature) => void;
}

/**
 * Cartão de ferramenta, igual em todos os módulos: ícone, nome, descrição curta (até duas linhas; o texto inteiro
 * fica na dica), etiquetas na ordem da legenda e seta de navegação. O cartão inteiro é o botão.
 */
export function FeatureCard({ feature, onActivate }: FeatureCardProps) {
  const statusLabel =
    feature.status === "planejado" ? "Em desenvolvimento" : feature.status === "interface" ? "Somente interface" : null;
  const tags = [...feature.tags].sort((a, b) => TAG_ORDER.indexOf(a) - TAG_ORDER.indexOf(b));

  return (
    <button
      type="button"
      className={`feature-card${isDestructive(feature) ? " is-destructive" : ""}`}
      onClick={() => onActivate(feature)}
      aria-describedby={`${feature.id}-desc`}
      title={feature.description}
    >
      <span className="feature-card__top">
        <span className="feature-card__icon">
          <Icon name={feature.icon} size={22} />
        </span>
        <span className="feature-card__heading">
          <span className="feature-card__title">{feature.title}</span>
          <span id={`${feature.id}-desc`} className="feature-card__desc">
            {feature.description}
          </span>
        </span>
        <span className="feature-card__chevron" aria-hidden="true">
          <Icon name="chevronRight" size={18} />
        </span>
      </span>

      <span className="feature-card__tags">
        {tags.map((tag) => (
          <span key={tag} className={`feature-tag tag-${tag}`}>
            {TAG_LABELS[tag]}
          </span>
        ))}
        {statusLabel && <span className={`feature-tag tag-status is-${feature.status}`}>{statusLabel}</span>}
      </span>
    </button>
  );
}
