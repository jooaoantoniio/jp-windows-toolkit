import { buildResult, type ValidationCheck, type ValidationResult } from "./types";

const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const INVALID_CHARS = /[<>:"|?*\u0000-\u001f]/;
const PROTECTED_FOLDERS = ["windows", "program files", "program files (x86)", "programdata"];
const MAX_PATH = 260;

interface DestinationOptions {
  /**
   * Unidade onde o Windows está instalado ("D" ou "D:"), lida do sistema.
   * Sem valor, a unidade é tratada como NÃO identificada: nunca se presume "C:".
   */
  systemDrive?: string | null;
}

/** Normaliza "d", "D:" → "D". Valores fora do formato contam como não identificados. */
function normalizeDrive(value: string | null | undefined): string | null {
  const m = /^([A-Za-z]):?$/.exec((value ?? "").trim());
  return m ? m[1].toUpperCase() : null;
}

/**
 * Valida localmente (somente texto) um caminho de destino para backup.
 * Não verifica se a pasta existe nem acessa o disco.
 */
export function validateDestinationPath(input: string, options: DestinationOptions = {}): ValidationResult {
  const systemDrive = normalizeDrive(options.systemDrive);
  const raw = input.trim();
  if (!raw) {
    return buildResult([{ label: "Caminho informado", status: "error", detail: "Informe uma pasta de destino." }]);
  }

  const checks: ValidationCheck[] = [];
  const drive = /^([a-zA-Z]):\\/.exec(raw);
  const unc = /^\\\\[^\\]+\\[^\\]+/.test(raw);

  if (!drive && !unc) {
    checks.push({
      label: "Caminho absoluto",
      status: "error",
      detail: "Use o formato D:\\Pasta ou \\\\servidor\\compartilhamento.",
    });
    return buildResult(checks);
  }
  checks.push({ label: "Caminho absoluto", status: "ok", detail: drive ? `Unidade ${drive[1].toUpperCase()}:` : "Caminho de rede" });

  // Segmentos depois da unidade (ou do \\servidor\compartilhamento).
  const rest = drive ? raw.slice(3) : raw.slice(2).split("\\").slice(2).join("\\");
  const segments = rest.split("\\").filter(Boolean);

  const badSegment = segments.find((s) => INVALID_CHARS.test(s) || /[ .]$/.test(s));
  checks.push(
    badSegment
      ? { label: "Caracteres válidos", status: "error", detail: `Nome inválido: "${badSegment}".` }
      : { label: "Caracteres válidos", status: "ok" },
  );

  const reserved = segments.find((s) => RESERVED_NAMES.test(s));
  checks.push(
    reserved
      ? { label: "Sem nomes reservados do Windows", status: "error", detail: `"${reserved}" é reservado.` }
      : { label: "Sem nomes reservados do Windows", status: "ok" },
  );

  const first = segments[0]?.toLowerCase();
  checks.push(
    drive && first && PROTECTED_FOLDERS.includes(first)
      ? { label: "Fora de pastas do sistema", status: "error", detail: `Não use "${segments[0]}" como destino.` }
      : { label: "Fora de pastas do sistema", status: "ok" },
  );

  checks.push(
    raw.length < MAX_PATH
      ? { label: "Comprimento do caminho", status: "ok" }
      : { label: "Comprimento do caminho", status: "error", detail: `Máximo de ${MAX_PATH - 1} caracteres.` },
  );

  if (!drive) {
    // Caminho de rede: não está em nenhum disco local.
    checks.push({ label: "Unidade diferente da do sistema", status: "ok", detail: "Caminho de rede" });
  } else if (!systemDrive) {
    checks.push({
      label: "Unidade diferente da do sistema",
      status: "warning",
      detail:
        "Unidade do Windows não identificada: confirme que o destino não está no disco que será formatado.",
    });
  } else if (drive[1].toUpperCase() === systemDrive) {
    checks.push({
      label: "Unidade diferente da do sistema",
      status: "warning",
      detail: `Destino na unidade ${systemDrive}:, onde o Windows está instalado: será apagado se esta unidade for formatada. Prefira um disco externo.`,
    });
  } else {
    checks.push({
      label: "Unidade diferente da do sistema",
      status: "ok",
      detail: `Windows em ${systemDrive}:`,
    });
  }

  return buildResult(checks);
}
