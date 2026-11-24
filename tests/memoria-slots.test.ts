// B1 — slots de memória RAM: validação da resposta do backend, tela e conferências do código.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/core/components/feature/FeatureContext";
import { SECTIONS } from "../src/core/registry";
import { MemorySlotsInfo } from "../src/modules/sistema/pages/MemorySlotsInfo";
import { writeSessionState } from "../src/core/lib/sessionState";
import { LogProvider } from "../src/core/logging/LogProvider";
import { parseMemorySlots, readMemorySlots } from "../src/modules/sistema/memslots/api";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");
const GB = 1024 ** 3;
const mod = (slot: string | null, gb: number, speed: number | null, conf: number | null = speed) => ({ slot, capacityBytes: gb * GB, speedMhz: speed, configuredSpeedMhz: conf });

console.log("--- Validação ---");
const ok = parseMemorySlots({ totalSlots: 4, installed: 2, freeSlots: 2, modules: [mod("DIMM A1", 8, 3200), mod("DIMM B1", 8, 3200, 2933)] });
check("resposta válida: 4 slots, 2 pentes, 2 livres", ok?.totalSlots === 4 && ok.installed === 2 && ok.freeSlots === 2 && ok.modules.length === 2);
check("campos desconhecidos são descartados", !("serial" in (parseMemorySlots({ totalSlots: 2, installed: 1, freeSlots: 1, modules: [{ ...mod("A", 8, 3200), serial: "X" }] })!.modules[0] as object)));
check("total desconhecido: livres também desconhecido", parseMemorySlots({ totalSlots: null, installed: 2, freeSlots: null, modules: [mod("A", 8, 3200), mod("B", 8, 3200)] })?.freeSlots === null);
check("recusa livres incoerentes com total − instalados", parseMemorySlots({ totalSlots: 4, installed: 2, freeSlots: 3, modules: [mod("A", 8, 1), mod("B", 8, 1)] }) === null);
check("recusa 'instalados' diferente da lista de pentes", parseMemorySlots({ totalSlots: 4, installed: 3, freeSlots: 1, modules: [mod("A", 8, 1)] }) === null);
check("recusa total menor que instalados", parseMemorySlots({ totalSlots: 1, installed: 2, freeSlots: 0, modules: [mod("A", 8, 1), mod("B", 8, 1)] }) === null);
check("recusa formatos inválidos", parseMemorySlots(null) === null && parseMemorySlots({}) === null && parseMemorySlots({ totalSlots: 2, installed: 1, freeSlots: 1, modules: ["x"] }) === null);
check("no navegador, nada é lido", (await readMemorySlots()).status === "unavailable");

console.log("--- Tela ---");
const feature = SECTIONS.flatMap((s) => s.features).find((f) => f.id === "diagnostico")!;
const render = (demo = false) =>
  renderToStaticMarkup(createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature, runtime: "tauri" } }, createElement(MemorySlotsInfo, { demo }))));
writeSessionState("b1.memslots", { status: "ok", slots: ok });
const html = render();
check("mostra total de slots, pentes instalados e slots livres", /Total de slots<\/dt><dd>4</.test(html) && /Pentes instalados<\/dt><dd>2</.test(html) && /Slots livres<\/dt><dd>2</.test(html));
check("lista com slot, capacidade (GB) e velocidade de cada pente", html.includes("DIMM A1") && html.includes("DIMM B1") && (html.match(/8 GB/g) ?? []).length === 2 && html.includes("3.200 MHz"));
check("mostra a velocidade em uso quando é diferente da nominal", html.includes("em uso: 2.933 MHz"));
writeSessionState("b1.memslots", { status: "ok", slots: parseMemorySlots({ totalSlots: null, installed: 1, freeSlots: null, modules: [mod(null, 16, null)] }) });
const unknown = render();
check("total e livres não informados aparecem como 'Não informado' (sem inventar número)", (unknown.match(/Não informado/g) ?? []).length === 2 && unknown.includes("16 GB"));
check("em demonstração, não mostra slots fictícios", render(true).includes("só na leitura real"));
writeSessionState("b1.memslots", { status: "error", message: "falhou" });
check("erro da leitura é mostrado no cartão", render().includes("Slots de memória: falhou"));

console.log("--- Código ---");
const rust = read("src-tauri/src/modules/sistema/memslots/mod.rs");
check("usa Win32_PhysicalMemoryArray (slots) e Win32_PhysicalMemory (pentes)", rust.includes("Win32_PhysicalMemoryArray") && rust.includes("Win32_PhysicalMemory)"));
check("lê slot, capacidade e velocidade; não lê número de série", /DeviceLocator/.test(rust) && /Capacity/.test(rust) && /\.Speed/.test(rust) && !/SerialNumber|PartNumber/.test(rust));
check("comando registrado", read("src-tauri/src/lib.rs").includes("memslots::read_memory_slots"));
check("cartão Memória RAM do Diagnóstico exibe os slots", /<MemorySlotsInfo demo=\{demo\} \/>/.test(read("src/modules/sistema/pages/DiagnosticoSistemaPage.tsx")));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
