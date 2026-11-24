import type { ReactNode } from "react";
import { Icon, type IconName } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import type { Reading } from "../../../core/services/system/types";

interface CategoryCardProps<T> {
  title: string;
  icon: IconName;
  /** `undefined` enquanto a primeira coleta não terminou. */
  reading: Reading<T> | undefined;
  demo: boolean;
  wide?: boolean;
  children: (value: T) => ReactNode;
}

/** Cartão de uma categoria do diagnóstico, com os estados: coletando, disponível e indisponível. */
export function CategoryCard<T>({ title, icon, reading, demo, wide, children }: CategoryCardProps<T>) {
  const state = reading?.status ?? "loading";

  return (
    <section className={`sys-card is-${state}${demo ? " is-demo" : ""}${wide ? " is-wide" : ""}`}>
      <header className="sys-card__head">
        <Icon name={icon} size={16} />
        <h3 className="sys-card__title">{title}</h3>
        {state === "available" && demo && <Badge kind="example">Demo</Badge>}
        {state === "unavailable" && <Badge kind="pending">Indisponível</Badge>}
      </header>

      <div className="sys-card__body">
        {!reading && <span className="sys-card__muted">Coletando…</span>}
        {reading?.status === "unavailable" && <span className="sys-card__muted">{reading.reason}</span>}
        {reading?.status === "available" && children(reading.value)}
      </div>
    </section>
  );
}

interface UsageBarProps {
  /** Fração usada, de 0 a 1. */
  used: number;
  label: string;
}

/** Barra de ocupação. Fica âmbar com menos de 15% livre e vermelha com menos de 5%. */
export function UsageBar({ used: rawUsed, label }: UsageBarProps) {
  // Protege contra capacidade 0 (divisão inválida) ou valores fora do intervalo.
  const used = Number.isFinite(rawUsed) ? Math.min(1, Math.max(0, rawUsed)) : 0;
  const free = 1 - used;
  const level = free < 0.05 ? "critical" : free < 0.15 ? "low" : "ok";
  return (
    <div
      className={`usage-bar is-${level}`}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(used * 100)}
      aria-label={label}
    >
      <span style={{ width: `${used * 100}%` }} />
    </div>
  );
}
