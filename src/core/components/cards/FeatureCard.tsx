import { isDestructive, TAG_LABELS } from "../../registry/featureTags";
import type { Feature } from "../../types";
import { Icon } from "../common/Icon";
import "./FeatureCard.css";

interface FeatureCardProps {
  feature: Feature;
  onActivate: (feature: Feature) => void;
}

export function FeatureCard({ feature, onActivate }: FeatureCardProps) {
  const statusLabel =
    feature.status === "planejado" ? "Em desenvolvimento" : feature.status === "interface" ? "Somente interface" : null;

  return (
    <button
      type="button"
      className={`feature-card${isDestructive(feature) ? " is-destructive" : ""}`}
      onClick={() => onActivate(feature)}
      aria-describedby={`${feature.id}-desc`}
    >
      <span className="feature-card__icon">
        <Icon name={feature.icon} size={22} />
      </span>

      <span className="feature-card__body">
        <span className="feature-card__title">{feature.title}</span>
        <span id={`${feature.id}-desc`} className="feature-card__desc">
          {feature.description}
        </span>

        <span className="feature-card__tags">
          {feature.tags.map((tag) => (
            <span key={tag} className={`feature-tag tag-${tag}`}>
              {TAG_LABELS[tag]}
            </span>
          ))}
          {statusLabel && <span className={`feature-tag tag-status is-${feature.status}`}>{statusLabel}</span>}
        </span>
      </span>

      <span className="feature-card__chevron" aria-hidden="true">
        <Icon name="chevronRight" size={18} />
      </span>
    </button>
  );
}
