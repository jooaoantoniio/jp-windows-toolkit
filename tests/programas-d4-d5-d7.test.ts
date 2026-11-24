// D4 (CPU-Z) e D5 (HWMonitor): validação da resposta do backend e garantias de segurança
// (abrir só com assinatura válida do fabricante; nunca alterar o BCD; sem argumentos).
import { readFileSync } from "node:fs";
import { parseAppCheck } from "../src/modules/uteis/appkit/api";
import { APP_CATALOG } from "../src/modules/uteis/data/appCatalog";
import { WINGET_PACKAGES } from "../src/modules/uteis/data/packApps";
import { PROGRAM_PAGES } from "../src/modules/uteis/data/programPages";
import { SECTIONS } from "../src/core/registry";
import { UTILITY_TOOLS } from "../src/core/catalog/utilityTools";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");
const NL = String.fromCharCode(10);
const noComments = (src: string) => src.split(NL).filter((l) => !l.trim().startsWith("//")).join(NL);

const ok = { found: true, path: "C:/Program Files/CPUID/CPU-Z/cpuz.exe", version: "3.01", location: "program-files", trusted: true, reason: null };
check("resposta válida é aceita", parseAppCheck(ok)?.trusted === true);
check("não encontrado é aceito", parseAppCheck({ found: false, path: null, version: null, location: null, trusted: false, reason: null })?.found === false);
check("arquivo não confiável com motivo é aceito", parseAppCheck({ ...ok, trusted: false, reason: "assinatura inválida" })?.trusted === false);
check("local desconhecido é recusado", parseAppCheck({ ...ok, location: "desktop" }) === null);
check("encontrado sem caminho é recusado", parseAppCheck({ ...ok, path: null }) === null && parseAppCheck({ ...ok, path: " " }) === null);
check("confiável sem arquivo é recusado", parseAppCheck({ found: false, path: null, version: null, location: null, trusted: true, reason: null }) === null);
check("não encontrado com caminho é recusado", parseAppCheck({ ...ok, found: false }) === null);
check("não-objeto é recusado", parseAppCheck(null) === null && parseAppCheck("x") === null);
check("campo extra não chega à interface", !("args" in (parseAppCheck({ ...ok, args: "/x" }) ?? {})));

// Backend
const rust = read("src-tauri/src/modules/uteis/appkit/mod.rs").split("#[cfg(test)]")[0];
const code = noComments(rust);
check("lista fixa: cpuz e hwmonitor", ["cpuz", "hwmonitor"].every((id) => code.includes(`id: "${id}"`)));
check("CPU-Z e HWMonitor exigem a assinatura da CPUID", (code.match(/signers: &\["CPUID"\]/g) ?? []).length === 2);
check("só abre com assinatura confiável", code.includes("if !check.trusted") && code.includes('"UNTRUSTED"'));
check("uma única chamada de processo, sem argumentos", (code.match(/Command::new/g) ?? []).length === 1 && !code.includes(".arg("));
check("o app não altera arquivos nem o BCD", !/remove_file|remove_dir|fs::write|bcdedit|bcdboot/.test(code));
check("comandos recebem só o id de uma lista fixa", /fn check_app\(id: String\)/.test(code) && /fn launch_app\(app: AppHandle, id: String\)/.test(code) && code.includes("spec_for(id)"));
check("a interface envia só o id", /invoke<unknown>\(command, \{ id \}\)/.test(read("src/modules/uteis/appkit/api.ts")));

// Instalação (só CPU-Z e HWMonitor, pelo winget com hash conferido)
const pk = noComments(read("src-tauri/src/modules/uteis/packapps/mod.rs").split("#[cfg(test)]")[0]);
check("CPU-Z e HWMonitor estão na tabela do winget (Rust e interface)", pk.includes('("cpuz", "CPUID.CPU-Z")') && pk.includes('("hwmonitor", "CPUID.HWMonitor")') && WINGET_PACKAGES.some((p) => p.appId === "cpuz" && p.wingetId === "CPUID.CPU-Z") && WINGET_PACKAGES.some((p) => p.appId === "hwmonitor" && p.wingetId === "CPUID.HWMonitor"));

// Telas e especificações
const d = SECTIONS.find((s) => s.id === "uteis")!;
for (const id of ["cpuz", "hwmonitor"]) {
  const cfg = PROGRAM_PAGES[id];
  const spec = UTILITY_TOOLS[id];
  check(`${id}: configuração, especificação e programa do catálogo existem`, Boolean(cfg && spec && APP_CATALOG[id]) && cfg.appId === id);
  check(`${id}: cartão disponível`, d.features.find((f) => f.id === id)?.status === "disponivel");
  check(`${id}: especificação proíbe abrir sem assinatura válida`, spec.neverDoes.some((n) => /sem assinatura válida/.test(n)));
  check(`${id}: tem passos de orientação`, cfg.steps.length >= 4);
}
check("HWMonitor: o app não lê sensores", /não lê nem mostra temperaturas/.test(PROGRAM_PAGES.hwmonitor.openMessage));
const page = read("src/modules/uteis/pages/ProgramPage.tsx");
check("a tela pede confirmação para abrir e para instalar", page.includes('confirm === "open"') && page.includes('confirm === "install"'));
check("abrir só fica disponível com assinatura válida", /const ready = c\?\.found === true && c\.trusted/.test(page) && /ready \? \(/.test(page));
check("instalar só aparece para programas do winget", page.includes("config.wingetInstall"));
check("as duas funções usam a tela comum", ["cpuz", "hwmonitor"].every((id) => new RegExp(`${id}: ProgramPage`).test(read("src/modules/uteis/module.ts"))));

process.exit(fail ? 1 : 0);
