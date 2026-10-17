// B2 — Dispositivos e Drivers: validação, filtros, fluxo de "Atualizar lista", tela e conferências do código.
// Dados sintéticos no MESMO formato da leitura real (a leitura real é testada no Rust).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/components/feature/FeatureContext";
import { SECTIONS } from "../src/data/sections";
import { listDevices, type DeviceResult } from "../src/devices/api";
import { emptyHint, filterDevices, loadDevices, summarize, type DeviceLogger } from "../src/devices/inventory";
import { parseDeviceReport } from "../src/devices/validate";
import { FEATURE_PAGES } from "../src/features";
import { DispositivosDriversPage } from "../src/features/sistema/DispositivosDriversPage";
import { LogProvider } from "../src/logging/LogProvider";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const dev = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  instanceId: "USB\\VID_1532&PID_008C&MI_00\\7&3926F0E8&0&0000", name: "Mouse USB", className: "Dispositivos de Interface Humana",
  classId: "HIDClass", manufacturer: "Fabricante X", driverProvider: "Fabricante X", driverVersion: "6.2.9200.16547", driverDate: "2017-01-02",
  driverInf: "oem4.inf", service: "HidUsb", location: "Porta 3", hardwareIds: ["USB\\VID_1532&PID_008C&MI_00"], status: "ok",
  problemCode: null, problemText: null, present: true, hidden: false, ...extra,
});
const noDriver = () => dev({ instanceId: "PCI\\VEN_10EC&DEV_8168\\1", name: "Controlador Ethernet", className: "Outros dispositivos", classId: null,
  manufacturer: null, driverProvider: null, driverVersion: null, driverDate: null, driverInf: null, service: null,
  status: "problem", problemCode: 28, problemText: "Código 28: Os drivers deste dispositivo não estão instalados." });
const disabled = () => dev({ instanceId: "PCI\\VEN_8086\\WIFI", name: "Adaptador Wi-Fi", className: "Adaptadores de rede", status: "disabled", problemCode: 22, problemText: "Código 22: O dispositivo está desativado." });
const gone = () => dev({ instanceId: "USBSTOR\\DISK\\OLD", name: "Pendrive antigo", className: "Unidades de disco", status: "disconnected", present: false });
const hiddenOk = () => dev({ instanceId: "SWD\\MMDEVAPI\\X", name: "Proxy de serviço", className: "Controladores de som, vídeo e jogos", hidden: true });
const report = (devices: unknown[], extra: Record<string, unknown> = {}) => ({ readAtMs: 1, elevated: false, devices, skipped: 0, ...extra });

console.log("--- Validação ---");
const ok = parseDeviceReport(report([dev(), noDriver(), disabled(), gone(), hiddenOk()]));
check("leitura completa aceita", ok?.devices.length === 5);
check("dado ausente continua null (não vira texto)", ok?.devices[1].driverVersion === null && ok.devices[1].manufacturer === null);
check("lista vazia é uma resposta válida", parseDeviceReport(report([]))?.devices.length === 0);
check("campo extra não é repassado", !JSON.stringify(parseDeviceReport(report([{ ...dev(), secret: "XYZ" }]))).includes("XYZ"));
check("desconectado presente com código 45 aceito", parseDeviceReport(report([dev({ status: "disconnected", problemCode: 45, problemText: "Código 45: x" })])) !== null);
for (const [name, v] of [
  ["resposta nula", null],
  ["sem lista", { readAtMs: 1, elevated: null, skipped: 0 }],
  ["sem nome", report([dev({ name: "" })])],
  ["sem ID de instância", report([dev({ instanceId: undefined })])],
  ["situação desconhecida", report([dev({ status: "talvez" })])],
  ["'ok' com código de problema", report([dev({ problemCode: 10, problemText: "Código 10: x" })])],
  ["'ok' não presente", report([dev({ present: false })])],
  ["código sem explicação", report([noDriver(), dev({ instanceId: "X", status: "problem", problemCode: 10, problemText: null })])],
  ["desconectado presente sem código 45", report([dev({ status: "disconnected" })])],
  ["data em formato errado", report([dev({ driverDate: "02/01/2017" })])],
  ["ID de hardware vazio", report([dev({ hardwareIds: [""] })])],
  ["IDs de instância duplicados", report([dev(), dev()])],
  ["campo de texto ausente (undefined)", report([dev({ manufacturer: undefined })])],
] as [string, unknown][]) {
  check(`recusada: ${name}`, parseDeviceReport(v) === null);
}

console.log("--- Resumo e filtros ---");
const all = ok!.devices;
const s = summarize(all);
check("resumo por situação", s.total === 5 && s.present === 4 && s.byStatus.problem === 1 && s.byStatus.disabled === 1 && s.byStatus.disconnected === 1 && s.attention === 2);
const names = (o: Parameters<typeof filterDevices>[1]) => filterDevices(all, o).map((d) => d.name);
check("padrão: esconde ocultos e desconectados", JSON.stringify(names({ query: "", status: "todos", showHidden: false })) === JSON.stringify(["Controlador Ethernet", "Adaptador Wi-Fi", "Mouse USB"]));
check("problemas primeiro, depois desativados", names({ query: "", status: "todos", showHidden: true })[0] === "Controlador Ethernet" && names({ query: "", status: "todos", showHidden: true })[1] === "Adaptador Wi-Fi");
check("mostrar ocultos: todos", names({ query: "", status: "todos", showHidden: true }).length === 5);
check("'Exigem atenção'", JSON.stringify(names({ query: "", status: "atencao", showHidden: false })) === JSON.stringify(["Controlador Ethernet", "Adaptador Wi-Fi"]));
check("'Desconectados' mostra mesmo sem ocultos", JSON.stringify(names({ query: "", status: "disconnected", showHidden: false })) === JSON.stringify(["Pendrive antigo"]));
check("busca por INF", JSON.stringify(names({ query: "OEM4", status: "todos", showHidden: false })) === JSON.stringify(["Adaptador Wi-Fi", "Mouse USB"]));
check("busca por ID da instância", JSON.stringify(names({ query: "ven_10ec", status: "todos", showHidden: false })) === JSON.stringify(["Controlador Ethernet"]));
const hiddenProblem = parseDeviceReport(report([{ ...noDriver(), hidden: true }]))!.devices;
check("dispositivo com problema nunca é escondido pela opção de ocultos", filterDevices(hiddenProblem, { query: "", status: "todos", showHidden: false }).length === 1);

check("contagem de 'Todos' respeita ocultos (igual à tabela)", filterDevices(all, { query: "", status: "todos", showHidden: false }).length === 3 && filterDevices(all, { query: "", status: "todos", showHidden: true }).length === 5);
check("tabela vazia em 'Exigem atenção' não sugere mostrar ocultos", !emptyHint("atencao", "", false).body.includes("ocultos") && emptyHint("atencao", "", false).body.includes("nenhum dispositivo"));
check("tabela vazia por busca cita o termo", emptyHint("todos", " razer ", false).body.includes('"razer"'));
check("tabela vazia sem ocultos sugere a opção", emptyHint("ok", "", false).body.includes("Mostrar ocultos"));

console.log("--- Fluxo de 'Atualizar lista' ---");
const mkLog = () => {
  const lines: { level: string; msg: string }[] = [];
  const at = (level: string) => (msg: string) => lines.push({ level, msg });
  const log: DeviceLogger = { info: at("info"), success: at("success"), warning: at("warning"), error: at("error") };
  return { log, lines };
};
{
  const a = mkLog();
  const st = await loadDevices(async (): Promise<DeviceResult> => ({ status: "ok", report: ok! }), a.log, "[B2]");
  check("leitura ok devolve o relatório", st.status === "ok");
  check("registra início (somente leitura) e resumo", a.lines[0].msg.includes("somente leitura") && a.lines.some((l) => l.level === "success" && l.msg.includes("1 com problema, 1 desativado(s), 1 desconectado(s)")));
  check("dispositivo com problema registrado como erro com o código", a.lines.some((l) => l.level === "error" && l.msg.includes("Controlador Ethernet") && l.msg.includes("Código 28")));
  check("desativado registrado como aviso", a.lines.some((l) => l.level === "warning" && l.msg.includes("Adaptador Wi-Fi")));
  check("dispositivos funcionando não poluem o console", !a.lines.some((l) => l.msg.includes("Mouse USB")));
}
{
  const a = mkLog();
  await loadDevices(async () => ({ status: "ok", report: parseDeviceReport(report([dev()], { skipped: 3 }))! }), a.log, "[B2]");
  check("dispositivos ignorados são informados", a.lines.some((l) => l.level === "warning" && l.msg.includes("3 dispositivo(s)")));
}
{
  const a = mkLog();
  const st = await loadDevices(async () => ({ status: "error", message: "SetupAPI falhou" }), a.log, "[B2]");
  check("erro do backend vira estado de erro e linha de erro", st.status === "error" && a.lines.some((l) => l.level === "error" && l.msg.includes("SetupAPI falhou")));
}
check("navegador: leitura indisponível", (await listDevices()).status === "unavailable");

console.log("--- Tela ---");
const feature = SECTIONS.find((x) => x.id === "sistema")!.features.find((f) => f.id === "drivers")!;
check("cartão B2 disponível (sem \"Em desenvolvimento\")", feature.status === "disponivel");
check("tela registrada para o cartão B2", FEATURE_PAGES.drivers === DispositivosDriversPage);
const html = renderToStaticMarkup(
  createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature, runtime: "browser" } }, createElement(DispositivosDriversPage))),
);
const plain = html.replace(/<[^>]+>/g, " ");
check("aviso de somente leitura", plain.includes("Nenhum driver é") && plain.includes("instalado, atualizado, desativado ou removido"));
check("navegador: sem leitura e sem dados inventados", plain.includes("Lista não carregada") && !plain.includes("Mouse") && !plain.includes("presente(s)"));
check("navegador: botão de leitura pendente", html.includes("disponível apenas no aplicativo desktop."));
check("legenda com todas as situações", ["Com problema", "Desativado", "Funcionando", "Desconectado", "Não identificado"].every((l) => plain.includes(l)));

console.log("--- Código: segurança ---");
const rust = read("src-tauri/src/devices/mod.rs") + read("src-tauri/src/devices/parse.rs");
const prod = rust.split("#[cfg(test)]\nmod tests")[0];
for (const bad of ["Command::new", "SetupDiCallClassInstaller", "SetupDiSetClassInstallParams", "SetupDiRemoveDevice", "CM_Disable_DevNode", "CM_Enable_DevNode", "CM_Query_And_Remove", "CM_Reenumerate", "UpdateDriverForPlugAndPlayDevices", "DiInstallDriver", "pnputil", "powershell"]) {
  check(`backend não usa ${bad}`, !prod.toLowerCase().includes(bad.toLowerCase()));
}
check("lista em thread de bloqueio", /fn list_devices[\s\S]{0,120}spawn_blocking/.test(rust));
check("comando registrado", read("src-tauri/src/lib.rs").includes("devices::list_devices"));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');

process.exit(fail ? 1 : 0);
