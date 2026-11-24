/** A5 — formatos recebidos do backend (ver `src-tauri/src/userbackup/mod.rs`). */
import type { DestinationCheck } from "../../../core/services/drivers/types";

export type UserFolderId = "desktop" | "documents" | "downloads" | "pictures" | "videos";

export interface FolderScan {
  id: UserFolderId;
  label: string;
  /** Caminho real informado pelo Windows (respeita pastas redirecionadas). */
  path: string | null;
  exists: boolean;
  files: number;
  bytes: number;
  /** Links/junções encontrados (não são copiados). */
  links: number;
  /** Pastas que não puderam ser lidas na contagem. */
  unreadable: number;
}

export interface UserBackupCheck {
  destination: DestinationCheck | null;
  running: boolean;
}

export interface FolderResult {
  id: string;
  label: string;
  files: number;
  bytes: number;
}

export interface BackupResult {
  /** Pasta criada para este backup. */
  folder: string;
  folders: FolderResult[];
  files: number;
  bytes: number;
  /** Arquivos que NÃO foram copiados. */
  failed: number;
  /** Primeiras falhas ("caminho: motivo"). */
  failures: string[];
  skippedLinks: number;
  /** Pastas escolhidas que não existem neste computador. */
  missing: string[];
  durationMs: number;
}
