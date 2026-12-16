// B4 — Licença e Ativação: validação, orientações, texto salvo, fluxo de leitura, tela e conferências do
// código. Dados sintéticos no MESMO formato da leitura real (a leitura real é testada no Rust).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/core/components/feature/FeatureContext";
import { ALL_SECTIONS, SECTIONS } from "../src/core/registry";
import { FEATURE_PAGES } from "../src/core/registry";
import { LicencaWindowsPage } from "../src/modules/sistema/pages/LicencaWindowsPage";
import { readLicense, type LicenseResult } from "../src/core/services/license/api";
import { buildLicenseReport, formatTips, hex, licenseFileName, loadLicense, remainingText, statusDetail, type LicenseLogger } from "../src/core/services/license/view";
import { parseLicense } from "../src/core/services/license/validate";
import { LogProvider } from "../src/core/logging/LogProvider";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const lic = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  readAtMs: 1_792_000_000_000, computer: "PC-TESTE", productName: "Windows 11 Pro", editionId: "Professional", displayVersion: "26H2",
  build: "26300.9711", status: "licensed", statusCode: 1, channelRaw: "RETAIL", channel: "Varejo (Retail)", remainingMinutes: null,
  reasonCode: null, firmwareKey: true, items: 61, ...extra,
});
const notActivated = () => lic({ status: "notification", statusCode: 5, channelRaw: "OEM_DM", channel: "OEM (vem com o computador)", reasonCode: 0xc004f050, firmwareKey: false });

console.log("--- Validação ---");
const ok = parseLicense(lic());
check("leitura completa aceita", ok?.status === "licensed" && ok.channel === "Varejo (Retail)" && ok.firmwareKey === true);
check("sem canal e sem chave no firmware verificada aceitos", parseLicense(lic({ channel: null, channelRaw: null, firmwareKey: null }))?.channel === null);
check("não ativado com motivo aceito", parseLicense(notActivated())?.reasonCode === 0xc004f050);
check("licença com prazo aceita", parseLicense(lic({ remainingMinutes: 259_200 }))?.remainingMinutes === 259_200);
const leak = JSON.stringify(parseLicense(lic({ productKey: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEE", partialProductKey: "EEEEE", secret: "XYZ" })));
check("chave de produto e campos extras nunca são repassados", !leak.includes("AAAAA") && !leak.includes("EEEEE") && !leak.includes("XYZ"));
for (const [name, v] of [
  ["resposta nula", null],
  ["sem 'items'", { ...lic(), items: undefined }],
  ["estado inventado", lic({ status: "talvez" })],
  ["estado diferente do código (licensed com código 5)", lic({ statusCode: 5 })],
  ["código 0 mas estado licenciado", lic({ statusCode: 0 })],
  ["licenciado com código de motivo", lic({ reasonCode: 5 })],
  ["canal sem nome bruto", lic({ channelRaw: null })],
  ["prazo negativo", lic({ remainingMinutes: -1 })],
  ["firmware como texto", lic({ firmwareKey: "sim" })],
  ["nome do Windows vazio", lic({ productName: "" })],
] as [string, unknown][]) {
  check(`recusada: ${name}`, parseLicense(v) === null);
}

console.log("--- Textos e orientações ---");
const act = parseLicense(lic())!;
const bad = parseLicense(notActivated())!;
check("ativado sem prazo", statusDetail(act).includes("sem prazo de validade"));
check("ativado com prazo mostra o que resta", statusDetail(parseLicense(lic({ remainingMinutes: 180 * 1440 }))!).includes("restam 180 dias"));
check("não ativado orienta (C4 / Configurações)", statusDetail(bad).includes("Ativação"));
check("carência mostra o que resta", statusDetail(parseLicense(lic({ status: "grace", statusCode: 2, remainingMinutes: 90, reasonCode: 1 }))!).includes("1 h 30 min"));
check("tempo restante", remainingText(null) === null && remainingText(60) === "1 h 00 min");
check("código em hexadecimal", hex(0xc004f050) === "0xC004F050" && hex(5) === "0x00000005");
const tips = formatTips(act);
check("dica: chave no firmware reativa sozinho", tips.some((t) => t.includes("gravada na placa-mãe") && t.includes("MESMA edição")));
check("dica: varejo", tips.some((t) => t.includes("varejo")));
check("dica: reinstalar a mesma edição", tips.some((t) => t.includes("Windows 11 Pro")));
check("sem chave no firmware: orienta a confirmar a reativação", formatTips(bad).some((t) => t.includes("Não há chave gravada")));
check("OEM: vinculada à placa-mãe", formatTips(bad).some((t) => t.includes("Licença OEM")));
check("não ativado: dica extra", formatTips(bad).some((t) => t.includes("não está ativado")) && !formatTips(act).some((t) => t.includes("não está ativado")));
check("licença de volume", formatTips(parseLicense(lic({ channelRaw: "VOLUME_KMSCLIENT", channel: "Volume (KMS)" }))!).some((t) => t.includes("volume")));
const text = buildLicenseReport(act);
for (const part of ["Licença do Windows", "Computador: PC-TESTE", "Windows 11 Pro (Professional)", "26H2", "Situação: Ativado", "Varejo (Retail) [RETAIL]", "Chave OEM no firmware (BIOS/UEFI): sim", "Antes de formatar:", "não é lida nem exibida"]) {
  check(`texto contém "${part}"`, text.includes(part), text);
}
check("texto de licença com problema inclui o código do motivo", buildLicenseReport(bad).includes("Código do motivo: 0xC004F050") && !text.includes("Código do motivo"));
check("texto nunca inclui padrão de chave de produto", !/[A-Z0-9]{5}(-[A-Z0-9]{5}){4}/.test(text) && !/[A-Z0-9]{5}(-[A-Z0-9]{5}){4}/.test(buildLicenseReport(bad)));
check("nome do arquivo", /^Licenca_PC-TESTE_\d{4}-\d{2}-\d{2}\.txt$/.test(licenseFileName(act)) && !/[\\/:*?"<>|]/.test(licenseFileName({ ...act, computer: "PC/..\\X:Y" })));

console.log("--- Fluxo de leitura ---");
const logs: string[] = [];
const logger: LicenseLogger = {
  info: (m) => logs.push(`INFO ${m}`),
  success: (m) => logs.push(`OK ${m}`),
  warning: (m) => logs.push(`WARN ${m}`),
  error: (m) => logs.push(`ERR ${m}`),
};
{
  const r = await loadLicense(async () => ({ status: "ok", license: act }) as LicenseResult, logger, "[B4]");
  check("ativado: sucesso no console, com o tipo de licença", r.status === "ok" && logs.some((l) => l.startsWith("OK") && l.includes("Ativado") && l.includes("Varejo")) && logs.some((l) => l.includes("chave de produto não é lida")));
  logs.length = 0;
  await loadLicense(async () => ({ status: "ok", license: bad }) as LicenseResult, logger, "[B4]");
  check("não ativado: aviso (não sucesso) no console", logs.some((l) => l.startsWith("WARN") && l.includes("Não ativado")) && !logs.some((l) => l.startsWith("OK")));
  logs.length = 0;
  const e = await loadLicense(async () => ({ status: "error", message: "slc indisponível" }), logger, "[B4]");
  check("erro vira estado de erro, registrado", e.status === "error" && logs.some((l) => l.startsWith("ERR") && l.includes("slc indisponível")));
  const u = await loadLicense(async () => ({ status: "unavailable", message: "Disponível apenas no aplicativo desktop." }), logger, "[B4]");
  check("indisponível não é erro", u.status === "unavailable");
}
check("navegador: nada é lido", (await readLicense()).status === "unavailable");

console.log("--- Tela ---");
const feature = SECTIONS.find((s) => s.id === "sistema")!.features.find((f) => f.id === "licenca")!;
check("cartão: 'Licença e Ativação', disponível, altera o sistema (ativação)", feature.title === "Licença e Ativação" && feature.status === "disponivel" && feature.risk === "escrita");
check("a tela de licença inclui a ativação oficial", read("src/modules/sistema/pages/LicencaWindowsPage.tsx").includes("<AtivacaoPanels"));
const atalho = ALL_SECTIONS.find((s) => s.id === "manutencao")!.features.find((f) => f.id === "ativacao")!;
check("Manutenção tem atalho para a Licença e Ativação (sem tela própria; só no Manutencao.exe)", atalho.opens === "licenca" && !FEATURE_PAGES["ativacao"]);
check("app completo: a Licença aparece só em Sistema", SECTIONS.flatMap((s) => s.features).filter((f) => f.id === "licenca" || f.opens === "licenca").length === 1);
check("tela registrada", FEATURE_PAGES["licenca"] === LicencaWindowsPage);
const html = renderToStaticMarkup(
  createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature, runtime: "browser" } }, createElement(LicencaWindowsPage))),
);
const plain = html.replace(/<[^>]+>/g, " ");
check("navegador: explica que só funciona no desktop", plain.includes("apenas no aplicativo desktop"));
check("sem leitura: copiar/salvar e orientações não aparecem", !plain.includes("Copiar resumo") && !plain.includes("Antes de formatar"));

console.log("--- Código: segurança ---");
const rustFiles = ["mod", "parse", "win"].map((f) => read(`src-tauri/src/modules/sistema/license/${f}.rs`).replace(/\r\n/g, "\n"));
// Código de produção, sem comentários (eles podem citar o que o código NÃO faz).
const rustCode = rustFiles
  .map((x) => x.split("#[cfg(test)]\nmod tests")[0])
  .join("\n")
  .replace(/^\s*\/\/.*$/gm, "");
check("conferência cobre os três arquivos", rustFiles.every((x) => x.length > 300) && rustCode.includes("SLGetLicensingStatusInformation") && rustCode.includes("fn channel_from_description"));
for (const bad of ["Command::new", "SLInstallProofOfPurchase", "SLUninstall", "SLActivate", "SLConsume", "SLSetCurrentProductKey", "SLGetPKeyInformation", "SLGetInstalledProductKeys", "PartialProductKey", "RegSetValue", "remove_file", "ShellExecute", "slmgr"]) {
  check(`não usa ${bad}`, !rustCode.includes(bad));
}
check("slc.dll só é carregada de System32", rustCode.includes("LOAD_LIBRARY_SEARCH_SYSTEM32") && rustCode.includes("LoadLibraryExW"));
check("firmware: só o tamanho da tabela é consultado (buffer nulo)", /GetSystemFirmwareTable\(provider, table, std::ptr::null_mut\(\), 0\)/.test(rustCode));
check("só a descrição do SKU é lida (nunca a chave)", rustCode.includes('wide("Description")') && !/wide\("(Name|ProductKey|PKey)/.test(rustCode));
check("execução em thread de bloqueio", /read_license[\s\S]{0,200}spawn_blocking/.test(rustCode));
check("comando registrado", read("src-tauri/src/lib.rs").includes("license::read_license"));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');

process.exit(fail ? 1 : 0);
