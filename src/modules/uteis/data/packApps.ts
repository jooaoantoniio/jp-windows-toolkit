import type { ProgramInfo } from "../../../core/services/programs/types";

/**
 * D1 — Pack Apps: programa do catálogo (`appCatalog.ts`) → pacote do winget. A lista é fixa e igual à do backend
 * (`PACKAGES` em `src-tauri/src/packapps/mod.rs`, conferida por `tests/pack-apps-d1.test.ts`).
 */
export const PACK_APPS: { appId: string; wingetId: string }[] = [
  { appId: "chrome", wingetId: "Google.Chrome" },
  { appId: "firefox", wingetId: "Mozilla.Firefox" },
  { appId: "foxit", wingetId: "Foxit.FoxitReader" },
  { appId: "ccleaner", wingetId: "Piriform.CCleaner" },
];

/**
 * Todos os pacotes que o backend aceita instalar pelo winget: os 4 do D1, o Rufus (tela do D2) e o CPU-Z e o HWMonitor (telas do D4 e D5), instalados só pelas telas deles.
 * Igual a `PACKAGES` em `src-tauri/src/packapps/mod.rs`.
 */
export const WINGET_PACKAGES: { appId: string; wingetId: string }[] = [...PACK_APPS, { appId: "rufus", wingetId: "Rufus.Rufus" },
  { appId: "cpuz", wingetId: "CPUID.CPU-Z" },
  { appId: "hwmonitor", wingetId: "CPUID.HWMonitor" },
];

/**
 * Programas que têm um instalador OFICIAL alternativo, baixado direto do fabricante quando o winget recusa por
 * hash desatualizado no catálogo. Valor = assinantes digitais aceitos (igual a `CCLEANER_SIGNERS` em
 * `src-tauri/src/packapps/mod.rs`).
 */
export const PACK_INSTALLER_SIGNERS: Record<string, readonly string[]> = {
  ccleaner: ["Gen Digital Inc.", "Piriform Software Ltd"],
};

/** Como reconhecer cada programa no inventário de programas instalados (B3), pelo nome exibido pelo Windows. */
const DETECTORS: Record<string, (name: string) => boolean> = {
  chrome: (n) => /^google chrome$/i.test(n.trim()),
  firefox: (n) => /^mozilla firefox\b/i.test(n.trim()),
  foxit: (n) => /^foxit (pdf )?reader\b/i.test(n.trim()),
  ccleaner: (n) => /^ccleaner\b/i.test(n.trim()),
};

export interface InstalledApp {
  installed: boolean;
  version: string | null;
}

/** Procura o programa entre os instalados (só a categoria "app"). Sem inventário, nada é afirmado. */
export function findInstalled(appId: string, programs: ProgramInfo[]): InstalledApp {
  const match = DETECTORS[appId];
  const found = match ? programs.find((p) => p.category === "app" && match(p.name)) : undefined;
  return { installed: Boolean(found), version: found?.version ?? null };
}
