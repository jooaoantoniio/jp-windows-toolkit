/**
 * A4 — regras da tela (puras, testáveis): quando a exportação pode ser iniciada e a definição da
 * operação usada por `useOperation`. O backend repete todas as verificações antes de executar.
 */
import { formatBytes } from "../../lib/format";
import type { OperationDefinition, OperationProgress } from "../../operations/types";
import type { BackupCheck, ExportResult } from "./types";

/** Motivo para o botão "Iniciar" ficar desabilitado; `null` = pode iniciar. */
export function startBlockReason(check: BackupCheck | null, destinationText: string, textValid: boolean): string | null {
  if (!destinationText.trim()) return "Escolha a pasta de destino.";
  if (!textValid) return "Corrija a pasta de destino.";
  if (!check) return "Aguardando a verificação do destino.";
  if (check.running) return "Já existe um backup de drivers em andamento.";
  if (check.elevated === false) return "Requer o app aberto como administrador.";
  if (!check.destination) return "Aguardando a verificação do destino.";
  if (check.destination.status !== "ok") return check.destination.detail ?? "Destino inválido.";
  if (check.enoughSpace === false && check.estimate && check.destination.freeBytes !== null) {
    return `Espaço insuficiente: ${formatBytes(check.destination.freeBytes)} livres, cerca de ${formatBytes(check.estimate.requiredBytes)} necessários.`;
  }
  return null;
}

export type ExportFn = (destination: string, onProgress: (p: Partial<OperationProgress>) => void) => Promise<ExportResult>;

/**
 * Operação "Backup de Drivers". `onSucceeded` recebe o resultado mesmo se o técnico tiver saído da
 * tela (a exportação continua no backend e o resultado é guardado na sessão).
 */
export function driverBackupOperation(
  destination: string,
  exportFn: ExportFn,
  onSucceeded: (r: ExportResult) => void,
): OperationDefinition<ExportResult> {
  return {
    id: "backup-drivers",
    code: "A4",
    title: "Backup de Drivers",
    requiresAdmin: "sim",
    // Interromper o DISM deixaria um backup incompleto: sem cancelamento, e a exportação
    // continua se o técnico sair da tela.
    cancelPolicy: "unsafe",
    // Os detalhes (pasta criada, cada pacote, conferência) chegam ao console pelos logs do backend.
    run: async (ctx) => {
      const result = await exportFn(destination.trim(), (p) => ctx.progress(p));
      onSucceeded(result);
      return result;
    },
  };
}
