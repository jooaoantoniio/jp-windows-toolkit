// Faixa de resumo da máquina: lógica dos chips (estados, cores) e garantia de que não há chaves. Dados sintéticos.
import { readFileSync } from "node:fs";
import { activationChip, bitlockerChip, buildChips, cpuChip, diskChip, ramChip, windowsChip, type Source } from "../src/core/summary/chips";
import { unavailableProvider } from "../src/core/services/system/providers";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const L = { status: "loading" } as const;
const U = (reason = "falhou"): Source<never> => ({ status: "unavailable", reason });

console.log("--- Carregando / indisponível ---");
const none = { snapshot: L, health: L, license: L, bitlocker: L };
check("6 chips, todos 'carregando' no início", buildChips(none).length === 6 && buildChips(none).every((c) => c.state === "loading"));
const failed = { snapshot: U(), health: U(), license: U(), bitlocker: U() };
check("falha de leitura: todos 'indisponível'", buildChips(failed).every((c) => c.state === "unavailable"));
const snapNone = { status: "ok", data: await unavailableProvider.collect() } as const;
check("snapshot sem integração: Windows/CPU/RAM indisponíveis com motivo", [windowsChip(snapNone), cpuChip(snapNone), ramChip(snapNone)].every((c) => c.state === "unavailable" && !!(c as any).reason));
check("cada fonte falha sozinha, sem afetar as outras", activationChip(U()).state === "unavailable" && bitlockerChip({ status: "ok", data: { readAtMs: 0, computer: null, failed: 0, volumes: [{ drive: "C:", protection: "off", conversion: "decrypted", percent: null, method: null, lock: null, protectors: [] }] } }).state === "ready");

console.log("--- Valores ---");
const GB = 1024 ** 3;
const snap: Source<any> = {
  status: "ok",
  data: {
    windows: { status: "available", value: { productName: "Windows 11 Pro", edition: "Professional", displayVersion: "24H2", build: "26100", architecture: "x64", installDate: null } },
    cpu: { status: "available", value: { name: "CPU X", physicalCores: 4, logicalCores: 8, baseClockMhz: 3000 } },
    memory: { status: "available", value: { totalBytes: 16 * GB, availableBytes: null } },
    disks: { status: "available", value: [{ id: "0", model: "m", mediaType: "SSD", busType: "NVMe", sizeBytes: GB }] },
  },
};
const w = windowsChip(snap) as any;
check("Windows: edição · versão", w.value === "Windows 11 Pro · 24H2");
check("CPU: nome", (cpuChip(snap) as any).value === "CPU X");
check("RAM: total em GB", /16/.test((ramChip(snap) as any).value));

const metrics = { temperatureC: null, powerOnHours: null, powerCycles: null, reallocatedSectors: null, pendingSectors: null, uncorrectableSectors: null, reportedUncorrectable: null, crcErrors: null, mediaErrors: null, unsafeShutdowns: null, percentageUsed: 4, availableSpare: null, criticalWarning: 0 };
const disk = (over: any = {}, smart: any = {}) => ({ number: 0, model: "m", vendor: null, sizeBytes: GB, bus: "NVMe", mediaType: "SSD", removable: false, smart: { status: "available", source: "nvme-log", predictFailure: false, metrics, attributes: [], detail: null, errorCode: null, ...smart }, ...over });
const h = (d: any): Source<any> => ({ status: "ok", data: { readAtMs: 0, elevated: true, disks: [d] } });
const d1 = diskChip(snap, h(disk())) as any;
check("Disco NVMe: 'SSD · 96%' e verde", d1.value === "SSD · 96%" && d1.tone === "ok");
check("Disco que prevê falha: vermelho", (diskChip(snap, h(disk({}, { predictFailure: true }))) as any).tone === "bad");
check("Disco sem permissão: tipo + veredito, amarelo, sem inventar %", (() => { const c = diskChip(snap, h(disk({}, { status: "needsAdmin" }))) as any; return c.tone === "warn" && !/%/.test(c.value); })());
check("Saúde falhou mas o tipo é conhecido: 'saúde indisponível' (amarelo)", (() => { const c = diskChip(snap, U()) as any; return /saúde indisponível/.test(c.value) && c.tone === "warn"; })());
check("Disco: ignora removível quando há um interno", (() => { const c = diskChip(snap, { status: "ok", data: { readAtMs: 0, elevated: true, disks: [disk({ number: 1, removable: true, mediaType: "HDD" }), disk({ number: 2 })] } }) as any; return c.value.startsWith("SSD"); })());
check("Disco: carregando enquanto a saúde não chega", diskChip(snap, L).state === "loading");

const lic = (status: string): Source<any> => ({ status: "ok", data: { status } });
check("Ativação: ativado=verde, não ativado=vermelho, carência=amarelo", (activationChip(lic("licensed")) as any).tone === "ok" && (activationChip(lic("unlicensed")) as any).tone === "bad" && (activationChip(lic("grace")) as any).tone === "warn");
const bl = (p: string): Source<any> => ({ status: "ok", data: { readAtMs: 0, computer: null, failed: 0, volumes: [{ drive: "C:", protection: p, conversion: "unknown", percent: null, method: null, lock: null, protectors: [] }] } });
check("BitLocker ligado: 'Ligado' amarelo (salvar a chave)", (() => { const c = bitlockerChip(bl("on")) as any; return c.value === "Ligado" && c.tone === "warn" && /Salve a chave/.test(c.hint); })());
check("BitLocker desligado: 'Desligado' verde", (() => { const c = bitlockerChip(bl("off")) as any; return c.value === "Desligado" && c.tone === "ok"; })());
check("BitLocker desconhecido: indisponível", bitlockerChip(bl("unknown")).state === "unavailable");

console.log("--- Privacidade e integração ---");
const src = ["chips.ts", "useMachineSummary.ts", "MachineSummaryBar.tsx"].map((f) => readFileSync(`src/core/summary/${f}`, "utf8")).join("\n");
check("a faixa não usa chave de produto nem chave/senha de recuperação", !/productKey|product_key|recoveryKey|recovery-password|RecoveryPassword|protectorId/i.test(src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")));
check("os indicadores aparecem no topo dos módulos marcados (machineSummary)", /top=\{activeSection\.machineSummary \? <MachineSummaryBar/.test(readFileSync("src/core/App.tsx", "utf8")));
check("só Formatação e Sistema mostram os indicadores", (await import("../src/core/registry")).ALL_MODULES.filter((m) => m.machineSummary).map((m) => m.id).sort().join(",") === "formatacao,sistema");
check("a faixa usa as leituras existentes (snapshot, saúde, licença, BitLocker)", /collect\(\)/.test(src) && /readDiskHealth/.test(src) && /readLicense/.test(src) && /readBitlocker/.test(src));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
