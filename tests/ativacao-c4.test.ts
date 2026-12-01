// B4 — Licença e Ativação (ativação): somente ativação oficial. Valida a resposta do backend e as garantias de segurança do código.
import { readFileSync } from "node:fs";
import { parseAttempt } from "../src/modules/sistema/activation/api";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

check("resposta válida é aceita", parseAttempt({ exitCode: 0, message: "ok" })?.exitCode === 0);
check("código de saída nulo é aceito", parseAttempt({ exitCode: null, message: "" })?.exitCode === null);
check("sem mensagem é recusada", parseAttempt({ exitCode: 0 }) === null);
check("código de saída inválido é recusado", parseAttempt({ exitCode: "0", message: "" }) === null && parseAttempt({ exitCode: 1.5, message: "" }) === null);
check("não-objeto é recusado", parseAttempt(null) === null && parseAttempt("x") === null);
check("campo extra não chega à interface", !("key" in (parseAttempt({ exitCode: 0, message: "", key: "AAAAA-BBBBB" }) ?? {})));
check("mensagem longa é cortada", (parseAttempt({ exitCode: 0, message: "x".repeat(5000) })?.message.length ?? 0) === 600);

// Backend: nenhum argumento sai da interface e só existe a ativação online (/ato).
const rust = read("src-tauri/src/modules/manutencao/activation/mod.rs").split("#[cfg(test)]")[0];
const code = rust.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
check("slmgr com argumentos fixos: só /ato", code.includes('["//Nologo", "slmgr.vbs", "/ato"]'));
check("nenhuma opção que instale chave, use KMS ou altere a licença", !/\/ipk|\/skms|\/upk|\/cpky|\/rilc|\/ckms|\/rearm/i.test(code));
check("sem PowerShell, download ou rede no backend", !/powershell|Invoke-|DownloadString|https?:\/\//i.test(code));
check("comandos recebem apenas a AppHandle (nada da interface)", /fn open_activation_settings\(app: AppHandle\)/.test(code) && /fn try_online_activation\(app: AppHandle\)/.test(code));
check("a ativação exige administrador", code.includes("ELEVATION_REQUIRED") && code.includes("is_elevated"));
check("a página de Configurações é fixa", code.includes('"ms-settings:activation"'));

// Interface: confirmação antes de ativar e a chave nunca é lida.
const page = read("src/modules/sistema/pages/AtivacaoPanels.tsx");
check("ativar pede confirmação (ConfirmDialog)", page.includes("<ConfirmDialog") && /onClick=\{\(\) => setConfirm\("activate"\)\}/.test(page) && /onClick=\{\(\) => setConfirm\("edition"\)\}/.test(page));
check("não há campo para digitar chave", !/<input/i.test(page));
check("tela diz que a chave nunca é exibida", page.includes("nunca é lida, exibida ou registrada"));
const spec = read("src/core/catalog/maintenanceActions.ts");
check("regras proíbem bypass e KMS de terceiros", /bypass, emuladores KMS/.test(spec));


// Troca de edição Home → Pro: chave genérica fixa, só em Home, com confirmação e administrador; não ativa.
check("troca de edição: changepk com a chave fixa no backend", code.includes("PRO_EDITION_CHANGE_KEY") && code.includes("\"changepk.exe\"") && code.includes("\"/ProductKey\""));
check("troca de edição só roda em Windows Home (Core)", code.includes("check_upgradable") && code.includes("Some(\"Core\") => Ok(())"));
check("troca de edição exige administrador", /fn change_edition_to_pro[\s\S]*?ELEVATION_REQUIRED/.test(code));
check("a chave genérica não é registrada no console", !/emit_log\([^;]*PRO_EDITION_CHANGE_KEY/.test(code));
check("a interface não envia chave nem edição ao backend", /invoke<unknown>\("change_edition_to_pro"\)/.test(read("src/modules/sistema/activation/api.ts")));
check("troca de edição pede confirmação com aviso de que NÃO ativa", page.includes("confirm === \"edition\"") && /NÃO ativa o Windows/.test(page));
check("troca de edição fica bloqueada quando já é Pro", page.includes("Já é Pro"));

process.exit(fail ? 1 : 0);
