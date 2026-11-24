import { validateOfficialSource } from "../src/core/lib/validation/officialSource";
import { validateDestinationPath } from "../src/core/lib/validation/destinationPath";

let fail = 0;
function expect(name: string, got: boolean, want: boolean) {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  (esperado=${want}, obtido=${got})`);
}

console.log("--- Fonte oficial ---");
const src: [string, boolean][] = [
  ["https://www.microsoft.com/pt-br/software-download/windows11", true],
  ["https://software.download.prss.microsoft.com/dbazure/Win11_Portuguese_x64.iso", true],
  ["  https://go.microsoft.com/fwlink/?linkid=1  ", true],
  ["http://www.microsoft.com/pt-br/software-download/windows11", false],
  ["https://microsoft.com.exemplo.net/windows.iso", false],
  ["https://falsomicrosoft.com/", false],
  ["https://www.micrоsoft.com/ (o cirílico)".split(" ")[0], false],
  ["https://user:senha@www.microsoft.com/", false],
  ["https://www.microsoft.com:8443/", false],
  ["javascript:alert(1)", false],
  ["ftp://www.microsoft.com/x.iso", false],
  ["www.microsoft.com/windows11", false],
  ["", false],
];
for (const [url, want] of src) expect(JSON.stringify(url), validateOfficialSource(url).valid, want);

console.log("--- Pasta de destino ---");
const dst: [string, boolean, boolean][] = [
  // [caminho, válido, tem aviso]
  ["E:\\Backup\\Cliente", true, false],
  ["C:\\Backup", true, true],
  ["\\\\servidor\\backup\\cliente", true, false],
  ["D:\\", true, false],
  ["C:\\Windows\\Temp", false, true],
  ["D:\\Program Files\\x", false, false],
  ["D:\\a<b", false, false],
  ["D:\\CON", false, false],
  ["D:\\nul.txt", false, false],
  ["D:\\pasta.", false, false],
  ["Backup\\relativo", false, false],
  ["D:pasta", false, false],
  ["", false, false],
];
for (const [p, want, warn] of dst) {
  // Cenário de referência: Windows instalado em C: (informado explicitamente, sem padrão).
  const r = validateDestinationPath(p, { systemDrive: "C:" });
  expect(`${JSON.stringify(p)} válido`, r.valid, want);
  if (want) expect(`${JSON.stringify(p)} aviso`, r.checks.some((c) => c.status === "warning"), warn);
}

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
