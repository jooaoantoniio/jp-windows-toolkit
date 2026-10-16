export type CheckStatus = "ok" | "warning" | "error";

export interface ValidationCheck {
  label: string;
  status: CheckStatus;
  detail?: string;
}

export interface ValidationResult {
  /** Verdadeiro quando nenhuma verificação falhou com `error`. */
  valid: boolean;
  checks: ValidationCheck[];
}

export function buildResult(checks: ValidationCheck[]): ValidationResult {
  return { valid: checks.every((c) => c.status !== "error"), checks };
}
