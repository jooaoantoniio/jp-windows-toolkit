/** A1 — formatos recebidos do backend (ver `src-tauri/src/modules/formatacao/userbackup/`). */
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

/** Navegadores cujos favoritos podem entrar no backup (lista fixa, igual a `browsers::BROWSERS`). */
export type BrowserId = "chrome" | "edge" | "firefox" | "brave" | "vivaldi" | "opera" | "opera-gx";

/** `found` = há favoritos; `no-bookmarks` = instalado/com dados, sem favoritos; `not-installed`. */
export type BrowserScanStatus = "found" | "no-bookmarks" | "not-installed";

export interface ProfileInfo {
  /** Pasta original do perfil (ex.: "Default", "Profile 1", "abcd.default-release"): preservada no backup. */
  dir: string;
  /** Nome exibido pelo navegador. */
  name: string;
  files: number;
  bytes: number;
}

export interface BrowserScan {
  id: BrowserId;
  label: string;
  status: BrowserScanStatus;
  installed: boolean;
  /** Pasta de dados onde os perfis foram procurados. */
  path: string | null;
  /** Perfis COM favoritos. */
  profiles: ProfileInfo[];
  /** Perfis encontrados sem favoritos. */
  emptyProfiles: number;
  files: number;
  bytes: number;
}

/** `partial` = alguns arquivos não foram copiados (navegador aberto?). */
export type BrowserCopyStatus = "copied" | "partial" | "failed" | "no-bookmarks" | "not-installed";

export interface BrowserResult {
  id: BrowserId;
  label: string;
  status: BrowserCopyStatus;
  profiles: ProfileInfo[];
  files: number;
  bytes: number;
  detail: string | null;
}

export interface BackupResult {
  /** Pasta criada para este backup. */
  folder: string;
  folders: FolderResult[];
  /** Favoritos dos navegadores (pasta Favoritos_Navegadores). */
  browsers: BrowserResult[];
  /** Totais: pastas + favoritos. */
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
