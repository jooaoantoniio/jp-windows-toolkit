/**
 * B3 — validação da resposta do backend. Os objetos são reconstruídos só com os campos conhecidos;
 * formato inesperado descarta a leitura inteira (nada é exibido parcialmente).
 */
import type { ProgramCategory, ProgramInfo, ProgramReport, ProgramScope } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const optText = (v: unknown): v is string | null => v === null || text(v);
const CATEGORIES: readonly ProgramCategory[] = ["app", "update", "system"];
const SCOPES: readonly ProgramScope[] = ["machine", "user"];

function parseProgram(v: unknown): ProgramInfo | null {
  if (!isObj(v) || !text(v.name)) return null;
  const category = CATEGORIES.find((c) => c === v.category);
  const scope = SCOPES.find((s) => s === v.scope);
  if (!category || !scope || !optText(v.version) || !optText(v.publisher)) return null;
  if (!(v.installDate === null || (typeof v.installDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.installDate)))) return null;
  if (!(v.sizeBytes === null || (nonNegInt(v.sizeBytes) && v.sizeBytes > 0))) return null;
  if (!(v.bits === null || v.bits === 32 || v.bits === 64)) return null;
  // Programas do usuário atual não têm "bits" informados.
  if (scope === "user" && v.bits !== null) return null;
  return {
    name: v.name,
    version: v.version,
    publisher: v.publisher,
    installDate: v.installDate,
    sizeBytes: v.sizeBytes,
    category,
    scope,
    bits: v.bits,
  };
}

export function parseProgramReport(v: unknown): ProgramReport | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !nonNegInt(v.skipped) || !Array.isArray(v.programs)) return null;
  if (!optText(v.computer)) return null;
  const programs: ProgramInfo[] = [];
  for (const p of v.programs) {
    const parsed = parseProgram(p);
    if (!parsed) return null;
    programs.push(parsed);
  }
  return { readAtMs: v.readAtMs, computer: v.computer, programs, skipped: v.skipped };
}
