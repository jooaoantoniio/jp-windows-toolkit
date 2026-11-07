/**
 * Checklist pré-formatação (estado da sessão, não gravado em disco).
 *
 * - Cada item é concluído sozinho quando a ferramenta correspondente termina com sucesso (`markChecklistDone`);
 * - o técnico pode marcar/desmarcar manualmente: a escolha manual vale até a ferramenta concluir de novo;
 * - "Salvar chave do BitLocker" e "Preparar pendrive" são sempre manuais: o app não lê a chave de recuperação
 *   e abrir o Rufus não prova que o pendrive foi gravado.
 */
import { useSyncExternalStore } from "react";
import { readSessionState, writeSessionState } from "../lib/sessionState";

export type ChecklistId = "backup-usuario" | "drivers" | "programas" | "bitlocker" | "licenca" | "pendrive";

export interface ChecklistItemDef {
  id: ChecklistId;
  label: string;
  /** Id do cartão que abre a ferramenta (pode estar em outra aba: o app troca de módulo). */
  card: string;
  /** Pode ser concluído sozinho por uma ferramenta? */
  auto: boolean;
  hint: string;
}

export const CHECKLIST_ITEMS: ChecklistItemDef[] = [
  { id: "backup-usuario", label: "Backup dos arquivos do usuário", card: "backup-usuario", auto: true, hint: "Concluído quando o Backup Usuário termina sem falhas." },
  { id: "drivers", label: "Exportar drivers", card: "backup-drivers", auto: true, hint: "Concluído quando o backup de drivers (DISM ou só o de rede) termina." },
  { id: "programas", label: "Salvar lista de programas", card: "programas-atalho", auto: true, hint: "Concluído quando a lista de programas é salva em arquivo." },
  { id: "bitlocker", label: "Salvar chave do BitLocker", card: "bitlocker-atalho", auto: false, hint: "Marque manualmente depois de conferir onde está a chave de recuperação (o app não lê a chave)." },
  { id: "licenca", label: "Conferir licença do Windows", card: "licenca", auto: true, hint: "Concluído quando a licença é lida com sucesso." },
  { id: "pendrive", label: "Preparar pendrive de instalação", card: "pendrive-instalacao", auto: false, hint: "Marque manualmente depois de gravar o pendrive no Rufus." },
];

interface Entry {
  /** Concluído por uma ferramenta nesta sessão. */
  auto: boolean;
  /** Escolha manual do técnico; `null` = sem escolha (vale o automático). */
  manual: boolean | null;
}
export type ChecklistState = Record<ChecklistId, Entry>;

const KEY = "checklist.v1";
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
