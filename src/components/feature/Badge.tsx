import type { ReactNode } from "react";

/**
 * - `real`: dado lido do sistema;
 * - `example`: dado fictício, apenas para visualizar a interface;
 * - `pending`: integração ainda não implementada;
 * - `ok` / `warn` / `error` / `neutral`: estados genéricos.
 */
export type BadgeKind = "real" | "example" | "pending" | "ok" | "warn" | "error" | "neutral";

interface BadgeProps {
  kind: BadgeKind;
  children: ReactNode;
  title?: string;
}

export function Badge({ kind, children, title }: BadgeProps) {
  return (
    <span className={`badge badge-${kind}`} title={title}>
      {children}
    </span>
  );
}
