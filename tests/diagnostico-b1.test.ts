// B1 — resumo do diagnóstico (texto), formatações, agrupamento de rede e tela no navegador.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/core/components/feature/FeatureContext";
import { SECTIONS } from "../src/core/registry";
import { DiagnosticoSistemaPage } from "../src/modules/sistema/pages/DiagnosticoSistemaPage";
import { LogProvider } from "../src/core/logging/LogProvider";
import { demoProvider } from "../src/core/services/system/providers";
import { buildReport, formatUptime, groupNetwork, isApipa, reportFileName } from "../src/core/services/system/report";
import { copyReport, saveReport } from "../src/core/services/system/reportApi";
import type { NetworkInterface, SystemSnapshot } from "../src/core/services/system/types";
import { parseSystemSnapshot } from "../src/core/services/system/validate";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");
const ok = <T>(value: T) => ({ status: "available", value });

const raw = {
  collectedAtMs: 1_792_000_000_000,
  windows: ok({ productName: "Windows 11 Pro", edition: "Professional", displayVersion: "26H2", build: "26300.1", architecture: "x64", installDateMs: 1_777_406_288_000 }),
  cpu: ok({ name: "CPU de teste", physicalCores: 4, logicalCores: 8, baseClockMhz: 2496 }),
  memory: ok({ totalBytes: 8 * 1024 ** 3, availableBytes: 2 * 1024 ** 3 }),
  motherboard: ok({ manufacturer: "Fabricante", product: "Modelo" }),
  disks: ok([{ id: "0", model: "SSD de teste", mediaType: "SSD", busType: "NVMe", sizeBytes: 256_060_514_304 }]),
  volumes: ok([{ mountPoint: "C:\\", label: null, fileSystem: "NTFS", totalBytes: 1000, freeBytes: 400, isSystem: true }]),
  network: ok([
    { name: "Topaz Loopback", kind: "virtual", connected: true, ipv4: ["10.0.0.9"] },
    { name: "Ethernet", kind: "ethernet", connected: false, ipv4: ["169.254.1.5"] },
    { name: "Wi-Fi", kind: "wifi", connected: true, ipv4: ["192.168.0.2"] },
  ]),
  computerName: ok("PC-TESTE"),
  privileges: ok({ isElevated: false }),
  gpu: ok([{ name: "Intel(R) Iris(R) Xe Graphics", driverVersion: "31.0.101.5333", vramBytes: null }]),
  uptime: ok({ seconds: 308_736, bootedAtMs: 1_791_700_000_000 }),
  battery: ok({ percent: 92, onAc: true, charging: true, remainingMinutes: null }),
};
const snap = parseSystemSnapshot(raw);

console.log("--- Tempo ligado ---");
check("menos de 1 min", formatUptime(20) === "menos de 1 min");
check("minutos", formatUptime(12 * 60) === "12 min");
check("horas e minutos", formatUptime(2 * 3600 + 5 * 60) === "2 h 05 min");
check("1 dia (singular)", formatUptime(86_400) === "1 dia, 0 h 00 min");
check("dias, horas e minutos", formatUptime(308_736) === "3 dias, 13 h 45 min");
check("valor inválido vira traço", formatUptime(-1) === "—" && formatUptime(Number.NaN) === "—");

console.log("--- Rede: agrupamento ---");
const nics = (snap.network.status === "available" ? snap.network.value : []) as NetworkInterface[];
const g = groupNetwork(nics);
check("principais: Ethernet e Wi-Fi, conectado primeiro", g.main.map((n) => n.name).join(",") === "Wi-Fi,Ethernet");
check("virtuais ficam separados", g.other.map((n) => n.name).join(",") === "Topaz Loopback");
check("não perde adaptadores", g.main.length + g.other.length === nics.length);
check("169.254.x.x é endereço sem DHCP", isApipa("169.254.10.158") && !isApipa("192.168.0.1") && !isApipa("54.232.189.113"));

console.log("--- Resumo em texto ---");
const text = buildReport(snap);
for (const part of [
  "Resumo do diagnóstico do sistema", "Nome: PC-TESTE", "Windows 11 Pro", "Instalação (registro do Windows):", "3 dias, 13 h 45 min",
  "CPU de teste", "Total: 8 GB", "Intel(R) Iris(R) Xe Graphics", "Driver: 31.0.101.5333", "Memória de vídeo: —", "SSD de teste", "C:\\ [Sistema]",
  "Wi-Fi | Wi-Fi | conectado | 192.168.0.2", "Virtuais e outros:", "Topaz Loopback", "Carga: 92% | na tomada (carregando)", "Sem privilégios de administrador",
]) {
  check(`resumo contém "${part}"`, text.includes(part), text);
}
check("rede principal vem antes dos virtuais", text.indexOf("Wi-Fi | Wi-Fi") < text.indexOf("Virtuais e outros:"));
check("sem aviso de demonstração com dados reais", !text.includes("DEMONSTRAÇÃO"));
check("termina com o aviso de privacidade", text.trimEnd().endsWith("nem arquivos pessoais."));
const lower = text.toLowerCase().replace("números de série", "").replace("chave de produto", "");
for (const proibido of ["serial", "productkey", "password", "macaddress"]) check(`resumo não menciona ${proibido}`, !lower.includes(proibido));
const demo = await demoProvider.collect();
check("dados de demonstração são marcados no resumo", buildReport(demo).includes("*** DADOS DE DEMONSTRAÇÃO"));
const partial = parseSystemSnapshot({ ...raw, battery: { status: "unavailable", reason: "Este computador não tem bateria." }, gpu: { status: "unavailable", reason: "sem acesso" } });
const ptext = buildReport(partial);
check("categoria indisponível aparece com o motivo (não é omitida)", ptext.includes("[Bateria]\n  Indisponível: Este computador não tem bateria.") && ptext.includes("[Placa de vídeo]\n  Indisponível: sem acesso"));
check("nome do arquivo", /^Diagnostico_PC-TESTE_\d{4}-\d{2}-\d{2}\.txt$/.test(reportFileName(snap)), reportFileName(snap));
check(
  "nome do arquivo sem caracteres perigosos",
  !/[\\/:*?"<>|]/.test(reportFileName({ ...snap, computerName: { status: "available", value: "PC/..\\X:Y" } } as SystemSnapshot)),
);

console.log("--- Navegador: nada é salvo ---");
check("salvar indisponível", (await saveReport("texto", "x.txt")).status === "unavailable");
check("copiar falha sem área de transferência (sem navigator.clipboard)", (await copyReport("texto")).ok === false);

console.log("--- Tela (navegador, sem dados) ---");
const feature = SECTIONS.find((s) => s.id === "sistema")!.features.find((f) => f.id === "diagnostico")!;
const html = renderToStaticMarkup(
  createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature, runtime: "browser" } }, createElement(DiagnosticoSistemaPage))),
);
const plain = html.replace(/<[^>]+>/g, " ").toLowerCase();
for (const t of ["Placa de vídeo", "Tempo ligado", "Bateria", "Resumo para a ordem de serviço", "temperatura não é lida"]) {
  check(`tela mostra "${t}"`, plain.includes(t.toLowerCase()));
}
check("copiar e salvar desabilitados sem dados reais", /<button[^>]*disabled=""[^>]*>.*?Copiar resumo/.test(html) && /<button[^>]*disabled=""[^>]*>.*?Salvar como \.txt/.test(html));

console.log("--- Código: segurança ---");
const hw = read("src-tauri/src/shared/system/hardware.rs").replace(/\r\n/g, "\n").split("#[cfg(test)]\nmod tests")[0];
const rep = read("src-tauri/src/shared/system/report.rs").replace(/\r\n/g, "\n").split("#[cfg(test)]\nmod tests")[0];
for (const bad of ["Command::new", "RegSetValue", "RegDeleteKey", "remove_file", "remove_dir", "ShellExecute", "SerialNumber"]) {
  check(`hardware.rs não usa ${bad}`, !hw.includes(bad));
}
check(
  "salvar só grava .txt, com limite de tamanho e confirmação antes de substituir",
  rep.includes("has_txt_extension(&path)") && rep.includes("MAX_REPORT_BYTES") && rep.includes("OFN_OVERWRITEPROMPT"),
);
check(
  "salvar só escreve o caminho escolhido no diálogo (sem caminho vindo da interface)",
  /save_text_report\(window: tauri::WebviewWindow, content: String, suggested_name: String\)/.test(rep) && !/path: String/.test(rep),
);
check("comando registrado", read("src-tauri/src/lib.rs").includes("system::report::save_text_report"));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');

process.exit(fail ? 1 : 0);
