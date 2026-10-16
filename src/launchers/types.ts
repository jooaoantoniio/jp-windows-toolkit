/** Resultado de uma tentativa de abrir um recurso (link ou ferramenta). */
export type LaunchResult =
  | { ok: true }
  | {
      ok: false;
      /** NOT_INTEGRATED: mecanismo ainda não autorizado/implementado. INVALID_TARGET: destino recusado pela validação. */
      code: "NOT_INTEGRATED" | "INVALID_TARGET" | "BLOCKED";
      message: string;
    };
