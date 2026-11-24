// Programas incluídos no app (AnyDesk e 3DP Chip): resposta do backend e garantias de segurança do código.
import { readFileSync, statSync } from "node:fs";
import { parseOpened } from "../src/core/embedded/api";
import { EMBEDDED_PROGRAMS } from "../src/core/embedded/embeddedPrograms";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const ok = { id: "anydesk", name: "AnyDesk", path: "C:/Users/x/Downloads/JP Windows Toolkit/AnyDesk-6.0.6.exe", bytes: 3668944, signer: EMBEDDED_PROGRAMS.anydesk.signer, version: "6.0.6" };
check("resposta válida é aceita", parseOpened(ok, "anydesk")?.bytes === 3668944);
check("id diferente do pedido é recusado", parseOpened(ok, "3dp-chip") === null);
check("assinante diferente é recusado", parseOpened({ ...ok, signer: "Outra Empresa" }, "anydesk") === null && parseOpened({ ...ok, signer: undefined }, "anydesk") === null);
check("tamanho e caminho inválidos são recusados", parseOpened({ ...ok, bytes: 0 }, "anydesk") === null && parseOpened({ ...ok, path: " " }, "anydesk") === null);
check("não-objeto é recusado", parseOpened(null, "anydesk") === null && parseOpened("x", "anydesk") === null);
check("campo extra não chega à interface", !("password" in (parseOpened({ ...ok, password: "1" }, "anydesk") ?? {})));

// Backend
const raw = read("src-tauri/src/shared/embedded.rs");
const code = raw.split("#[cfg(test)]")[0].split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
check("os dois executáveis estão embutidos no binário", code.includes('include_bytes!("../../embedded/AnyDesk-6.0.6.exe")') && code.includes('include_bytes!("../../embedded/3DP_Chip_v2609.exe")'));
check("os arquivos incluídos existem", statSync("src-tauri/embedded/AnyDesk-6.0.6.exe").size > 1_000_000 && statSync("src-tauri/embedded/3DP_Chip_v2609.exe").size > 1_000_000);
check("assinantes exigidos = os da interface", code.includes(`"${EMBEDDED_PROGRAMS.anydesk.signer}"`) && code.includes(`"${EMBEDDED_PROGRAMS["3dp-chip"].signer}"`));
check("o comando recebe só o id (sem caminho nem argumentos)", /fn open_embedded_program\(app: AppHandle, id: String\)/.test(code));
check("o destino vem do perfil do usuário", code.includes("installer_download::target_folder()"));
check("abre sem executar processo próprio nem argumentos", !code.includes("Command::new") && !/\.arg\(/.test(code));
check("só abre depois de conferir a assinatura (apaga o que não passa)", code.indexOf("if !v.trusted") !== -1 && code.indexOf("if !v.trusted") < code.indexOf("rename(") && code.includes("remove_file(&temp)"));
check("comando registrado no backend", read("src-tauri/src/lib.rs").includes("embedded::open_embedded_program") && read("src-tauri/src/shared/mod.rs").includes("pub mod embedded;"));
check("a interface só chama open_embedded_program", /invoke<unknown>\("open_embedded_program", \{ id \}\)/.test(read("src/core/embedded/api.ts")));

// Telas
check("AnyDesk e 3DP Chip usam o painel dos programas incluídos", read("src/modules/manutencao/pages/AnydeskPage.tsx").includes('<EmbeddedProgramPanel id="anydesk"') && read("src/modules/manutencao/pages/BuscarDriversPage.tsx").includes('<EmbeddedProgramPanel id="3dp-chip"'));

process.exit(fail ? 1 : 0);
