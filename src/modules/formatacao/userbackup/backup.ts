/**
 * A1 — regras da tela (puras, testáveis): quando a cópia pode ser iniciada e a definição da
 * operação usada por `useOperation`. O backend repete todas as verificações antes de copiar.
 */
import { formatBytes } from "../../../core/lib/format";
import type { OperationDefinition, OperationProgress } from "../../../core/operations/types";
import type { BackupResult, BrowserId, BrowserScan, FolderScan, UserBackupCheck, UserFolderId } from "./types";

/** Igual a `required_bytes` do backend: total + 5% + 64 MiB de folga. */
export function requiredBytes(total: number): number {
  return total + Math.floor(total / 20) + 64 * 1024 * 1024;
}

/** Soma das pastas selecionadas que existem. */
export function selectedTotals(scans: FolderScan[], selected: ReadonlySet<UserFolderId>): { files: number; bytes: number; folders: number } {
  const chosen = scans.filter((s) => selected.has(s.id) && s.exists);
  return { files: chosen.reduce((n, s) => n + s.files, 0), bytes: chosen.reduce((n, s) => n + s.bytes, 0), folders: chosen.length };
}

/** Navegadores marcados que têm favoritos (os demais não entram no backup). */
export function selectedBrowsers(scans: BrowserScan[] | null, selected: ReadonlySet<BrowserId>): BrowserScan[] {
  return (scans ?? []).filter((b) => selected.has(b.id) && b.status === "found");
}

/** Soma dos favoritos dos navegadores marcados. */
export function browserTotals(scans: BrowserScan[] | null, selected: ReadonlySet<BrowserId>): { files: number; bytes: number; browsers: number } {
  const chosen = selectedBrowsers(scans, selected);
  return { files: chosen.reduce((n, b) => n + b.files, 0), bytes: chosen.reduce((n, b) => n + b.bytes, 0), browsers: chosen.length };
}

export interface BrowserChoice {
  /** `null` = leitura dos navegadores ainda não concluída. */
  scans: BrowserScan[] | null;
  selected: ReadonlySet<BrowserId>;
}

const NO_BROWSERS: BrowserChoice = { scans: [], selected: new Set() };

/** Motivo para o botão "Iniciar" ficar desabilitado; `null` = pode iniciar. */
export function startBlockReason(
  scans: FolderScan[] | null,
  selected: ReadonlySet<UserFolderId>,
  check: UserBackupCheck | null,
  destinationText: string,
  textValid: boolean,
  browsers: BrowserChoice = NO_BROWSERS,
): string | null {
  if (!scans) return "Aguardando a leitura das pastas do usuário.";
  if (selected.size === 0 && browsers.selected.size === 0) return "Selecione ao menos uma pasta ou navegador.";
  if (browsers.selected.size > 0 && !browsers.scans) return "Aguardando a leitura dos navegadores.";
  const totals = selectedTotals(scans, selected);
  const fav = browserTotals(browsers.scans, browsers.selected);
  if (fav.browsers === 0) {
    if (totals.folders === 0) return selected.size === 0 ? "Os navegadores selecionados não têm favoritos." : "As pastas selecionadas não existem neste computador.";
    if (totals.files === 0) return "As pastas selecionadas estão vazias.";
  } else if (totals.files + fav.files === 0) {
    return "Nada a copiar.";
  }
  if (!destinationText.trim()) return "Escolha a pasta de destino.";
  if (!textValid) return "Corrija a pasta de destino.";
  if (!check) return "Aguardando a verificação do destino.";
  if (check.running) return "Já existe um backup do usuário em andamento.";
  if (!check.destination) return "Aguardando a verificação do destino.";
  if (check.destination.status !== "ok") return check.destination.detail ?? "Destino inválido.";
  const free = check.destination.freeBytes;
  const need = requiredBytes(totals.bytes + fav.bytes);
  if (free !== null && free < need) {
    return `Espaço insuficiente: ${formatBytes(free)} livres, cerca de ${formatBytes(need)} necessários.`;
  }
  return null;
}

export type ExportFn = (
  destination: string,
  folders: UserFolderId[],
  browsers: BrowserId[],
  onProgress: (p: Partial<OperationProgress>) => void,
) => Promise<BackupResult>;

/**
 * Operação "Backup Usuário". Pode ser cancelada: o backend para no próximo arquivo e mantém o que
 * já foi copiado (nada é apagado dos originais). `onSucceeded` recebe o resultado mesmo se o
 * técnico tiver saído da tela (a cópia continua no backend e o resultado é guardado na sessão).
 */
export function userBackupOperation(
  destination: string,
  folders: UserFolderId[],
  browsers: BrowserId[],
  exportFn: ExportFn,
  cancelFn: () => void | Promise<void>,
  onSucceeded: (r: BackupResult) => void,
): OperationDefinition<BackupResult> {
  return {
    id: "backup-usuario",
    code: "A1",
    title: "Backup Usuário",
    requiresAdmin: "nao",
    cancelPolicy: "between-steps",
    // Os detalhes (pasta criada, cada pasta copiada, falhas) chegam ao console pelos logs do backend.
    run: async (ctx) => {
      const onAbort = () => void cancelFn();
      ctx.signal.addEventListener("abort", onAbort, { once: true });
      try {
        const result = await exportFn(destination.trim(), folders, browsers, (p) => ctx.progress(p));
        onSucceeded(result);
        return result;
      } finally {
        ctx.signal.removeEventListener("abort", onAbort);
      }
    },
  };
}
