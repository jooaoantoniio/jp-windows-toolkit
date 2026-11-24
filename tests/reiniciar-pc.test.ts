// Botão "Reiniciar PC": validação da resposta do backend e garantias de segurança (confirmação, prazo, cancelamento,
// nada forçado e nenhum dado da interface na linha de comando).
import { readFileSync } from "node:fs";
import { parseSeconds } from "../src/core/power/api";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");
const NL = String.fromCharCode(10);
const noComments = (src: string) => src.split(NL).filter((l) => !l.trim().startsWith("//")).join(NL);

check("prazo válido é aceito", parseSeconds({ seconds: 30 }) === 30);
check("prazo zero, negativo, fracionário ou enorme é recusado", [0, -5, 1.5, 601, 100000].every((s) => parseSeconds({ seconds: s }) === null));
check("resposta sem prazo ou não-objeto é recusada", parseSeconds({}) === null && parseSeconds(null) === null && parseSeconds("30") === null);

// Backend
const code = noComments(read("src-tauri/src/shared/power/mod.rs").split("#[cfg(test)]")[0]);
check("só o shutdown.exe do Windows, uma única chamada de processo", (code.match(/Command::new/g) ?? []).length === 1 && code.includes('"shutdown.exe"'));
check("reinício em 30 s, sem forçar o fechamento dos programas", code.includes('"/r".into()') && code.includes("DELAY_SECONDS") && !code.includes('"/f"'));
check("cancelamento usa shutdown /a", code.includes('vec!["/a".into()]'));
check("sem desligar, hibernar, máquina remota ou shell", !/"\/s"|"\/p"|"\/h"|"\/m"|cmd\.exe|powershell/.test(code));
check("os comandos não recebem dados da interface", /fn restart_pc\(app: AppHandle\)/.test(code) && /fn cancel_restart\(app: AppHandle\)/.test(code));
check("a interface não envia argumentos", /invoke<unknown>\("restart_pc"\)/.test(read("src/core/power/api.ts")) && /invoke\("cancel_restart"\)/.test(read("src/core/power/api.ts")));

// Interface
const app = read("src/core/App.tsx");
check("reiniciar pede confirmação (diálogo de perigo)", app.includes("<ConfirmDialog") && app.includes("setConfirmRestart(true)") && /danger\s/.test(app));
check("o reinício só é enviado depois de confirmar", /onConfirm=\{\(\) => void confirmAndRestart\(\)\}/.test(app));
check("no navegador o reinício não é enviado", app.includes('runtime !== "tauri"'));
check("clicar de novo durante o prazo cancela o reinício", app.includes("restartAt !== null") && app.includes("cancelRestart()"));
check("o botão mostra a contagem regressiva e o cancelamento", read("src/core/components/layout/Sidebar.tsx").includes("Cancelar reinício"));
check("não resta texto dizendo que o botão é apenas visual", !/apenas visual|ainda não está disponível nesta versão/.test(app));

process.exit(fail ? 1 : 0);
