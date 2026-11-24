// P8: unidade do Windows dinâmica — nunca presumir C:.
import { validateDestinationPath } from "../src/core/lib/validation/destinationPath";
import { parseSystemDriveResponse, knownDrive } from "../src/core/lib/systemDrive";
import { readFileSync } from "node:fs";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const BS = String.fromCharCode(92);
const p = (drive: string, rest: string) => `${drive}:${BS}${rest}`;
const driveCheck = (path: string, systemDrive?: string | null) =>
  validateDestinationPath(path, { systemDrive }).checks.find((c) => c.label === "Unidade diferente da do sistema")!;

console.log("--- Windows em D: ---");
check("D:\\Backup -> aviso (unidade do Windows)", driveCheck(p("D", "Backup"), "D:").status === "warning");
check("C:\\Backup -> OK (Windows não está em C:)", driveCheck(p("C", "Backup"), "D:").status === "ok");
check("aviso cita a unidade D:", /D:/.test(driveCheck(p("D", "Backup"), "D:").detail ?? ""));
check("aceita 'd' minúsculo e sem dois-pontos", driveCheck(p("D", "Backup"), "d").status === "warning");

console.log("--- Unidade não identificada ---");
for (const sd of [undefined, null, "", "XY", "1:"]) {
  const c = driveCheck(p("C", "Backup"), sd as string | null | undefined);
  check(`C:\\Backup com unidade ${JSON.stringify(sd)} -> aviso 'não identificada' (não presume C:)`, c.status === "warning" && /não identificada/.test(c.detail ?? ""));
}
check("E:\\Backup sem unidade -> aviso, mas continua válido", (() => {
  const r = validateDestinationPath(p("E", "Backup"));
  return r.valid && r.checks.some((c) => c.status === "warning");
})());
check("C:\\Windows continua recusado sem unidade", !validateDestinationPath(p("C", "Windows")).valid);
check("D:\\Windows recusado (pasta protegida em qualquer unidade)", !validateDestinationPath(p("D", "Windows"), { systemDrive: "D" }).valid);
check("caminho de rede -> OK, sem depender da unidade", driveCheck(`${BS}${BS}srv${BS}share${BS}x`).status === "ok");

console.log("--- Resposta do backend ---");
check("resposta válida -> known", parseSystemDriveResponse({ drive: "D:", windowsDir: "D:\\Windows" }).status === "known");
check("windowsDir em minúsculas é aceito", parseSystemDriveResponse({ drive: "C:", windowsDir: "c:\\windows" }).status === "known");
for (const bad of [null, "C:", {}, { drive: "C" , windowsDir: "C:\\Windows" }, { drive: "c:", windowsDir: "c:\\Windows" }, { drive: "C:", windowsDir: "D:\\Windows" }, { drive: "C:", windowsDir: 1 }, { drive: "CC:", windowsDir: "CC:\\W" }]) {
  check(`malformada ${JSON.stringify(bad)} -> unknown`, parseSystemDriveResponse(bad).status === "unknown");
}
check("knownDrive(unknown) -> null", knownDrive({ status: "unknown", reason: "x" }) === null);
check("knownDrive(null) -> null", knownDrive(null) === null);

console.log("--- Nenhum padrão 'C' no código ---");
const root = "src/core";
const dp = readFileSync(`${root}/lib/validation/destinationPath.ts`, "utf8");
check("destinationPath.ts sem systemDrive = \"C\"", !/systemDrive\s*=\s*"C"/.test(dp));
const field = readFileSync(`${root}/components/feature/DestinationField.tsx`, "utf8");
check("DestinationField passa a unidade lida do sistema", /validateDestinationPath\(value, \{ systemDrive \}\)/.test(field));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
