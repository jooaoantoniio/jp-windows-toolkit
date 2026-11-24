const UNITS = ["B", "KB", "MB", "GB", "TB"];

/** Formata bytes em unidades binárias (1 GB = 1024³ B), como o Windows Explorer. */
export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: unit === 0 ? 0 : decimals })} ${UNITS[unit]}`;
}

/** 1 GiB = 2^30 bytes. */
export const GIB = 1_073_741_824;

/**
 * "7,45 GiB" — duas casas, arredondamento inteiro idêntico ao do backend
 * (`media::parse::gib`). Usado pela A2; as demais telas continuam com `formatBytes`.
 */
export function formatGiB(bytes: number): string {
  if (!Number.isSafeInteger(bytes) || bytes < 0) return "—";
  const g = BigInt(GIB);
  const hundredths = (BigInt(bytes) * 100n + g / 2n) / g;
  return `${hundredths / 100n},${String(hundredths % 100n).padStart(2, "0")} GiB`;
}

/** "8.004.304.896 bytes" (valor exato, separador de milhar brasileiro). */
export function formatExactBytes(bytes: number): string {
  if (!Number.isSafeInteger(bytes) || bytes < 0) return "—";
  return `${String(bytes).replace(/\B(?=(\d{3})+(?!\d))/g, ".")} bytes`;
}

/** "7,45 GiB (8.004.304.896 bytes)" — mesmo formato das mensagens do backend. */
export function formatGiBExact(bytes: number): string {
  const g = formatGiB(bytes);
  return g === "—" ? g : `${g} (${formatExactBytes(bytes)})`;
}

export function formatPercent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

/** Mostra "—" para valores não informados pelo sistema. */
export function orDash<T>(value: T | null | undefined, format: (v: T) => string = String): string {
  return value === null || value === undefined ? "—" : format(value);
}
