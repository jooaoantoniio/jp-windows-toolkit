import { useEffect, useMemo } from "react";
import { Icon } from "../components/common/Icon";
import { Badge } from "../components/feature/Badge";
import { FeatureContext } from "../components/feature/FeatureContext";
import { RISK_LABELS } from "../data/sections";
import { FEATURE_PAGES } from "../features";
import { isTextEntry } from "../lib/dom";
import type { Feature, RuntimeKind, Section } from "../types";
import "../components/feature/feature.css";
import "./FeatureView.css";

interface FeatureViewProps {
  section: Section;
  feature: Feature;
  runtime: RuntimeKind;
  onBack: () => void;
}

/** Moldura comum das telas de função: cabeçalho, botão Voltar e conteúdo. */
export function FeatureView({ section, feature, runtime, onBack }: FeatureViewProps) {
  const Page = FEATURE_PAGES[feature.id];
  const ctx = useMemo(() => ({ feature, runtime }), [feature, runtime]);

  // Esc volta para a lista (exceto quando o foco está em um campo de digitação).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (isTextEntry(e.target as HTMLInputElement | null)) return;
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  return (
    <FeatureContext.Provider value={ctx}>
      <div className={`feature-view risk-${feature.risk}${feature.accent ? ` accent-${feature.accent}` : ""}`}>
        <button type="button" className="feature-view__back" onClick={onBack}>
          <Icon name="arrowLeft" size={14} />
          {section.label}
          <span className="feature-view__esc">Esc</span>
        </button>

        <header className="feature-view__header">
          <span className="feature-view__icon">
            <Icon name={feature.icon} size={26} />
          </span>
          <div className="feature-view__heading">
            <div className="feature-view__eyebrow">
              {feature.code} · {RISK_LABELS[feature.risk]}
            </div>
            <h1 className="feature-view__title">{feature.title}</h1>
            <p className="feature-view__desc">{feature.description}</p>
          </div>
          {feature.status === "disponivel" ? (
            <Badge kind="real" title="Integrada ao sistema no aplicativo desktop (somente leitura).">
              Integrada (desktop)
            </Badge>
          ) : (
            <Badge kind="pending" title="A tela existe, mas ainda não há integração com o sistema.">
              Somente interface
            </Badge>
          )}
        </header>

        {Page ? (
          <Page />
        ) : (
          <p className="text-dim">Esta função ainda não possui uma tela.</p>
        )}
      </div>
    </FeatureContext.Provider>
  );
}
