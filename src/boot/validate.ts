/**
 * A3 — validação da resposta do backend. Objetos reconstruídos só com campos conhecidos.
 * Formato inesperado ou incoerente (ex.: duas entradas "em uso", entradas junto de "requer
 * administrador") é tratado como erro: nada é exibido parcialmente.
 */
import { BOOT_KINDS, type BcdReport, type BootEntry } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const posIntOrNull = (v: unknown): v is number | null => v === null || (nonNegInt(v) && v >= 1);
const optStr = (v: unknown): v is string | null => v === null || typeof v === "string";
const GUID = /^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/;
const guidOrNull = (v: unknown): v is string | null => v === null || (typeof v === "string" && GUID.test(v));
const STATUSES = ["ok", "needsAdmin", "unsupported", "error"] as const;

function parseEntry(v: unknown): BootEntry | null {
  if (!isObj(v) || typeof v.id !== "string" || !GUID.test(v.id)) return null;
  if (!(v.alias === null || (typeof v.alias === "string" && /^\{[a-z]+\}$/.test(v.alias)))) return null;
  const kind = BOOT_KINDS.find((k) => k === v.kind);
  if (!kind || typeof v.kindLabel !== "string" || !v.kindLabel) return null;
  if (!optStr(v.description) || !optStr(v.path) || !optStr(v.systemRoot)) return null;
  if (!(v.objectType === null || (nonNegInt(v.objectType) && v.objectType <= 0xffffffff))) return null;
  if (!posIntOrNull(v.menuPosition) || !posIntOrNull(v.firmwarePosition)) return null;
  if (typeof v.isDefault !== "boolean" || typeof v.inToolsMenu !== "boolean" || typeof v.isCurrent !== "boolean") return null;
  if (typeof v.removable !== "boolean" || !Array.isArray(v.protections) || !v.protections.every((p) => typeof p === "string" && p.trim() !== "")) return null;
  if (!(v.role === null || v.role === "recovery" || v.role === "resume")) return null;
  // "Removível" ⇔ nenhuma proteção; e nunca para entradas essenciais ou de finalidade incerta (2ª camada).
  if (v.removable !== (v.protections.length === 0)) return null;
  if (v.removable && !isRemovableShape(kind, v)) return null;
  return {
    id: v.id,
    alias: v.alias as string | null,
    description: v.description,
    kind,
    kindLabel: v.kindLabel,
    objectType: v.objectType as number | null,
    path: v.path,
    systemRoot: v.systemRoot,
    isDefault: v.isDefault,
    menuPosition: v.menuPosition as number | null,
    firmwarePosition: v.firmwarePosition as number | null,
    inToolsMenu: v.inToolsMenu,
    isCurrent: v.isCurrent,
    removable: v.removable,
    protections: [...(v.protections as string[])],
    role: v.role as "recovery" | "resume" | null,
  };
}

/** Uma entrada só pode ser "removível" se for um Carregador do Windows comum, identificado e sem vínculos. */
function isRemovableShape(kind: string, v: Obj): boolean {
  return (
    kind === "osloader" &&
    v.isCurrent === false &&
    v.isDefault === false &&
    v.inToolsMenu === false &&
    v.alias === null &&
    typeof v.description === "string" &&
    v.description.trim() !== "" &&
    v.role === null
  );
}

/**
 * A futura remoção deverá passar por aqui: só uma entrada "removível" de uma leitura completa,
 * com a entrada em execução confirmada. Nesta versão, nenhuma remoção é executada.
 */
export function canRemove(entry: BootEntry, report: BcdReport): boolean {
  return report.status === "ok" && report.currentFound && entry.removable && entry.protections.length === 0 && isRemovableShape(entry.kind, entry as unknown as Obj);
}

export function parseBcdReport(v: unknown): BcdReport | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !Array.isArray(v.entries) || !nonNegInt(v.hiddenObjects)) return null;
  const status = STATUSES.find((s) => s === v.status);
  if (!status || !optStr(v.detail) || !(v.errorCode === null || nonNegInt(v.errorCode))) return null;
  if (!(v.elevated === null || typeof v.elevated === "boolean")) return null;
  if (!(v.firmware === null || v.firmware === "UEFI" || v.firmware === "BIOS")) return null;
  if (!guidOrNull(v.currentId) || !guidOrNull(v.defaultId) || typeof v.currentFound !== "boolean") return null;
  if (!(v.timeoutSeconds === null || nonNegInt(v.timeoutSeconds))) return null;
  const entries = v.entries.map(parseEntry);
  if (entries.some((e) => e === null)) return null;
  const list = entries as BootEntry[];

  if (status !== "ok") {
    // Sem leitura do BCD: nenhuma entrada nem conclusão; precisa de explicação.
    if (list.length || v.defaultId !== null || v.timeoutSeconds !== null || v.currentFound || !v.detail) return null;
  }
  // Coerência: ids únicos; no máximo uma entrada atual e uma padrão, iguais aos identificadores informados.
  if (new Set(list.map((e) => e.id)).size !== list.length) return null;
  const current = list.filter((e) => e.isCurrent);
  const defaults = list.filter((e) => e.isDefault);
  if (current.length > 1 || defaults.length > 1) return null;
  if (current.length === 1 && current[0].id !== v.currentId) return null;
  if (defaults.length === 1 && defaults[0].id !== v.defaultId) return null;
  if (v.currentFound !== (current.length === 1)) return null;
  // Sem a entrada em execução confirmada, nada pode ser removível.
  if (!v.currentFound && list.some((e) => e.removable)) return null;

  return {
    readAtMs: v.readAtMs,
    status,
    detail: v.detail,
    errorCode: v.errorCode as number | null,
    elevated: v.elevated as boolean | null,
    firmware: v.firmware as "UEFI" | "BIOS" | null,
    currentId: v.currentId as string | null,
    currentFound: v.currentFound,
    defaultId: v.defaultId as string | null,
    timeoutSeconds: v.timeoutSeconds as number | null,
    entries: list,
    hiddenObjects: v.hiddenObjects,
  };
}
