// A5 — Pendrive Bootável (Rufus): validação da resposta do backend e garantias de segurança (abrir só com assinatura válida; nunca gravar dispositivos).
import { readFileSync } from "node:fs";
import { APP_CATALOG } from "../src/core/catalog/appCatalog";
import { UTILITY_TOOLS } from "../src/core/catalog/utilityTools";
import { parseRufusCheck } from "../src/modules/formatacao/rufus/api";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const ok = { found: true, path: "C:/Users/x/Downloads/rufus-4.15.exe", version: "4.15.2396", location: "downloads", trusted: true, reason: null };
check("resposta válida é aceita", parseRufusCheck(ok)?.trusted === true);
check("não encontrado é aceito", parseRufusCheck({ found: false, path: null, version: null, location: null, trusted: false, reason: null })?.found === false);
check("arquivo não confiável com motivo é aceito", parseRufusCheck({ ...ok, trusted: false, reason: "assinatura inválida" })?.trusted === false);
check("local desconhecido é recusado", parseRufusCheck({ ...ok, location: "desktop" }) === null);
check("encontrado sem caminho é recusado", parseRufusCheck({ ...ok, path: null }) === null && parseRufusCheck({ ...ok, path: "  " }) === null);
check("confiável sem arquivo é recusado", parseRufusCheck({ found: false, path: null, version: null, location: null, trusted: true, reason: null }) === null);
check("não encontrado com caminho é recusado", parseRufusCheck({ ...ok, found: false }) === null);
check("não-objeto é recusado", parseRufusCheck(null) === null && parseRufusCheck("x") === null);
check("campo extra não chega à interface", !("cmd" in (parseRufusCheck({ ...ok, cmd: "format c:" }) ?? {})));

const rust = read("src-tauri/src/modules/uteis/rufus/mod.rs").split("#[cfg(test)]")[0];
const code = rust.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
check("assinante exigido: Akeo Consulting", code.includes('const SIGNER: &str = "Akeo Consulting"'));
check("só abre com assinatura confiável", code.includes("if !check.trusted") && code.includes('"UNTRUSTED"'));
check("uma única chamada de processo (abrir o Rufus)", (code.match(/Command::new/g) ?? []).length === 1);
check("o app não formata nem grava dispositivos", !/Format-Volume|diskpart|Clear-Disk|DeviceIoControl|PhysicalDrive|fs::write|remove_file/.test(code));
check("comandos não recebem caminho da interface", /fn check_rufus\(\)/.test(code) && /fn launch_rufus\(app: AppHandle\)/.test(code));
check("a interface não envia argumentos ao backend", /invoke<unknown>\(command\)/.test(read("src/modules/formatacao/rufus/api.ts")));

const page = read("src/modules/formatacao/pages/RufusPanel.tsx");
check("abrir pede confirmação", page.includes('confirm === "open"') && page.includes('setConfirm("open")'));
check("instalar pede confirmação", page.includes('confirm === "install"') && page.includes('setConfirm("install")'));
check("a tela avisa que a gravação apaga o pendrive", /APAGA/.test(page) || /APAGADO/.test(page));
check("abrir só fica disponível com Rufus pronto (assinatura válida)", /ready \? \(/.test(page) && /const ready = c\?\.found === true && c\.trusted/.test(page));

const spec = UTILITY_TOOLS["pendrive-bootavel"];
check("especificação: nunca grava nem escolhe o dispositivo", spec.neverDoes.some((n) => /Formatar ou gravar/.test(n)) && spec.neverDoes.some((n) => /Escolher o dispositivo/.test(n)));
check("especificação: só abre com assinatura do autor", spec.safetyRules.some((r) => /Akeo Consulting/.test(r)));
check("página oficial do Rufus continua no catálogo", APP_CATALOG.rufus.officialUrl === "https://rufus.ie/pt_BR/");

process.exit(fail ? 1 : 0);
