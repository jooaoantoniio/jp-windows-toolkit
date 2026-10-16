import { buildResult, type ValidationCheck, type ValidationResult } from "./types";

/**
 * Domínios aceitos como origem oficial de imagens do Windows.
 * A comparação é EXATA (não usa "termina com"), para evitar domínios como
 * "microsoft.com.exemplo.net" ou "falsomicrosoft.com".
 */
export const OFFICIAL_HOSTS: readonly string[] = [
  "www.microsoft.com",
  "microsoft.com",
  "go.microsoft.com",
  "software.download.prss.microsoft.com",
  "software-static.download.prss.microsoft.com",
];

/**
 * Valida localmente um endereço HTTPS contra uma lista de domínios permitidos.
 * Não faz nenhuma requisição de rede.
 */
export function validateHttpsUrl(input: string, allowedHosts: readonly string[], hostLabel: string): ValidationResult {
  const raw = input.trim();
  const checks: ValidationCheck[] = [];

  if (!raw) {
    return buildResult([{ label: "Endereço informado", status: "error", detail: "Cole um endereço para validar." }]);
  }

  if (/[\s\u0000-\u001f\u007f]/.test(raw)) {
    checks.push({ label: "Sem espaços ou caracteres de controle", status: "error" });
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    checks.push({ label: "Formato de URL válido", status: "error", detail: "Não foi possível interpretar o endereço." });
    return buildResult(checks);
  }
  checks.push({ label: "Formato de URL válido", status: "ok" });

  checks.push(
    url.protocol === "https:"
      ? { label: "Conexão segura (HTTPS)", status: "ok" }
      : { label: "Conexão segura (HTTPS)", status: "error", detail: `Protocolo "${url.protocol.replace(":", "")}" não é aceito.` },
  );

  const host = url.hostname.toLowerCase();
  checks.push(
    allowedHosts.includes(host)
      ? { label: hostLabel, status: "ok", detail: host }
      : { label: hostLabel, status: "error", detail: `"${host}" não está na lista de domínios permitidos.` },
  );

  checks.push(
    url.username || url.password
      ? { label: "Sem credenciais embutidas", status: "error", detail: "O endereço contém usuário/senha." }
      : { label: "Sem credenciais embutidas", status: "ok" },
  );

  checks.push(
    url.port === ""
      ? { label: "Porta padrão", status: "ok" }
      : { label: "Porta padrão", status: "error", detail: `Porta ${url.port} não é aceita.` },
  );

  return buildResult(checks);
}

/** Valida se um endereço é uma fonte oficial de imagens do Windows. */
export function validateOfficialSource(input: string): ValidationResult {
  const result = validateHttpsUrl(input, OFFICIAL_HOSTS, "Domínio oficial da Microsoft");
  if (!result.checks.some((c) => c.label === "Formato de URL válido" && c.status === "ok")) return result;

  const isIso = new URL(input.trim()).pathname.toLowerCase().endsWith(".iso");
  return buildResult([
    ...result.checks,
    {
      label: "Tipo de destino",
      status: "ok",
      detail: isIso ? "Arquivo .iso direto" : "Página da Microsoft (o download é feito pela própria página)",
    },
  ]);
}
