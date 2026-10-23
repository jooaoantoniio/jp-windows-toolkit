/** B4 — formatos recebidos do backend (ver `src-tauri/src/license/mod.rs`). */

export type LicenseStatus = "licensed" | "unlicensed" | "grace" | "notification" | "unknown";

export interface LicenseInfo {
  readAtMs: number;
  computer: string | null;
  /** Ex.: "Windows 11 Pro". */
  productName: string | null;
  editionId: string | null;
  displayVersion: string | null;
  build: string | null;
  status: LicenseStatus;
  /** Código bruto do Windows (0–6). */
  statusCode: number;
  /** Ex.: "RETAIL", "OEM_DM", "VOLUME_KMSCLIENT". */
  channelRaw: string | null;
  /** Ex.: "Varejo (Retail)". */
  channel: string | null;
  /** Minutos até a licença expirar ou até o fim da carência; `null` = sem prazo. */
  remainingMinutes: number | null;
  /** Código (HRESULT) do motivo, quando não está licenciado. */
  reasonCode: number | null;
  /** Há chave OEM gravada no firmware? Só a existência é verificada. */
  firmwareKey: boolean | null;
  items: number;
}
