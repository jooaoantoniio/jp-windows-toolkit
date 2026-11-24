// Versão em UM lugar: o campo "version" do package.json.
// Este script copia a versão para o Tauri (tauri.conf.json), para o backend (src-tauri/Cargo.toml) e para o
// lançador do .exe único (launcher/Cargo.toml). A interface lê a versão direto do package.json.
//
// Uso:  npm run version:sync           (só sincroniza)
//       npm run version:sync -- 1.2.0  (muda a versão e sincroniza)
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const p = (f) => resolve(root, f);

// Mantém a quebra de linha original de cada arquivo (CRLF no Windows), para não gerar diferença no arquivo todo.
const eolOf = (text) => (text.includes("\r\n") ? "\r\n" : "\n");
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file, data) => {
  const eol = eolOf(readFileSync(file, "utf8"));
  writeFileSync(file, (JSON.stringify(data, null, 2) + "\n").replace(/\n/g, eol));
};

const pkgPath = p("package.json");
const pkg = readJson(pkgPath);
const wanted = process.argv[2];
if (wanted) {
  if (!/^\d+\.\d+\.\d+$/.test(wanted)) {
    console.error(`Versão inválida: "${wanted}". Use o formato 1.2.3.`);
    process.exit(1);
  }
  pkg.version = wanted;
  writeJson(pkgPath, pkg);
}
const v = pkg.version;

const confPath = p("src-tauri/tauri.conf.json");
const conf = readJson(confPath);
conf.version = v;
writeJson(confPath, conf);

for (const toml of ["src-tauri/Cargo.toml", "launcher/Cargo.toml"]) {
  const src = readFileSync(p(toml), "utf8");
  // Só a primeira linha "version = ..." (a do [package]); as dependências usam outra sintaxe.
  writeFileSync(p(toml), src.replace(/^version = "[^"]*"/m, `version = "${v}"`));
}

// package-lock.json também guarda a versão do projeto.
const lockPath = p("package-lock.json");
const lock = readJson(lockPath);
lock.version = v;
if (lock.packages?.[""]) lock.packages[""].version = v;
writeJson(lockPath, lock);

console.log(`Versão ${v} em package.json, tauri.conf.json, src-tauri/Cargo.toml e launcher/Cargo.toml.`);
