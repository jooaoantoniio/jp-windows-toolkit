// A7 — Pack Apps: tabela de pacotes igual no Rust e na interface, detecção pelo inventário, validação da resposta e segurança.
import { readFileSync } from "node:fs";
import { APP_CATALOG } from "../src/core/catalog/appCatalog";
import { findInstalled, PACK_APPS, PACK_INSTALLER_SIGNERS, WINGET_PACKAGES } from "../src/core/services/packapps/packApps";
import { UTILITY_TOOLS } from "../src/core/catalog/utilityTools";
import { parsePackDownload, parsePackResult } from "../src/core/services/packapps/api";
import type { ProgramInfo } from "../src/core/services/programs/types";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

// Tabela: Rust = interface = programas do cartão A7
const rust = read("src-tauri/src/modules/uteis/packapps/mod.rs").split("#[cfg(test)]")[0];
const table = rust.slice(rust.indexOf("const PACKAGES"), rust.indexOf("];", rust.indexOf("const PACKAGES")));
const rustPairs = [...table.matchAll(/\("([a-z]+)",\s*"([A-Za-z0-9.-]+)"\)/g)].map((m) => `${m[1]}=${m[2]}`);
check("pacotes do Rust = pacotes da interface (A7 + Rufus do A5)", JSON.stringify(rustPairs) === JSON.stringify(WINGET_PACKAGES.map((p) => `${p.appId}=${p.wingetId}`)));
check("o Rufus não faz parte do pacote do A7", !PACK_APPS.some((p) => p.appId === "rufus") && WINGET_PACKAGES.some((p) => p.appId === "rufus"));
check("programas do pacote = programas do cartão A7", JSON.stringify(PACK_APPS.map((p) => p.appId)) === JSON.stringify(UTILITY_TOOLS["pack-apps"].apps));
check("todos existem no catálogo oficial", PACK_APPS.every((p) => APP_CATALOG[p.appId]));

// Detecção
const prog = (name: string, over: Partial<ProgramInfo> = {}): ProgramInfo => ({ name, version: "1.0", publisher: null, installDate: null, sizeBytes: null, category: "app", scope: "machine", bits: 64, ...over });
const list = [prog("Google Chrome", { version: "150.1" }), prog("Mozilla Firefox (x64 pt-BR)"), prog("Mozilla Maintenance Service"), prog("Google Chrome Remote Desktop Host"), prog("CCleaner"), prog("Foxit PDF Reader", { category: "update" })];
check("Chrome instalado é reconhecido com a versão", findInstalled("chrome", list).installed && findInstalled("chrome", list).version === "150.1");
check("Firefox (com sufixo de idioma) é reconhecido", findInstalled("firefox", list).installed);
check("'Mozilla Maintenance Service' não conta como Firefox", !findInstalled("firefox", [prog("Mozilla Maintenance Service")]).installed);
check("'Chrome Remote Desktop' não conta como Chrome", !findInstalled("chrome", [prog("Google Chrome Remote Desktop Host")]).installed);
check("CCleaner é reconhecido", findInstalled("ccleaner", list).installed);
check("entrada que não é programa (atualização) não conta", !findInstalled("foxit", list).installed);
check("Foxit Reader e Foxit PDF Reader são reconhecidos", findInstalled("foxit", [prog("Foxit Reader")]).installed && findInstalled("foxit", [prog("Foxit PDF Reader")]).installed);
check("programa desconhecido nunca é dado como instalado", !findInstalled("notepad", list).installed);

// Resposta do backend
const ok = { finishedAtMs: 1, cancelled: false, apps: [{ id: "chrome", status: "installed", exitCode: 0, message: "" }] };
check("resposta válida é aceita", parsePackResult(ok)?.apps.length === 1);
check("programa fora da lista é recusado", parsePackResult({ ...ok, apps: [{ id: "malware", status: "installed", exitCode: 0, message: "" }] }) === null);
check("status inválido é recusado", parsePackResult({ ...ok, apps: [{ id: "chrome", status: "x", exitCode: 0, message: "" }] }) === null);
check("programa repetido é recusado", parsePackResult({ ...ok, apps: [ok.apps[0], ok.apps[0]] }) === null);
check("código de saída inválido é recusado", parsePackResult({ ...ok, apps: [{ id: "chrome", status: "failed", exitCode: "1", message: "" }] }) === null);
check("campo extra não chega à interface", !("token" in (parsePackResult({ ...ok, apps: [{ ...ok.apps[0], token: "x" }] })?.apps[0] ?? {})));
check("mensagem longa é cortada", (parsePackResult({ ...ok, apps: [{ id: "chrome", status: "failed", exitCode: 1, message: "x".repeat(900) }] })?.apps[0].message.length ?? 0) === 300);

// Segurança do backend
const code = rust.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
check("ids são validados contra a lista fixa", code.includes("normalize_ids") && code.includes("PACKAGES"));
check("instalação exige administrador", code.includes("ELEVATION_REQUIRED") && code.includes("is_elevated"));
check("sem shell nem PowerShell; só o winget e o instalador oficial conferido como processos", !/cmd\.exe|powershell|Invoke-/.test(code) && (code.match(/Command::new/g) ?? []).length === 2);
check("o único endereço do módulo é o instalador oficial do CCleaner (HTTPS)", (code.match(/https?:\/\//g) ?? []).length === 1 && code.includes('"https://download.ccleaner.com/ccsetup.exe"'));
check("o instalador oficial só roda com assinatura confiável", code.includes("if !verdict.trusted") && code.includes("verify_signature"));
check("o download passa pelo módulo comum com conferência de assinatura", code.includes("installer_download::download(spec)"));
check("só o CCleaner tem instalador alternativo", /"ccleaner" => Some\(&CCLEANER_INSTALLER\)/.test(code) && (code.match(/=> Some\(&/g) ?? []).length === 1);
check("assinantes do CCleaner: Rust = interface", /CCLEANER_SIGNERS: \[&str; 2\] = \["Gen Digital Inc\.", "Piriform Software Ltd"\]/.test(code) && JSON.stringify(PACK_INSTALLER_SIGNERS.ccleaner) === JSON.stringify(["Gen Digital Inc.", "Piriform Software Ltd"]));
check("a interface envia só o id ao baixar e executar o instalador", /invoke<unknown>\("download_pack_installer", \{ id \}\)/.test(read("src/core/services/packapps/api.ts")) && /invoke<unknown>\("run_pack_installer", \{ id \}\)/.test(read("src/core/services/packapps/api.ts")));
check("não ignora a verificação de hash nem usa o winget com argumentos perigosos", !/ignore-security-hash|--force|--override|--custom/.test(code));

// Instalador oficial: validação da resposta
const dlOk = { path: "C:/Users/x/Downloads/JP Windows Toolkit/ccsetup.exe", bytes: 88427352, sha256: "A".repeat(64), signer: "Gen Digital Inc." };
check("resposta do download válida é aceita", parsePackDownload(dlOk, "ccleaner")?.bytes === 88427352);
check("assinante fora da lista é recusado", parsePackDownload({ ...dlOk, signer: "Outra Empresa" }, "ccleaner") === null);
check("programa sem instalador alternativo é recusado", parsePackDownload(dlOk, "chrome") === null);
check("SHA-256 inválido é recusado", parsePackDownload({ ...dlOk, sha256: "abc" }, "ccleaner") === null);
check("tamanho inválido é recusado", parsePackDownload({ ...dlOk, bytes: 0 }, "ccleaner") === null);
check("campo extra não chega à interface", !("token" in (parsePackDownload({ ...dlOk, token: "x" }, "ccleaner") ?? {})));
check("o winget é chamado pelo caminho completo (WindowsApps)", code.includes('join("winget.exe")') && code.includes("WindowsApps"));
check("não ignora a verificação de hash do winget", !/ignore-security-hash|--force|--override|--custom/.test(code));
check("a interface envia só ids ao comando", /invoke<unknown>\("install_pack", \{ ids \}\)/.test(read("src/core/services/packapps/api.ts")));

// Interface
const page = read("src/modules/formatacao/pages/PackAppsPage.tsx");
check("instalar pede confirmação", page.includes("<ConfirmDialog") && page.includes("setConfirm(true)"));
check("só instala o que está marcado e não instalado", /stateOf\(p\.appId\)\?\.installed === false/.test(page));
check("sem verificação nada é oferecido para instalar", page.includes("st === null"));

process.exit(fail ? 1 : 0);
