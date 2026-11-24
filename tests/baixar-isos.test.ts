// A1 — Baixar ISOs: dados das fontes oficiais, estado da operação e abertura de links.
import { readFileSync } from "node:fs";
import { ISO_OPTIONS_VERIFIED_ON, WINDOWS_ISO_SOURCES } from "../src/modules/formatacao/data/windowsIsos";
import { openExternalLink } from "../src/core/launchers/externalLinks";
import { readSessionState, writeSessionState } from "../src/core/lib/sessionState";
import { validateOfficialSource } from "../src/core/lib/validation/officialSource";
import { openStateFromResult } from "../src/modules/formatacao/pages/BaixarIsosPage";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};

console.log("--- Fontes oficiais ---");
check("3 fontes (Win11 x64, Win11 Arm64, Win10)", JSON.stringify(WINDOWS_ISO_SOURCES.map((s) => s.id)) === JSON.stringify(["win11-x64", "win11-arm64", "win10"]));
check(`data de conferência registrada (${ISO_OPTIONS_VERIFIED_ON})`, /^\d{4}-\d{2}-\d{2}$/.test(ISO_OPTIONS_VERIFIED_ON));
for (const s of WINDOWS_ISO_SOURCES) {
  check(`${s.id}: página oficial válida`, validateOfficialSource(s.url).valid);
  check(`${s.id}: é página de download, não arquivo ISO`, s.url.includes("/software-download/") && !/\.iso($|\?)/i.test(s.url));
  check(`${s.id}: opções preenchidas (caminho, edição, arquitetura, idioma)`, Boolean(s.options.method && s.options.edition && s.options.architectures.length && s.options.language));
  check(`${s.id}: roteiro na página oficial`, s.pageSteps.length >= 3);
}
check("idiomas NÃO são listados pelo app (a Microsoft carrega a lista na página)", WINDOWS_ISO_SOURCES.every((s) => !("languages" in s.options)));
check("edições com o texto exato das páginas", WINDOWS_ISO_SOURCES[0].options.edition === "Windows 11 (ISO de várias edições para dispositivos x64)" && WINDOWS_ISO_SOURCES[1].options.edition === "Windows 11 (ISO de várias edições do Arm64)");
check("Win10 oferece 64 e 32 bits como referência", WINDOWS_ISO_SOURCES[2].options.architectures.length === 2);
check("Win10 avisa que a opção de pendrive apaga o dispositivo", WINDOWS_ISO_SOURCES[2].pageSteps.some((p) => /apaga/.test(p)));

console.log("--- Estado da operação: nunca 'download concluído' ---");
const opened = openStateFromResult("win11-x64", { ok: true }, new Date("2026-10-15T12:00:00Z"));
check("sucesso -> 'opened' (página aberta)", opened.status === "opened" && opened.sourceId === "win11-x64");
const failed = openStateFromResult("win10", { ok: false, code: "BLOCKED", message: "bloqueado" });
check("falha -> 'failed' com a mensagem", failed.status === "failed" && failed.message === "bloqueado");
const page = readFileSync("src/modules/formatacao/pages/BaixarIsosPage.tsx", "utf8");
check("tela não usa termos de download concluído", !/download (conclu|finaliz|realizad)|baixad[oa] com sucesso/i.test(page));
check("tela informa que o download não foi iniciado pelo app", /O download não foi iniciado pelo app/.test(page));

console.log("--- Estado preservado na sessão ---");
check("valor inicial quando não há estado", readSessionState("teste.x", "inicial") === "inicial");
writeSessionState("teste.x", "win10");
check("valor gravado é recuperado (simula sair e voltar à tela)", readSessionState("teste.x", "inicial") === "win10");
check("A1 usa estado de sessão para sistema, arquitetura e operação", ["a1.source", "a1.arch", "a1.open"].every((k) => page.includes(`"${k}"`)));

console.log("--- Abertura no navegador: bloqueio de pop-up vira falha ---");
const g = globalThis as Record<string, unknown>;
const url = WINDOWS_ISO_SOURCES[0].url;
g.window = { open: () => null };
const blocked = await openExternalLink(url, validateOfficialSource, "browser");
check("window.open retorna null -> BLOCKED (sem falso sucesso)", !blocked.ok && blocked.code === "BLOCKED");
const fakeWin: { opener: unknown } = { opener: "pagina-do-app" };
let calledWith: unknown[] = [];
g.window = { open: (...args: unknown[]) => ((calledWith = args), fakeWin) };
const okBrowser = await openExternalLink(url, validateOfficialSource, "browser");
check("janela aberta -> ok", okBrowser.ok);
check("vínculo com a página do app cortado (opener = null)", fakeWin.opener === null);
check("abre a URL oficial em nova aba", calledWith[0] === url && calledWith[1] === "_blank");
const invalid = await openExternalLink("https://www.microsoft.com.exemplo.net/x", validateOfficialSource, "browser");
check("endereço fora da lista recusado antes de abrir", !invalid.ok && invalid.code === "INVALID_TARGET");
const noId = await openExternalLink(url, validateOfficialSource, "tauri");
check("desktop sem identificador continua NOT_INTEGRATED", !noId.ok && noId.code === "NOT_INTEGRATED");
delete g.window;

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
