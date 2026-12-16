/**
 * Checklist da formatação (estado da sessão, não gravado em disco): um item por ferramenta da aba Formatação,
 * na ordem do trabalho (antes de formatar, mídia de instalação, depois de formatar).
 *
 * - Itens automáticos são concluídos quando a ferramenta termina com sucesso (`markChecklistDone`);
 * - o técnico pode marcar/desmarcar qualquer item: a escolha manual vale até a ferramenta concluir de novo;
 * - BitLocker, ISO, pendrive e drivers são sempre manuais: o app não lê a chave de recuperação, não baixa a ISO
 *   (abre a página oficial), não grava o pendrive (abre o Rufus) e não instala drivers (indica onde baixar).
 */
import { useSyncExternalStore } from "react";
import { readSessionState, writeSessionState } from "../lib/sessionState";

export type ChecklistId = "backup-usuario" | "drivers" | "bitlocker" | "iso" | "pendrive" | "instalar-drivers" | "instalar-programas";

export type ChecklistGroup = "antes" | "midia" | "depois";

export const CHECKLIST_GROUPS: Record<ChecklistGroup, string> = {
  antes: "Antes de formatar",
  midia: "Mídia de instalação",
  depois: "Depois de formatar",
};

export interface ChecklistItemDef {
  id: ChecklistId;
  group: ChecklistGroup;
  label: string;
  /** Id do cartão da aba Formatação que abre a ferramenta. */
  card: string;
  /** Pode ser concluído sozinho por uma ferramenta? */
  auto: boolean;
  hint: string;
}

export const CHECKLIST_ITEMS: ChecklistItemDef[] = [
  { id: "backup-usuario", group: "antes", label: "Backup dos arquivos do usuário", card: "backup-usuario", auto: true, hint: "Concluído quando o Backup Usuário termina sem falhas." },
  { id: "drivers", group: "antes", label: "Exportar drivers", card: "backup-drivers", auto: true, hint: "Concluído quando o backup de drivers (DISM ou só o de rede) termina." },
  { id: "bitlocker", group: "antes", label: "Salvar chave do BitLocker", card: "bitlocker", auto: false, hint: "Marque depois de conferir onde está a chave de recuperação (o app não lê a chave)." },
  { id: "iso", group: "midia", label: "Baixar a ISO do Windows", card: "baixar-isos", auto: false, hint: "Marque depois de baixar a imagem oficial (o download é feito no site da Microsoft)." },
  { id: "pendrive", group: "midia", label: "Gravar o pendrive", card: "pendrive-bootavel", auto: false, hint: "Marque depois de gravar o pendrive no Rufus." },
  { id: "instalar-drivers", group: "depois", label: "Instalar drivers", card: "buscar-drivers", auto: false, hint: "Marque depois de instalar os drivers de rede, vídeo e áudio." },
  { id: "instalar-programas", group: "depois", label: "Instalar programas", card: "pack-apps", auto: true, hint: "Concluído quando o Pack Apps instala todos os programas escolhidos." },
];

interface Entry {
  /** Concluído por uma ferramenta nesta sessão. */
  auto: boolean;
  /** Escolha manual do técnico; `null` = sem escolha (vale o automático). */
  manual: boolean | null;
}
export type ChecklistState = Record<ChecklistId, Entry>;

const KEY = "checklist.v2"; // v2: itens da aba Formatação (a v1 tinha programas e licença)
const empty = (): ChecklistState => Object.fromEntries(CHECKLIST_ITEMS.map((i) => [i.id, { auto: false, manual: null }])) as ChecklistState;

let state: ChecklistState = readSessionState<ChecklistState>(KEY, empty());
const listeners = new Set<() => void>();

function commit(next: ChecklistState) {
  state = next;
  writeSessionState(KEY, next);
  listeners.forEach((l) => l());
}

/** Uma ferramenta terminou com sucesso: o item fica concluído (e uma desmarcação manual antiga é descartada). */
export function markChecklistDone(id: ChecklistId): void {
  commit({ ...state, [id]: { auto: true, manual: null } });
}

/** Marca/desmarca manualmente. `current` é o estado exibido agora. */
export function toggleChecklist(id: ChecklistId, current: boolean): void {
  commit({ ...state, [id]: { ...state[id], manual: !current } });
}

export function resetChecklist(): void {
  commit(empty());
}

export const isDone = (e: Entry): boolean => e.manual ?? e.auto;

export function useChecklistState(): ChecklistState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state,
  );
}

export type ItemStatus = "done" | "pending" | "na";

export interface ItemView {
  def: ChecklistItemDef;
  status: ItemStatus;
  /** "auto" = concluído por uma ferramenta; "manual" = marcado pelo técnico. */
  by: "auto" | "manual" | null;
}

/** BitLocker desligado → "Não se aplica" (conta como concluído). */
export function computeItems(s: ChecklistState, bitlockerOff: boolean): ItemView[] {
  return CHECKLIST_ITEMS.map((def): ItemView => {
    if (def.id === "bitlocker" && bitlockerOff) return { def, status: "na", by: null };
    const e = s[def.id];
    if (!isDone(e)) return { def, status: "pending", by: null };
    return { def, status: "done", by: e.manual === true ? "manual" : "auto" };
  });
}

export function progress(items: ItemView[]): { done: number; total: number } {
  return { done: items.filter((i) => i.status !== "pending").length, total: items.length };
}
