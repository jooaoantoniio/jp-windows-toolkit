// D6 — Bateria Info: validação da resposta do backend, faixas de saúde, resumo e garantias de segurança.
import { readFileSync } from "node:fs";
import { parseBatteryReport } from "../src/modules/sistema/battery/api";
import { buildBatterySummary, cyclesText, healthBand, mWhText } from "../src/modules/sistema/battery/view";
import { SECTIONS } from "../src/core/registry";
import { UTILITY_TOOLS } from "../src/core/catalog/utilityTools";
import { batteryHealth } from "../src/core/lib/battery";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");
const NL = String.fromCharCode(10);
const noComments = (src: string) => src.split(NL).filter((l) => !l.trim().startsWith("//")).join(NL);

const bat = { id: "BAT", manufacturer: "Notebook", chemistry: "LION", designMwh: 50008, fullChargeMwh: 34185, cycleCount: 0 };
const ok = { readAtMs: 1, computer: "PC", batteries: [bat], htmlPath: "C:/Rel/Bateria.html" };
check("resposta válida é aceita", parseBatteryReport(ok)?.batteries[0].designMWh === 50008 && parseBatteryReport(ok)?.batteries[0].fullChargeMWh === 34185);
check("valores ausentes viram null (não informados)", parseBatteryReport({ ...ok, batteries: [{ ...bat, designMwh: null, cycleCount: null, manufacturer: null }] })?.batteries[0].designMWh === null);
check("lista de baterias vazia é recusada", parseBatteryReport({ ...ok, batteries: [] }) === null);
check("capacidade negativa ou fracionária é recusada", parseBatteryReport({ ...ok, batteries: [{ ...bat, designMwh: -1 }] }) === null && parseBatteryReport({ ...ok, batteries: [{ ...bat, fullChargeMwh: 1.5 }] }) === null);
check("caminho do relatório vazio é recusado", parseBatteryReport({ ...ok, htmlPath: " " }) === null);
check("bateria sem id é recusada", parseBatteryReport({ ...ok, batteries: [{ ...bat, id: "" }] }) === null);
check("não-objeto é recusado", parseBatteryReport(null) === null && parseBatteryReport("x") === null);
check("campo extra não chega à interface", !("serial" in (parseBatteryReport({ ...ok, batteries: [{ ...bat, serial: "123" }] })?.batteries[0] ?? {})));

// Saúde (valores reais deste notebook no teste do backend)
const h = batteryHealth(50008, 34185)!;
check("saúde = atual ÷ projeto (≈68%)", Math.abs(h.ratio - 0.6836) < 0.001 && Math.abs(h.wear - 0.3164) < 0.001);
check("faixa: ≥ 80% boa, 60–80% moderada, < 60% alta", healthBand(0.9).label === "Boa" && healthBand(0.8).label === "Boa" && healthBand(0.68).label === "Desgaste moderado" && healthBand(0.6).label === "Desgaste moderado" && healthBand(0.59).label === "Desgaste alto");
check("sem os dois valores a saúde não é calculada", batteryHealth(null, 100) === null && batteryHealth(100, null) === null && batteryHealth(0, 100) === null);
check("capacidade não informada aparece como tal", mWhText(null) === "Não informado" && mWhText(50008).includes("mWh"));
check("0 ciclo avisa que o fabricante pode não informar", cyclesText(0).includes("pode não informar") && cyclesText(null) === "Não informado" && cyclesText(312) === "312");
const text = buildBatterySummary(parseBatteryReport(ok)!);
check("resumo traz capacidades, saúde e o caminho do relatório", text.includes("50.008 mWh") && text.includes("Desgaste moderado") && text.includes("C:/Rel/Bateria.html"));
check("resumo sem capacidade diz que a saúde não foi calculada", buildBatterySummary(parseBatteryReport({ ...ok, batteries: [{ ...bat, designMwh: null }] })!).includes("não calculada"));

// Backend
const code = noComments(read("src-tauri/src/modules/sistema/battery/mod.rs").split("#[cfg(test)]")[0]);
check("só o powercfg do Windows, com /batteryreport", (code.match(/Command::new/g) ?? []).length === 1 && code.includes('"powercfg.exe"') && code.includes('"/batteryreport"'));
check("nenhuma opção que altere energia ou bateria", !/\/change|\/setactive|\/delete|\/import|\/hibernate|powershell|cmd\.exe/.test(code));
check("a pasta de destino é validada no backend", code.includes("check_destination("));
check("o XML temporário é apagado", code.includes("remove_file(&xml_path)"));
check("o relatório só é aberto a partir do último gerado (sem caminho da interface)", /fn open_battery_report\(app: AppHandle, state/.test(code) && /fn generate_battery_report\(app: AppHandle, state: tauri::State<'_, BatteryState>, destination: String\)/.test(code));
check("a interface só envia a pasta ao gerar e nada ao abrir", /invoke<unknown>\("generate_battery_report", \{ destination \}\)/.test(read("src/modules/sistema/battery/api.ts")) && /invoke<unknown>\("open_battery_report"\)/.test(read("src/modules/sistema/battery/api.ts")));

// Tela e especificação
const page = read("src/modules/sistema/pages/BateriaInfoPage.tsx");
check("gerar só fica disponível com pasta válida", page.includes("!dest.valid") && page.includes("useDestinationFolder"));
check("a tela usa o campo de pasta e o seletor do Windows", page.includes("<DestinationField") && page.includes("onPick"));
const card = SECTIONS.find((s) => s.id === "sistema")!.features.find((f) => f.id === "bateria-info")!;
check("cartão D6 disponível e de leitura", card.status === "disponivel" && card.risk === "leitura");
check("especificação proíbe estimar a saúde e alterar planos de energia", UTILITY_TOOLS["bateria-info"].neverDoes.some((n) => /estimar/.test(n)) && UTILITY_TOOLS["bateria-info"].neverDoes.some((n) => /planos de energia/.test(n)));

process.exit(fail ? 1 : 0);
