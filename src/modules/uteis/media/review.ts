/**
 * D2 — regras da seleção e da revisão do Pendrive Bootável (funções puras).
 * O app NÃO grava: a gravação é feita pelo técnico, dentro do Rufus.
 */
import type { MediaDevice, MediaListing } from "./types";

/** Só um dispositivo elegível da lista atual pode ser escolhido. Nunca há escolha automática. */
export function selectableDevice(listing: MediaListing | null, number: number | null): MediaDevice | null {
  if (!listing || number === null) return null;
  const d = listing.devices.find((x) => x.number === number);
  return d && d.eligible && !d.isSystemDisk && !d.holdsIso ? d : null;
}

/** O que a gravação no Rufus faz com o dispositivo revisado (exibido na revisão). */
export function writeEffects(device: MediaDevice): string[] {
  const letters = device.volumes.map((v) => v.letter).join(", ");
  return [
    `Todas as partições do Disco ${device.number} serão removidas.`,
    letters
      ? `Todos os arquivos em ${letters} serão apagados permanentemente.`
      : "Todo o conteúdo do dispositivo será apagado permanentemente.",
    "O dispositivo será reformatado e receberá os arquivos de instalação da ISO.",
  ];
}
