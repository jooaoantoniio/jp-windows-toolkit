import { isDestructive } from "../registry/featureTags";
import { useEffect, useMemo } from "react";
import { Icon } from "../components/common/Icon";
import { FeatureContext } from "../components/feature/FeatureContext";
import { FEATURE_PAGES } from "../registry";
import { escapeAction } from "../lib/dom";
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

  // Esc volta para a lista do módulo. Com o foco em um campo de digitação, o primeiro Esc só tira o foco do campo
  // (a segunda vez volta). Se uma janela de confirmação tratou o Esc (fechou a janela), não sai da tela.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (escapeAction(target) === "blur") {
        target?.blur?.();
        return;
      }
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  return (
    <FeatureContext.Provider value={ctx}>
      <div className={`feature-view${isDestructive(feature) ? " is-destructive" : ""}`}>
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
            <h1 className="feature-view__title">
              {feature.title}
              <span className="feature-view__code">{feature.code}</span>
            </h1>
            <p className="feature-view__desc">{feature.description}</p>
          </div>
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
