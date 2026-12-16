/**
 * A2 — trechos de apresentação (sem lógica de elegibilidade): capacidade,
 * resumo da revisão, identificadores e texto do log da ISO.
 * Separados da página para poderem ser renderizados nos testes.
 */
import { formatExactBytes, formatGiB, formatGiBExact } from "../../../core/lib/format";
import type { IsoInfo, MediaDevice } from "../media/types";

/** Detalhes da ISO no log: "8,13 GiB (8.731.574.272 bytes), ISO 9660 + UDF, rótulo X". */
export function isoLogDetails(iso: IsoInfo): string {
  return `${formatGiBExact(iso.sizeBytes)}, ${iso.format}${iso.volumeLabel ? `, rótulo ${iso.volumeLabel}` : ""}`;
}

/** Capacidade em duas linhas: GiB (sem quebra) e, abaixo, os bytes exatos em fonte menor. */
export function CapacityValue({ bytes }: { bytes: number }) {
  return (
    <span className="media-cap">
      <span className="media-cap__gib">{formatGiB(bytes)}</span>
      <span className="media-cap__bytes">{formatExactBytes(bytes)}</span>
    </span>
  );
}

/** Identificador do dispositivo, ou aviso explícito quando o Windows não o informa. */
export function IdValue({ value }: { value: string | null }) {
  return value !== null ? <>{value}</> : <span className="media-row__missing">Não disponível</span>;
}

/** "unidade D:" / "unidades D:, E:"; vazio se o disco não tem volume legível. */
function unitsText(device: MediaDevice): string {
  const letters = device.volumes.map((v) => v.letter);
  if (letters.length === 0) return "";
  return ` — ${letters.length === 1 ? "unidade" : "unidades"} ${letters.join(", ")}`;
}

/** Origem, destino e identificadores exibidos na revisão. */
export function ReviewSummary({ iso, device }: { iso: IsoInfo; device: MediaDevice }) {
  return (
    <dl className="kv">
      <dt>Origem</dt>
      <dd>
        <span className="mono">{iso.fileName}</span> — {formatGiBExact(iso.sizeBytes)}
      </dd>
      <dt>Destino</dt>
      <dd>
        <strong>Disco {device.number}</strong> — {device.model ?? "modelo desconhecido"} — {formatGiBExact(device.sizeBytes)}
        {unitsText(device)}
      </dd>
      <dt>Nº de série</dt>
      <dd className="mono">
        <IdValue value={device.serialNumber} />
      </dd>
      <dt>ID PnP</dt>
      <dd className="mono">
        <IdValue value={device.pnpId} />
      </dd>
    </dl>
  );
}
