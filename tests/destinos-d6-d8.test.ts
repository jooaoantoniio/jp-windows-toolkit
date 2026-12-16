// Testes isolados da validação de destino usada por D6 (Bateria Info) e D8 (Driver Rede Off).
// Função pura: só analisa o texto, não acessa o disco.
import { validateDestinationPath } from "../src/core/lib/validation/destinationPath";
import { readFileSync } from "node:fs";

let fail = 0;
const BS = String.fromCharCode(92); // barra invertida, montada explicitamente
const show = (p: string) => {
  // Cenário do teste manual: Windows instalado em C: (informado explicitamente).
  const r = validateDestinationPath(p, { systemDrive: "C:" });
  console.log(`\n${p} -> valid=${r.valid}`);
  for (const c of r.checks) console.log(`   [${c.status}] ${c.label}${c.detail ? " — " + c.detail : ""}`);
  return r;
};
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};

const cBackup = `C:${BS}Backup`;
const cWindows = `C:${BS}Windows`;
const eBackup = `E:${BS}Backup`;
check("entrada contém a barra invertida", cBackup.length === 9 && cBackup[2] === BS);

const a = show(cBackup);
check(`${cBackup}: aceito COM aviso`, a.valid && a.checks.some((c) => c.status === "warning"));
const b = show(cWindows);
check(`${cWindows}: recusado`, !b.valid);
const c = show(eBackup);
check(`${eBackup}: aceito sem aviso`, c.valid && c.checks.every((x) => x.status === "ok"));

const root = "src";
const prev = ["sistema/pages/BateriaInfoPage", "formatacao/pages/DriverRedeOffPanel"].map((f) => readFileSync(`${root}/modules/${f}.tsx`, "utf8")).join(" ");
const field = readFileSync(`${root}/core/components/feature/DestinationField.tsx`, "utf8");
check("D6 e D8 renderizam DestinationField", (prev.match(/<DestinationField/g) ?? []).length === 2);
check("DestinationField chama validateDestinationPath com a unidade lida", /validateDestinationPath\(value, \{ systemDrive \}\)/.test(field));
check("DestinationField não usa APIs de arquivo (fs/invoke)", !/invoke|@tauri-apps|fs\./.test(field));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
