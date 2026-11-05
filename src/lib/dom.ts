/** Tipos de <input> em que o usuário digita texto. Caixas de seleção, rádios e botões ficam de fora. */
const TEXT_INPUT_TYPES = new Set([
  "text",
  "search",
  "url",
  "email",
  "password",
  "tel",
  "number",
  "date",
  "datetime-local",
  "month",
  "time",
  "week",
]);

interface ElementLike {
  /** Ausente quando o alvo do evento é `window` ou `document`. */
  tagName?: unknown;
  type?: string;
  isContentEditable?: boolean;
}

/**
 * O elemento recebe digitação? Usado para que atalhos (Esc, A–D) não
 * interfiram enquanto o usuário escreve, mas continuem funcionando com o
 * foco em caixas de seleção ou botões.
 */
export function isTextEntry(el: ElementLike | null | undefined): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return TEXT_INPUT_TYPES.has((el.type || "text").toLowerCase());
  return false;
}

/**
 * O que a tecla Esc faz na navegação.
 * - Com o foco em um campo de digitação: "blur" (só tira o foco do campo, para não sair da tela no meio de uma digitação);
 * - nos demais casos: "back" (volta para a lista do módulo).
 */
export type EscapeAction = "blur" | "back";

export function escapeAction(el: ElementLike | null | undefined): EscapeAction {
  return isTextEntry(el) ? "blur" : "back";
}
