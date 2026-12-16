/**
 * Abertura de LINKS EXTERNOS (páginas web oficiais).
 *
 * - Navegador: abre uma nova aba (`window.open`), após validar o domínio.
 * - Desktop: só para links com `desktopLinkId` (telas de programas e Baixar ISOs). A interface envia apenas
 *   o identificador ao comando `open_official_link`; o endereço vem da tabela
 *   fixa no Rust, que o revalida e abre no navegador padrão (plugin opener).
 *   Links sem identificador (ex.: A1) continuam bloqueados no desktop.
 */
import type { ValidationResult } from "../lib/validation/types";
import type { RuntimeKind } from "../types";
import type { LaunchResult } from "./types";

/** O botão "Abrir" fica disponível neste ambiente? */
export function canOpenExternal(runtime: RuntimeKind, desktopLinkId?: string): boolean {
  return runtime === "browser" || (runtime === "tauri" && Boolean(desktopLinkId));
}

export async function openExternalLink(
  url: string,
  validate: (url: string) => ValidationResult,
  runtime: RuntimeKind,
  desktopLinkId?: string,
): Promise<LaunchResult> {
  if (!validate(url).valid) {
    return { ok: false, code: "INVALID_TARGET", message: "Endereço fora da lista de domínios permitidos." };
  }

  if (runtime === "browser") {
    // Sem "noopener" para poder detectar o bloqueio de pop-ups (retorno null);
    // o vínculo com esta página é cortado logo em seguida.
    const win = window.open(url, "_blank");
    if (!win) {
      return {
        ok: false,
        code: "BLOCKED",
        message: "o navegador bloqueou a nova aba (bloqueador de pop-ups). Permita pop-ups ou use Copiar link.",
      };
    }
    try {
      win.opener = null;
    } catch {
      // Alguns navegadores não permitem alterar; a página aberta é de outra origem de qualquer forma.
    }
    return { ok: true };
  }

  if (!desktopLinkId) {
    return {
      ok: false,
      code: "NOT_INTEGRATED",
      message: "abertura deste link no navegador do sistema não está habilitada; use Copiar link.",
    };
  }

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const opened = await invoke<string>("open_official_link", { id: desktopLinkId });
    if (opened !== url) {
      // Não deveria acontecer (tabelas verificadas por teste), mas fica registrado.
      return { ok: false, code: "BLOCKED", message: `o endereço aberto (${opened}) difere do catálogo.` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, code: "BLOCKED", message: String(err) };
  }
}
