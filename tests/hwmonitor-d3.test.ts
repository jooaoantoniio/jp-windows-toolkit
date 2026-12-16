// B9 (HWMonitor): validação da resposta do backend e garantias de segurança
// (abrir só com assinatura válida do fabricante; nunca alterar o BCD; sem argumentos).
import { readFileSync } from "node:fs";
import { parseAppCheck } from "../src/modules/sistema/appkit/api";
import { APP_CATALOG } from "../src/core/catalog/appCatalog";
import { WINGET_PACKAGES } from "../src/core/services/packapps/packApps";
import { PROGRAM_PAGES } from "../src/modules/sistema/data/programPages";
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

const ok = { found: true, path: "C:/Program Files/CPUID/HWMonitor/hwmonitor.exe", version: "3.01", location: "program-files", trusted: true, reason: null };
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
check("lista fixa: só hwmonitor (CPU-Z removido; o B1 já mostra o hardware)", code.includes('id: "hwmonitor"') && !code.includes('id: "cpuz"'));
check("HWMonitor exige a assinatura da CPUID", (code.match(/signers: &\["CPUID"\]/g) ?? []).length === 1);
check("só abre com assinatura confiável", code.includes("if !check.trusted") && code.includes('"UNTRUSTED"'));
check("uma única chamada de processo, sem argumentos", (code.match(/Command::new/g) ?? []).length === 1 && !code.includes(".arg("));
check("o app não altera arquivos nem o BCD", !/remove_file|remove_dir|fs::write|bcdedit|bcdboot/.test(code));
check("comandos recebem só o id de uma lista fixa", /fn check_app\(id: String\)/.test(code) && /fn launch_app\(app: AppHandle, id: String\)/.test(code) && code.includes("spec_for(id)"));
check("a interface envia só o id", /invoke<unknown>\(command, \{ id \}\)/.test(read("src/modules/sistema/appkit/api.ts")));

// Instalação (HWMonitor pelo winget com hash conferido)
const pk = noComments(read("src-tauri/src/modules/uteis/packapps/mod.rs").split("#[cfg(test)]")[0]);
check("HWMonitor está na tabela do winget (Rust e interface) e o CPU-Z saiu", pk.includes('("hwmonitor", "CPUID.HWMonitor")') && !pk.includes("cpuz") && WINGET_PACKAGES.some((p) => p.appId === "hwmonitor" && p.wingetId === "CPUID.HWMonitor") && !WINGET_PACKAGES.some((p) => p.appId === "cpuz"));

// Telas e especificações
const d = SECTIONS.find((s) => s.id === "sistema")!;
for (const id of ["hwmonitor"]) {
  const cfg = PROGRAM_PAGES[id];
  const spec = UTILITY_TOOLS[id];
  check(`${id}: configuração, especificação e programa do catálogo existem`, Boolean(cfg && spec && APP_CATALOG[id]) && cfg.appId === id);
  check(`${id}: cartão disponível`, d.features.find((f) => f.id === id)?.status === "disponivel");
  check(`${id}: especificação proíbe abrir sem assinatura válida`, spec.neverDoes.some((n) => /sem assinatura válida/.test(n)));
  check(`${id}: tem passos de orientação`, cfg.steps.length >= 4);
}
check("HWMonitor: o app não lê sensores", /não lê nem mostra temperaturas/.test(PROGRAM_PAGES.hwmonitor.openMessage));
const page = read("src/modules/sistema/pages/ProgramPage.tsx");
check("a tela pede confirmação para abrir e para instalar", page.includes('confirm === "open"') && page.includes('confirm === "install"'));
check("abrir só fica disponível com assinatura válida", /const ready = c\?\.found === true && c\.trusted/.test(page) && /ready \? \(/.test(page));
check("instalar só aparece para programas do winget", page.includes("config.wingetInstall"));
check("HWMonitor usa a tela comum; CPU-Z não tem mais cartão nem configuração", /hwmonitor: ProgramPage/.test(read("src/modules/sistema/module.ts")) && !d.features.some((f) => f.id === "cpuz") && !PROGRAM_PAGES.cpuz && !UTILITY_TOOLS.cpuz && !APP_CATALOG.cpuz);

process.exit(fail ? 1 : 0);
