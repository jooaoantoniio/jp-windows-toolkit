// A3 — remoção de uma entrada do BCD: validação da resposta do backend (a remoção só é dada como feita com resposta coerente).
import { parseRemoveResult } from "../src/boot/api";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};

const ok = { removedId: "{11111111-2222-4333-8444-555555555555}", description: "Windows 10 (instalação antiga)", backupPath: "C:/Users/x/Downloads/JP Windows Toolkit/Backup BCD/BCD_PC_2026-10-26_2300.bcd", remainingEntries: 3, warning: null };

check("resposta válida é aceita", parseRemoveResult(ok)?.remainingEntries === 3);
check("aviso da conferência final é preservado", parseRemoveResult({ ...ok, warning: "A lista mudou." })?.warning === "A lista mudou.");
check("identificador que não é GUID é recusado", ["{bootmgr}", "", "11111111-2222-4333-8444-555555555555", "{11111111-2222-4333-8444-555555555555} /f", "{1111}"].every((removedId) => parseRemoveResult({ ...ok, removedId }) === null));
const withLetters = "{abcdef12-2222-4333-8444-abcdefabcdef}";
check("GUID com letras minúsculas é aceito", parseRemoveResult({ ...ok, removedId: withLetters })?.removedId === withLetters);
check("GUID em maiúsculas é recusado (o backend sempre devolve minúsculas)", parseRemoveResult({ ...ok, removedId: withLetters.toUpperCase() }) === null);
check("sem descrição é recusado", parseRemoveResult({ ...ok, description: " " }) === null);
check("sem caminho da cópia de segurança é recusado", parseRemoveResult({ ...ok, backupPath: "" }) === null && parseRemoveResult({ ...ok, backupPath: null }) === null);
check("quantidade restante inválida é recusada", [-1, 1.5, "3", null].every((remainingEntries) => parseRemoveResult({ ...ok, remainingEntries }) === null));
check("aviso de tipo errado é recusado", parseRemoveResult({ ...ok, warning: 5 }) === null && parseRemoveResult({ ...ok, warning: undefined }) === null);
check("não-objeto é recusado", parseRemoveResult(null) === null && parseRemoveResult("x") === null && parseRemoveResult([ok]) === null);
check("campo extra não chega à interface", !("cmd" in (parseRemoveResult({ ...ok, cmd: "bcdedit /delete" }) ?? {})));

process.exit(fail ? 1 : 0);
