// Registro de telas: cada tela pertence a exatamente um cartão, e todo cartão "interface" tem tela.
import { SECTIONS } from "../src/data/sections";
import { readFileSync } from "node:fs";
let fail = 0;
const check = (n: string, c: boolean) => { if (!c) fail++; console.log(`${c ? "PASS" : "FAIL"}  ${n}`); };
// Caminho relativo à raiz do projeto (o runner executa os testes a partir dela).
const src = readFileSync("src/features/index.ts", "utf8");
const body = src.slice(src.indexOf("FEATURE_PAGES"));
const keys = [...body.matchAll(/^\s+"?([a-z0-9-]+)"?:\s*\w+Page,/gm)].map((m) => m[1]);
const cards = SECTIONS.flatMap((s) => s.features);
check(`registro tem telas (${keys.length})`, keys.length > 0);
for (const k of keys) {
  const owners = cards.filter((f) => f.id === k);
  check(`tela "${k}" pertence a exatamente 1 cartão (${owners.map((o) => o.code).join(",") || "nenhum"})`, owners.length === 1);
}
for (const f of cards.filter((f) => f.status !== "planejado" && !f.opens)) check(`${f.code} (${f.status}) tem tela registrada`, keys.includes(f.id));
for (const f of cards.filter((f) => f.opens)) check(`atalho "${f.id}" aponta para uma tela registrada`, keys.includes(f.opens!));
check("B1 marcado como integrado", cards.find((f) => f.code === "B1")?.status === "disponivel");
console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
