// D8 — Driver Rede Off: validação das respostas do backend e garantias de segurança (só cópia, só pacotes oemNN.inf,
// administrador e destino validados no backend, nada removido ou instalado).
import { readFileSync } from "node:fs";
import { SECTIONS } from "../src/core/registry";
import { UTILITY_TOOLS } from "../src/core/catalog/utilityTools";
import { parseNetDriverReport, parseNetExportResult } from "../src/modules/formatacao/netdriver/api";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");
const NL = String.fromCharCode(10);
const noComments = (src: string) => src.split(NL).filter((l) => !l.trim().startsWith("//")).join(NL);

const drv = { inf: "oem29.inf", provider: "Intel", version: "22.230.0.8", date: "2023-05-09", adapters: ["Intel(R) Wi-Fi 6 AX201 160MHz"], thirdParty: true };
const rep = { readAtMs: 1, elevated: false, skipped: 0, drivers: [drv, { ...drv, inf: "bthpan.inf", provider: "Microsoft", adapters: ["Bluetooth"], thirdParty: false }] };
check("leitura válida é aceita", parseNetDriverReport(rep)?.drivers.length === 2);
check("lista vazia de pacotes é aceita", parseNetDriverReport({ ...rep, drivers: [] })?.drivers.length === 0);
check("elevated nulo é aceito", parseNetDriverReport({ ...rep, elevated: null })?.elevated === null);
check("pacote 'de terceiros' fora do formato oemNN.inf é recusado", parseNetDriverReport({ ...rep, drivers: [{ ...drv, inf: "netrtwlane.inf" }] }) === null);
check("pacote oemNN.inf marcado como do Windows é recusado", parseNetDriverReport({ ...rep, drivers: [{ ...drv, thirdParty: false }] }) === null);
check("nome de pacote com caracteres perigosos é recusado", ["oem1.inf; calc", "..\\oem1.inf", "oem1.inf --force", "a b.inf"].every((inf) => parseNetDriverReport({ ...rep, drivers: [{ ...drv, inf }] }) === null));
check("pacote sem adaptadores é recusado", parseNetDriverReport({ ...rep, drivers: [{ ...drv, adapters: [] }] }) === null);
check("pacote repetido é recusado", parseNetDriverReport({ ...rep, drivers: [drv, { ...drv, inf: "OEM29.INF" }] }) === null);
check("não-objeto é recusado", parseNetDriverReport(null) === null && parseNetDriverReport("x") === null);
check("campo extra não chega à interface", !("path" in (parseNetDriverReport({ ...rep, drivers: [{ ...drv, path: "C:/x" }] })?.drivers[0] ?? {})));

const done = { folder: "E:/Backup/DriverRede_PC_2026-10-26_2300", bytes: 1234, drivers: [{ inf: "oem29.inf", ok: true, infFiles: 1, message: "Copiado." }] };
check("resultado de exportação válido é aceito", parseNetExportResult(done)?.drivers[0].ok === true);
check("falha com mensagem é aceita", parseNetExportResult({ ...done, drivers: [{ inf: "oem8.inf", ok: false, infFiles: 0, message: "O pnputil não exportou o pacote (código 5)." }] })?.drivers[0].ok === false);
check("'ok' sem nenhum .inf copiado é recusado", parseNetExportResult({ ...done, drivers: [{ inf: "oem29.inf", ok: true, infFiles: 0, message: "" }] }) === null);
check("pacote exportado fora do formato oemNN.inf é recusado", parseNetExportResult({ ...done, drivers: [{ inf: "netrtwlane.inf", ok: true, infFiles: 1, message: "" }] }) === null);
check("pasta vazia ou lista vazia é recusada", parseNetExportResult({ ...done, folder: " " }) === null && parseNetExportResult({ ...done, drivers: [] }) === null);

// Backend
const code = noComments(read("src-tauri/src/modules/formatacao/netdriver/mod.rs").split("#[cfg(test)]")[0]);
const executable = code.split(NL).filter((l) => !l.includes("s.push_str")).join(NL);
check("só o pnputil do Windows, com /export-driver", (code.match(/Command::new/g) ?? []).length === 1 && code.includes('"pnputil.exe"') && code.includes('"/export-driver"'));
check("nada é removido, desinstalado ou instalado", !/\/delete-driver|\/uninstall|\/disable-device|powershell|cmd\.exe|remove_dir|remove_file/.test(executable) && !/arg\("\/add-driver"\)|arg\("\/install"\)/.test(executable));
check("só pacotes oemNN.inf, revalidados antes do pnputil", code.includes("is_third_party_inf(&d.inf)") && code.includes("fn is_third_party_inf"));
check("exige administrador e valida o destino no backend", code.includes("ELEVATION_REQUIRED") && code.includes("check_destination("));
check("grava só em subpasta nova do destino", code.includes("create_backup_folder(") && code.includes('stamped_name("DriverRede"'));
check("a interface não envia nome de pacote nem caminho de abertura", /invoke<unknown>\("export_network_drivers", \{ destination \}\)/.test(read("src/modules/formatacao/netdriver/api.ts")) && /invoke<unknown>\("open_netdriver_folder"\)/.test(read("src/modules/formatacao/netdriver/api.ts")));
check("'Abrir pasta' só abre a pasta da última exportação", /fn open_netdriver_folder\(app: AppHandle, state/.test(code));

// Tela e especificação
const page = read("src/modules/formatacao/pages/DriverRedeOffPanel.tsx");
check("exportar pede confirmação", page.includes("<ConfirmDialog") && page.includes("setConfirm(true)"));
check("exportar só fica disponível com destino válido, pacote de terceiros e administrador", /const canExport = desktop && dest\.valid && thirdParty\.length > 0 && elevated !== false && busy === null/.test(page));
check("avisa quando o destino está na unidade do Windows", page.includes("check.onSystemDrive") && /unidade do Windows/.test(page));
check("orienta a reinstalação sem internet", /Procurar drivers no meu computador/.test(page) && /Incluir subpastas/.test(page));
const card = SECTIONS.find((s) => s.id === "formatacao")!.features.find((f) => f.id === "backup-drivers")!;
check("cartão Backup de Drivers (modo rede) disponível", card.status === "disponivel");
check("especificação: nunca remove ou substitui drivers", UTILITY_TOOLS["driver-rede-off"].neverDoes.some((n) => /Remover ou substituir/.test(n)));

process.exit(fail ? 1 : 0);
