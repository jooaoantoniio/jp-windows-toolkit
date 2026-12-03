// C3 — AnyDesk: validação da resposta do download, link oficial e garantias de segurança do código.
import { readFileSync } from "node:fs";
import { parseDownload } from "../src/modules/manutencao/anydesk/api";
import { ANYDESK_PAGE, ANYDESK_SIGNER, INSTALL_STEPS, validateAnydeskLink } from "../src/modules/manutencao/data/anydesk";
import { MAINTENANCE_TOOL_SPECS } from "../src/core/catalog/maintenanceActions";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const HASH = "A".repeat(64);
const ok = { path: "C:/Users/x/Downloads/JP Windows Toolkit/AnyDesk.exe", bytes: 8553912, sha256: HASH, signer: ANYDESK_SIGNER };
check("resposta válida é aceita", parseDownload(ok)?.bytes === 8553912);
check("assinante diferente é recusado", parseDownload({ ...ok, signer: "Outra Empresa" }) === null && parseDownload({ ...ok, signer: undefined }) === null);
check("SHA-256 inválido é recusado", parseDownload({ ...ok, sha256: "abc" }) === null && parseDownload({ ...ok, sha256: "a".repeat(64) }) === null);
check("tamanho inválido é recusado", parseDownload({ ...ok, bytes: 0 }) === null && parseDownload({ ...ok, bytes: -5 }) === null);
check("caminho vazio é recusado", parseDownload({ ...ok, path: "  " }) === null);
check("não-objeto é recusado", parseDownload(null) === null && parseDownload("x") === null);
check("campo extra não chega à interface", !("password" in (parseDownload({ ...ok, password: "123" }) ?? {})));

check("página oficial: HTTPS e domínio anydesk.com", validateAnydeskLink(ANYDESK_PAGE.url).valid);
check("domínios parecidos são recusados", ["https://anydesk.com.evil.net/", "https://www.anydesk.com.br/", "http://anydesk.com/", "https://anydesk-download.com/"].every((u) => !validateAnydeskLink(u).valid));

// Backend
const rust = read("src-tauri/src/modules/manutencao/anydesk/mod.rs").split("#[cfg(test)]")[0];
const code = rust.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
check("download só do endereço oficial fixo (HTTPS)", code.includes('"https://download.anydesk.com/AnyDesk.exe"'));
check("assinante exigido = o da interface", code.includes(`"${ANYDESK_SIGNER}"`));
const shared = read("src-tauri/src/shared/installer_download.rs")
  .split("#[cfg(test)]")[0]
  .split(String.fromCharCode(10))
  .filter((l) => !l.trim().startsWith("//"))
  .join(String.fromCharCode(10));
check("o backend nunca executa o instalador", !code.includes("Command::new") && !shared.includes("Command::new") && !/Start-Process|Invoke-Expression/.test(code + shared));
check("arquivo inválido é descartado (remove o temporário)", shared.includes("remove_file(&temp)"));
check("comandos não recebem endereço nem caminho da interface", /fn download_anydesk\(app: AppHandle, state/.test(code) && /fn open_anydesk_folder\(app: AppHandle\)/.test(code));
check("o destino vem do perfil do usuário (Downloads)", shared.includes("USERPROFILE") && shared.includes('"Downloads"'));
check("não toca em senhas nem configuração do AnyDesk", !/password|senha|system\.conf|AppData|ad\.anynet/i.test(code));
check("a interface só chama o download e abrir pasta", /invoke<unknown>\("download_anydesk"\)/.test(read("src/modules/manutencao/anydesk/api.ts")) && /invoke<unknown>\("open_anydesk_folder"\)/.test(read("src/modules/manutencao/anydesk/api.ts")));

// Interface e especificação
const page = read("src/modules/manutencao/pages/AnydeskPage.tsx");
check("não há campo para digitar senha", !/<input/i.test(page));
check("painel \"Como instalar e usar\" com o passo a passo do instalador", page.includes("INSTALL_STEPS") && INSTALL_STEPS.length === 8 && INSTALL_STEPS[0].title === "Abra o instalador do AnyDesk." && INSTALL_STEPS[7].title === "Clique em Aceitar & Instalar.");
check("atualizações automáticas desabilitadas e impressora/beta desmarcadas", INSTALL_STEPS[4].lines?.includes("✅ Desabilitar as atualizações automáticas") === true && INSTALL_STEPS.some((s) => /impressora AnyDesk, deixe desmarcado/.test(s.title)) && INSTALL_STEPS.some((s) => /Versão beta, deixe desmarcado/.test(s.title)));
check("sem os painéis de segurança e de regras", !page.includes("Segurança no acesso remoto") && !page.includes("RulesPanels"));
const spec = MAINTENANCE_TOOL_SPECS.anydesk;
check("especificação: abrir o incluído, baixar e abrir pasta (sem senha/ID/unattended)", spec.actions.map((a) => a.id).join() === "abrir-incluido,baixar,abrir-pasta");
check("especificação proíbe executar/instalar e mexer em senhas", spec.neverDoes.some((n) => /executar/.test(n)) && spec.neverDoes.some((n) => /senhas/.test(n)));

check("o download pede confirmação antes de baixar", page.includes("<ConfirmDialog") && page.includes("setConfirm(true)") && spec.actions.find((a) => a.id === "baixar")?.requiresConfirmation === true);

process.exit(fail ? 1 : 0);
