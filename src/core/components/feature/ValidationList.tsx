import type { CheckStatus, ValidationResult } from "../../lib/validation/types";
import { Icon, type IconName } from "../common/Icon";

const ICONS: Record<CheckStatus, IconName> = {
  ok: "checkCircle",
  warning: "alertCircle",
  error: "xCircle",
};

const LABELS: Record<CheckStatus, string> = {
  ok: "OK",
  warning: "Atenção",
  error: "Falhou",
};

interface ValidationListProps {
  result: ValidationResult;
}

export function ValidationList({ result }: ValidationListProps) {
  return (
    <ul className="validation-list" aria-label="Resultado da validação">
      {result.checks.map((check) => (
        <li key={check.label} className={`validation-item is-${check.status}`}>
          <Icon name={ICONS[check.status]} size={15} />
          <span className="sr-only">{LABELS[check.status]}:</span>
          <span className="validation-item__label">{check.label}</span>
          {check.detail && <span className="validation-item__detail">{check.detail}</span>}
        </li>
      ))}
    </ul>
  );
}
