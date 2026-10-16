/**
 * A2 — identidade do dispositivo entre leituras (funções puras).
 *
 * O número do disco e a letra da unidade podem mudar quando um pendrive é
 * reconectado; número de série e ID PnP identificam o aparelho. Este módulo só
 * INFORMA o que mudou: ele nunca escolhe um dispositivo pelo técnico.
 */
import type { MediaDevice, MediaListing } from "./types";

export type IdentityMatch = "same" | "different" | "unknown";

/**
 * Compara dois discos pelos identificadores estáveis que AMBOS informam.
 * Qualquer identificador em comum diferente ⇒ "different"; todos iguais ⇒ "same";
 * nenhum em comum ⇒ "unknown" (modelo, tamanho e número não provam identidade).
 */
export function compareIdentity(a: MediaDevice, b: MediaDevice): IdentityMatch {
  const pairs: [string | null, string | null][] = [
    [a.pnpId, b.pnpId],
    [a.serialNumber, b.serialNumber],
  ];
  const common = pairs.filter(([x, y]) => x !== null && y !== null);
  if (common.length === 0) return "unknown";
  return common.every(([x, y]) => x === y) ? "same" : "different";
}

export const hasStableId = (d: MediaDevice) => d.serialNumber !== null || d.pnpId !== null;

const letters = (d: MediaDevice) => d.volumes.map((v) => v.letter).sort().join(", ");

export type Tracking =
  /** Mesmo dispositivo, mesmo número e mesmas letras. */
  | { kind: "unchanged"; device: MediaDevice }
  /** Mesmo dispositivo, outro número de disco. */
  | { kind: "renumbered"; device: MediaDevice; from: number }
  /** Mesmo dispositivo e número; letras das unidades mudaram. */
  | { kind: "letters-changed"; device: MediaDevice; from: string; to: string }
  /** No número anterior agora há OUTRO dispositivo. */
  | { kind: "replaced"; device: MediaDevice }
  /** O dispositivo não aparece mais. */
  | { kind: "missing" }
  /** Mais de um disco com o mesmo identificador: não dá para afirmar nada. */
  | { kind: "ambiguous" }
  /** Sem identificador estável para comparar. */
  | { kind: "unverifiable" };

/** Onde está agora o dispositivo `prev` (escolhido na leitura anterior)? */
export function trackDevice(prev: MediaDevice, listing: MediaListing): Tracking {
  if (!hasStableId(prev)) return { kind: "unverifiable" };
  const same = listing.devices.filter((d) => compareIdentity(prev, d) === "same");
  if (same.length > 1) return { kind: "ambiguous" };
  if (same.length === 1) {
    const d = same[0];
    if (d.number !== prev.number) return { kind: "renumbered", device: d, from: prev.number };
    if (letters(d) !== letters(prev)) return { kind: "letters-changed", device: d, from: letters(prev) || "nenhuma", to: letters(d) || "nenhuma" };
    return { kind: "unchanged", device: d };
  }
  const atNumber = listing.devices.find((d) => d.number === prev.number);
  if (atNumber && compareIdentity(prev, atNumber) === "different") return { kind: "replaced", device: atNumber };
  return { kind: "missing" };
}

/** Texto para o técnico. Em todos os casos a escolha precisa ser refeita manualmente. */
export function trackingMessage(prev: MediaDevice, t: Tracking): { level: "info" | "warn"; text: string } {
  const name = `Disco ${prev.number} (${prev.model ?? "modelo desconhecido"})`;
  switch (t.kind) {
    case "unchanged":
      return { level: "info", text: `${name}: mesmo dispositivo, mesmo número e mesmas unidades.` };
    case "renumbered":
      return { level: "warn", text: `O dispositivo escolhido (${name}) agora é o Disco ${t.device.number}. Confira e escolha novamente.` };
    case "letters-changed":
      return { level: "warn", text: `${name}: mesmo dispositivo, mas as unidades mudaram (${t.from} → ${t.to}).` };
    case "replaced":
      return {
        level: "warn",
        text: `O Disco ${prev.number} agora é OUTRO dispositivo (${t.device.model ?? "modelo desconhecido"}): os identificadores não coincidem.`,
      };
    case "missing":
      return { level: "warn", text: `O dispositivo escolhido (${name}) não foi encontrado na nova leitura.` };
    case "ambiguous":
      return { level: "warn", text: `Mais de um disco informa o mesmo identificador de ${name}: não é possível confirmar qual é o escolhido.` };
    case "unverifiable":
      return { level: "warn", text: `${name} não informa número de série nem ID PnP: não é possível confirmar se é o mesmo dispositivo.` };
  }
}
