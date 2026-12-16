import type { Feature } from "../../types";
import { FeatureCard } from "./FeatureCard";
import "./FeatureGrid.css";

interface FeatureGridProps {
  features: Feature[];
  onActivate: (feature: Feature) => void;
}

export function FeatureGrid({ features, onActivate }: FeatureGridProps) {
  return (
    <div className="feature-grid-wrap">
      <div className="feature-grid">
        {features.map((feature) => (
          <FeatureCard key={feature.id} feature={feature} onActivate={onActivate} />
        ))}
      </div>
    </div>
  );
}
