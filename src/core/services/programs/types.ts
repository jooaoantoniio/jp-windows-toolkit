/** B3 — formatos recebidos do backend (ver `src-tauri/src/programs/mod.rs`). */

/** app = programa instalado; update = atualização/patch; system = componente do sistema. */
export type ProgramCategory = "app" | "update" | "system";
/** machine = todos os usuários; user = apenas o usuário atual. */
export type ProgramScope = "machine" | "user";

export interface ProgramInfo {
  name: string;
  version: string | null;
  publisher: string | null;
  /** "AAAA-MM-DD". */
  installDate: string | null;
  /** Estimativa informada pelo instalador; `null` = não informado. */
  sizeBytes: number | null;
  category: ProgramCategory;
  scope: ProgramScope;
  /** Bits do programa, quando conhecido. */
  bits: 32 | 64 | null;
}

export interface ProgramReport {
  readAtMs: number;
  computer: string | null;
  programs: ProgramInfo[];
  /** Entradas do registro que não puderam ser lidas. */
  skipped: number;
}
