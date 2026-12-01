/**
 * Navegação entre telas: uma tela pede para abrir outra ferramenta pelo `id` do cartão. O App escuta o evento e
 * usa o mesmo caminho do checklist (troca de módulo quando a ferramenta está em outra aba; nas edições de um
 * módulo, abre a tela mesmo fora do menu). Mesmo padrão do pedido de reinício (`jp:restart-request`).
 */
export const OPEN_TOOL_EVENT = "jp:open-tool";

export function openTool(id: string): void {
  window.dispatchEvent(new CustomEvent<string>(OPEN_TOOL_EVENT, { detail: id }));
}
