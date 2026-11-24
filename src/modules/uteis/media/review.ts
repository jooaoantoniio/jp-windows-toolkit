/**
 * A2 — regras da seleção e da revisão (funções puras).
 * Nesta fase NÃO existe gravação: `canWrite` é sempre falso.
 */
import type { MediaDevice, MediaListing } from "./types";

/** Só um dispositivo elegível da lista atual pode ser escolhido. Nunca há escolha automática. */
export function selectableDevice(listing: MediaListing | null, number: number | null): MediaDevice | null {
  if (!listing || number === null) return null;
  const d = listing.devices.find((x) => x.number === number);
  return d && d.eligible && !d.isSystemDisk && !d.holdsIso ? d : null;
}

/** Frase que o técnico precisa digitar para registrar a confirmação. */
export function confirmationPhrase(device: MediaDevice): string {
  return `APAGAR DISCO ${device.number}`;
}

export function isConfirmationValid(typed: string, device: MediaDevice | null): boolean {
  return device !== null && typed.trim().toUpperCase() === confirmationPhrase(device);
}

/** Gravação desabilitada em todos os estados nesta fase (somente identificação). */
export function canWrite(): false {
  return false;
}

/** Efeitos que a gravação teria sobre o dispositivo (exibidos na revisão). */
export function writeEffects(device: MediaDevice): string[] {
  const letters = device.volumes.map((v) => v.letter).join(", ");
  return [
    `Todas as partições do Disco ${device.number} seriam removidas.`,
    letters
      ? `Todos os arquivos em ${letters} seriam apagados permanentemente.`
      : "Todo o conteúdo do dispositivo seria apagado permanentemente.",
    "O dispositivo seria reformatado e receberia os arquivos de instalação da ISO.",
  ];
}
