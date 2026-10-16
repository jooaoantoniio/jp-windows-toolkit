/** A3 — tipos da leitura das entradas BCD (espelham `src-tauri/src/bcd/mod.rs`). */

export type BcdStatus = "ok" | "needsAdmin" | "unsupported" | "error";
export const BOOT_KINDS = ["bootmgr", "fwbootmgr", "osloader", "resume", "memdiag", "legacy", "bootsector", "firmware", "app", "unknown"] as const;
export type BootKind = (typeof BOOT_KINDS)[number];

export interface BootEntry {
  /** GUID entre chaves, em minúsculas. */
  id: string;
  /** Nome conhecido do Windows, ex.: "{bootmgr}". */
  alias: string | null;
  description: string | null;
  kind: BootKind;
  kindLabel: string;
  objectType: number | null;
  path: string | null;
  systemRoot: string | null;
  isDefault: boolean;
  /** Posição no menu do Gerenciador de Inicialização do Windows (1, 2, ...). */
  menuPosition: number | null;
  /** Posição na ordem do firmware (UEFI). */
  firmwarePosition: number | null;
  inToolsMenu: boolean;
  /** Entrada usada nesta inicialização (identificador informado pelo Windows). */
  isCurrent: boolean;
  /** Passou em TODAS as proteções. Mesmo assim, a remoção continua desabilitada nesta versão. */
  removable: boolean;
  /** Motivos do bloqueio (vazio somente quando `removable`). */
  protections: string[];
  /** Papel identificado: ambiente de recuperação (WinRE/WinPE) ou retomada da hibernação. */
  role: "recovery" | "resume" | null;
}

export interface BcdReport {
  readAtMs: number;
  status: BcdStatus;
  detail: string | null;
  errorCode: number | null;
  elevated: boolean | null;
  firmware: "UEFI" | "BIOS" | null;
  currentId: string | null;
  currentFound: boolean;
  defaultId: string | null;
  timeoutSeconds: number | null;
  entries: BootEntry[];
  hiddenObjects: number;
}
