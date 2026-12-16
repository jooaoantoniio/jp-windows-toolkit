import { validateHttpsUrl } from "../../../core/lib/validation/officialSource";
import type { ValidationResult } from "../../../core/lib/validation/types";

/**
 * B10 — AnyDesk. Página oficial de download (alternativa ao botão "Baixar") e textos de orientação.
 * O `id` é o identificador da lista fixa do backend (`src-tauri/src/official_links.rs`).
 */
export const ANYDESK_PAGE = {
  id: "anydesk-site",
  name: "Página oficial do AnyDesk",
  url: "https://anydesk.com/pt/downloads/windows",
  host: "anydesk.com",
} as const;

export function validateAnydeskLink(url: string): ValidationResult {
  return validateHttpsUrl(url, [ANYDESK_PAGE.host], "Domínio oficial do AnyDesk");
}

/** Nome do assinante digital que o app exige no instalador baixado (igual a `SIGNER` no Rust). */
export const ANYDESK_SIGNER = "AnyDesk Software GmbH";

/** Passo a passo da instalação (tela B10). `lines` são as opções que o técnico confere na tela do instalador. */
export const INSTALL_STEPS: { title: string; lines?: string[] }[] = [
  { title: "Abra o instalador do AnyDesk." },
  { title: "Em Criar atalhos no menu, deixe marcado ✅" },
  { title: "Em Criar atalho no Desktop, deixe marcado ✅" },
  { title: "Em Instalar a impressora AnyDesk, deixe desmarcado ⬜" },
  {
    title: "Na seção Atualizações, selecione:",
    lines: ["❌ Manter o AnyDesk automaticamente atualizado", "❌ Baixar a última versão do AnyDesk e pedir para instalar", "✅ Desabilitar as atualizações automáticas"],
  },
  { title: "Em Versão beta, deixe desmarcado ⬜" },
  {
    title: "Confira se ficou assim:",
    lines: ["✅ Criar atalhos no menu", "✅ Criar atalho no Desktop", "⬜ Instalar a impressora AnyDesk", "✅ Desabilitar as atualizações automáticas", "⬜ Versão beta"],
  },
  { title: "Clique em Aceitar & Instalar." },
];

export const INSTALL_DONE = "Pronto! O AnyDesk será instalado exatamente com as configurações acima.";

