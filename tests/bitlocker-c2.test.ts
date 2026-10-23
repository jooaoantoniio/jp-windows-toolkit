// C2 — BitLocker Check: validação, situação por unidade, orientações, texto salvo, fluxo, tela e conferências do
// código (somente leitura; nunca chaves ou senhas). Dados sintéticos no MESMO formato da leitura real: a leitura
// real exige administrador e é testada no Rust (teste ignorado `leitura_real_como_administrador`).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { readBitlocker, type BitlockerResult } from "../src/bitlocker/api";
import type { BitlockerVolume } from "../src/bitlocker/types";
import { parseBitlockerReport } from "../src/bitlocker/validate";
import { bitlockerFileName, buildBitlockerReport, formatTips, hasRecoveryKey, loadBitlocker, stateText, volumeState, type BitlockerLogger } from "../src/bitlocker/view";
import { FeatureContext } from "../src/components/feature/FeatureContext";
import { SECTIONS } from "../src/data/sections";
import { FEATURE_PAGES } from "../src/features";
import { BitlockerPage } from "../src/features/manutencao/BitlockerPage";
import { LogProvider } from "../src/logging/LogProvider";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const vol = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  drive: "C:", protection: "on", conversion: "encrypted", percent: 100, method: "XTS-AES-256", lock: "unlocked", protectors: ["tpm", "recovery-password"], ...extra,
});
const off = (drive = "D:") => vol({ drive, protection: "off", conversion: "decrypted", percent: 0, method: null, protectors: [] });
const rep = (volumes: unknown[], extra: Record<string, unknown> = {}) => ({ readAtMs: 1_792_713_600_000, computer: "PC-TESTE", volumes, failed: 0, ...extra });
const v = (extra: Record<string, unknown> = {}) => parseBitlockerReport(rep([vol(extra)]))!.volumes[0] as BitlockerVolume;

console.log("--- Validação ---");
const ok = parseBitlockerReport(rep([vol(), off()]));
check("leitura completa aceita", ok?.volumes.length === 2 && ok.computer === "PC-TESTE");
check("unidade sem criptografia (método nulo) aceita", ok?.volumes[1].method === null && ok.volumes[1].protectors.length === 0);
check("lista vazia é uma resposta válida", parseBitlockerReport(rep([]))?.volumes.length === 0);
check("unidade que falhou é contada", parseBitlockerReport(rep([], { failed: 2 }))?.failed === 2);
check("senha/chave enviadas por engano nunca são repassadas", !JSON.stringify(parseBitlockerReport(rep([vol({ recoveryPassword: "111111-222222-333333-444444-555555-666666-777777-888888", numericalPassword: "123456", key: "SEGREDO" })]))).match(/111111|123456|SEGREDO/));
for (const [name, val] of [
  ["resposta nula", null],
  ["letra inválida", rep([vol({ drive: "C" })])],
  ["proteção inventada", rep([vol({ protection: "talvez" })])],
  ["conversão inventada", rep([vol({ conversion: "meio" })])],
  ["percentual > 100", rep([vol({ percent: 120 })])],
  ["bloqueio inventado", rep([vol({ lock: "semi" })])],
  ["protetor inventado", rep([vol({ protectors: ["tpm", "chave-mestra"] })])],
  ["protetor como texto", rep([vol({ protectors: "tpm" })])],
  ["protegido mas sem criptografia", rep([vol({ conversion: "decrypted", method: null })])],
  ["sem criptografia mas com método", rep([vol({ protection: "off", conversion: "decrypted", method: "AES-128" })])],
  ["unidade repetida", rep([vol(), vol()])],
  ["computador vazio", rep([], { computer: "" })],
] as [string, unknown][]) {
  check(`recusada: ${name}`, parseBitlockerReport(val) === null);
}

console.log("--- Situação por unidade ---");
check("criptografado e protegido", volumeState(v()) === "protected");
check("criptografado com proteção desativada = suspenso", volumeState(v({ protection: "off" })) === "suspended");
check("sem criptografia", volumeState(v({ protection: "off", conversion: "decrypted", method: null, protectors: [] })) === "off");
check("criptografando", volumeState(v({ conversion: "encrypting", percent: 37 })) === "encrypting");
check("descriptografando", volumeState(v({ conversion: "decrypting", percent: 80 })) === "decrypting");
check("pausado", volumeState(v({ conversion: "encrypting-paused", percent: 12 })) === "paused" && volumeState(v({ conversion: "decrypting-paused", percent: 12 })) === "paused");
check("bloqueado prevalece sobre os demais", volumeState(v({ lock: "locked" })) === "locked");
check("estado desconhecido", volumeState(v({ protection: "unknown", conversion: "unknown", method: null })) === "unknown");
check("criptografado com proteção desconhecida não é dado como protegido", volumeState(v({ protection: "unknown" })) === "unknown");
check("texto mostra o percentual só durante a conversão", stateText(v({ conversion: "encrypting", percent: 37 })) === "Criptografando (37%)" && stateText(v()) === "Protegido");
check("chave de recuperação reconhecida pelo tipo do protetor", hasRecoveryKey(v()) && !hasRecoveryKey(v({ protectors: ["tpm"] })));

console.log("--- Orientações ---");
const tip = (volumes: unknown[], sys: string | null = "C:") => formatTips(parseBitlockerReport(rep(volumes))!, sys);
check("nada criptografado: sem chave necessária", tip([off("C:"), off("D:")]).length === 1 && tip([off("C:")])[0].includes("não exige chave de recuperação"));
check("com chave de recuperação cadastrada: confirmar onde está", tip([vol()]).some((t) => t.includes("Existe chave de recuperação cadastrada em C:") && t.includes("O app não exibe a chave")));
check("sem protetor de recuperação: alerta de risco", tip([vol({ protectors: ["tpm"] })]).some((t) => t.includes("NÃO há protetor de chave de recuperação")));
check("TPM: trocar placa-mãe pode exigir a chave", tip([vol()]).some((t) => t.includes("TPM") && t.includes("placa-mãe")));
check("sem TPM, não fala de TPM", !tip([vol({ protectors: ["password", "recovery-password"] })]).some((t) => t.includes("usa o TPM")));
check("suspenso: lembrar de retomar a proteção", tip([vol({ protection: "off" })]).some((t) => t.includes("suspensa")));
check("bloqueada: pedir a senha ao cliente", tip([vol({ lock: "locked" })]).some((t) => t.includes("bloqueada")));
check("conversão em andamento: não formatar", tip([vol({ conversion: "encrypting", percent: 10 })]).some((t) => t.includes("Não formate nem desligue")));
check("unidade do Windows criptografada: aviso de reinstalação", tip([vol()]).some((t) => t.includes("unidade do Windows (C:)")) && !tip([vol()], "D:").some((t) => t.includes("unidade do Windows")));

console.log("--- Texto salvo ---");
const text = buildBitlockerReport(ok!, "C:");
for (const part of ["BitLocker", "Computador: PC-TESTE", "- C: (Windows): Protegido", "Método de criptografia: XTS-AES-256", "Protetores: TPM, Senha de recuperação (chave numérica)", "- D:: Desativado", "Antes de formatar ou trocar hardware:", "nunca são lidas nem exibidas"]) {
  check(`texto contém "${part}"`, text.includes(part), text);
}
check("texto de unidade com falha informa a quantidade", buildBitlockerReport(parseBitlockerReport(rep([vol()], { failed: 1 }))!, "C:").includes("1 unidade(s) não puderam ser lidas"));
check("texto sem unidades informa", buildBitlockerReport(parseBitlockerReport(rep([]))!, "C:").includes("Nenhuma unidade encontrada"));
check("texto nunca inclui padrão de chave de recuperação", !/(\d{6}-){7}\d{6}/.test(text));
check("nome do arquivo", /^BitLocker_PC-TESTE_\d{4}-\d{2}-\d{2}\.txt$/.test(bitlockerFileName(ok!)) && !/[\\/:*?"<>|]/.test(bitlockerFileName({ ...ok!, computer: "PC/..\\X:Y" })));

console.log("--- Fluxo de consulta ---");
const logs: string[] = [];
const logger: BitlockerLogger = {
  info: (m) => logs.push(`INFO ${m}`),
  success: (m) => logs.push(`OK ${m}`),
  warning: (m) => logs.push(`WARN ${m}`),
  error: (m) => logs.push(`ERR ${m}`),
};
{
  const r = await loadBitlocker(async () => ({ status: "ok", report: ok! }) as BitlockerResult, logger, "[C2]");
  check("consulta ok: estados no console, sem chaves", r.status === "ok" && logs.some((l) => l.startsWith("OK") && l.includes("C: Protegido") && l.includes("D: Desativado")) && logs.some((l) => l.includes("nenhuma chave de recuperação é lida")));
  logs.length = 0;
  const a = await loadBitlocker(async () => ({ status: "error", code: "ELEVATION_REQUIRED", message: "Administrador" }), logger, "[C2]");
  check("sem administrador: aviso (não erro), estado guarda o código", a.status === "error" && a.code === "ELEVATION_REQUIRED" && logs.some((l) => l.startsWith("WARN") && l.includes("ELEVATION_REQUIRED")) && !logs.some((l) => l.startsWith("ERR")));
  logs.length = 0;
  await loadBitlocker(async () => ({ status: "error", code: "NOT_SUPPORTED", message: "Home" }), logger, "[C2]");
  check("edição sem BitLocker: aviso", logs.some((l) => l.startsWith("WARN") && l.includes("NOT_SUPPORTED")));
  logs.length = 0;
  await loadBitlocker(async () => ({ status: "error", code: "TIMEOUT", message: "demorou" }), logger, "[C2]");
  check("falha real: erro no console", logs.some((l) => l.startsWith("ERR") && l.includes("TIMEOUT")));
  const u = await loadBitlocker(async () => ({ status: "unavailable", message: "Disponível apenas no aplicativo desktop." }), logger, "[C2]");
  check("indisponível não é erro", u.status === "unavailable");
}
check("navegador: nada é lido", (await readBitlocker()).status === "unavailable");

console.log("--- Tela ---");
const feature = SECTIONS.find((s) => s.id === "manutencao")!.features.find((f) => f.id === "bitlocker")!;
check("cartão: 'BitLocker Check', disponível, somente leitura", feature.title === "BitLocker Check" && feature.status === "disponivel" && feature.risk === "leitura");
check("tela registrada", FEATURE_PAGES["bitlocker"] === BitlockerPage);
const html = renderToStaticMarkup(
  createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature, runtime: "browser" } }, createElement(BitlockerPage))),
);
const plain = html.replace(/<[^>]+>/g, " ");
check("aviso: somente consulta e chaves nunca lidas", plain.includes("Somente consulta") && plain.includes("nunca são lidas, exibidas ou registradas"));
check("sem consulta: tabela explica e copiar/salvar/orientações não aparecem", plain.includes("Nenhuma unidade consultada") && !plain.includes("Copiar resumo") && !plain.includes("Antes de formatar"));

console.log("--- Código: segurança ---");
const rustFiles = ["mod", "parse"].map((f) => read(`src-tauri/src/bitlocker/${f}.rs`).replace(/\r\n/g, "\n"));
const rustCode = rustFiles.map((x) => x.split("#[cfg(test)]\nmod tests")[0]).join("\n");
// Script do PowerShell (constante do Rust).
const script = /const SCRIPT: &str = r#"([\s\S]*?)"#;/.exec(rustCode)?.[1] ?? "";
check("script fixo encontrado", script.includes("Win32_EncryptableVolume"));
const methods = [...script.matchAll(/-MethodName (\w+)/g)].map((m) => m[1]);
check("só métodos de LEITURA do WMI", methods.length === 6 && methods.every((m) => ["GetKeyProtectors", "GetKeyProtectorType", "GetProtectionStatus", "GetConversionStatus", "GetLockStatus", "GetEncryptionMethod"].includes(m)), methods.join(","));
for (const bad of ["NumericalPassword", "ExternalKey", "Disable", "Suspend", "Resume", "Pause", "Unlock", "Lock(", "Add-", "Remove-", "Set-", "Start-Process", "Invoke-Expression", "DownloadString", "Out-File", "Export", "Format-"]) {
  check(`script não contém ${bad}`, !script.replace(/GetLockStatus/g, "").includes(bad));
}
check("script não recebe dados externos (sem interpolação)", !/format!\(|\{\}/.test(script) && rustCode.includes("encode_command(SCRIPT)"));
check("PowerShell pelo caminho completo (System32), sem depender do PATH", /join\("System32"\)\.join\("WindowsPowerShell"\)/.test(rustCode));
check("sem administrador a consulta nem é iniciada", /is_elevated\)\.unwrap_or\(false\)[\s\S]{0,200}ELEVATION_REQUIRED/.test(rustCode));
check("limite de tempo", rustCode.includes("TIMEOUT") && rustCode.includes("child.kill()"));
check("sem janela de console", rustCode.includes("CREATE_NO_WINDOW"));
check("execução em thread de bloqueio", /read_bitlocker[\s\S]{0,200}spawn_blocking/.test(rustCode));
check("comando registrado", read("src-tauri/src/lib.rs").includes("bitlocker::read_bitlocker"));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');

process.exit(fail ? 1 : 0);
