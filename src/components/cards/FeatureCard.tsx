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
      className={`feature-card risk-${feature.risk}${feature.accent ? ` accent-${feature.accent}` : ""}`}
      onClick={() => onActivate(feature)}
      aria-describedby={`${feature.id}-desc`}
    >
      <span className="feature-card__icon">
        <Icon name={feature.icon} size={22} />
      </span>

      <span className="feature-card__body">
        <span className="feature-card__top">
          <span className="feature-card__title">{feature.title}</span>
        </span>
        <span id={`${feature.id}-desc`} className="feature-card__desc">
          {feature.description}
        </span>

        {statusLabel && (
          <span className="feature-card__foot">
            <span className={`feature-card__status is-${feature.status}`}>{statusLabel}</span>
          </span>
        )}
      </span>
    </button>
  );
}
