// Pasta de dados do WebView2: a janela é criada pelo código, com plano B de gravação (erro "diretório de dados").
import { readFileSync } from "node:fs";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
const win = conf.app.windows[0];
check("a janela principal não é criada automaticamente (é criada no setup)", win.create === false && win.label === "main");

const lib = read("src-tauri/src/lib.rs");
check("o setup cria a janela com a pasta de dados escolhida", lib.includes("WebviewWindowBuilder::from_config") && lib.includes("data_directory(dir)") && lib.includes("webview_data::writable_dirs()"));
check("o módulo webview_data está registrado", read("src-tauri/src/shared/mod.rs").includes("pub mod webview_data;"));

const code = read("src-tauri/src/shared/webview_data.rs").split("#[cfg(test)]")[0].split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
check("testa a gravação antes de usar o local", code.includes("create_dir_all") && code.includes("fs::write") && code.includes("remove_file"));
const order = ["ProgramData", "LOCALAPPDATA", "TEMP", "current_exe"].map((k) => code.indexOf(k));
check("ordem: ProgramData, perfil do usuário, Temp, ao lado do exe", order.every((i) => i >= 0) && order.every((v, i) => i === 0 || v > order[i - 1]));
check("nenhum caminho vem da interface", !/#\[tauri::command\]/.test(code));

const pkg = JSON.parse(read("package.json"));
check("há script para gerar a versão de 32 bits", /--target i686-pc-windows-msvc/.test(pkg.scripts["tauri:build:x86"]));

process.exit(fail ? 1 : 0);
