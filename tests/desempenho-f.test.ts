// F — Desempenho: catálogos iguais ao backend, validação das respostas, alvo de rede e relatório TXT/HTML.
import { readFileSync } from "node:fs";
import { parseDiagnosis, parseDrives, parseLive, parseServices, parseStartup, parseQuality, validTarget, type Diagnosis } from "../src/modules/desempenho/api";
import { buildHtmlReport, buildTextReport, checkCustomSteps, CLEAN_IDS, PROFILE_STEPS, STEPS, formatUptime, usageTone } from "../src/modules/desempenho/view";
import moduleDef from "../src/modules/desempenho/module";

let fail = 0;
const check = (n: string, c: boolean) => { if (!c) fail++; console.log(`${c ? "PASS" : "FAIL"}  ${n}`); };

// --- Catálogos espelhados do Rust ---
const opt = readFileSync("src-tauri/src/modules/desempenho/optimize.rs", "utf8");
const rustSteps = [...(opt.split("pub const STEPS")[1].split("];")[0].matchAll(/\("([a-z-]+)", "([^"]+)", (true|false)\)/g))].map((m) => ({ id: m[1], label: m[2], admin: m[3] === "true" }));
check(`passos iguais ao backend (${rustSteps.length})`, JSON.stringify(rustSteps) === JSON.stringify(STEPS.map((s) => ({ id: s.id, label: s.label, admin: s.admin }))));
const profileBlock = (p: string) => [...opt.split(`"${p}" => Some(vec![`)[1].split("])")[0].matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
check("perfil Equilibrado igual ao backend", JSON.stringify(profileBlock("equilibrado")) === JSON.stringify(PROFILE_STEPS.equilibrado));
check("perfil Alto Desempenho igual ao backend", JSON.stringify(profileBlock("alto-desempenho")) === JSON.stringify(PROFILE_STEPS["alto-desempenho"]));
check("nenhum perfil automático esvazia a Lixeira", !Object.values(PROFILE_STEPS).some((l) => l.includes("esvaziar-lixeira")));
check("perfis automáticos não desfragmentam", !Object.values(PROFILE_STEPS).some((l) => l.includes("desfragmentar-hd")));
const cleanup = readFileSync("src-tauri/src/modules/manutencao/cleanup/mod.rs", "utf8");
const allIds = [...cleanup.split("ALL_IDS: [&str; 8] = [")[1].split("]")[0].matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
check("categorias da limpeza iguais ao backend (ALL_IDS)", JSON.stringify(allIds) === JSON.stringify(CLEAN_IDS));

// --- Passos personalizados ---
check("personalizado vazio é recusado", checkCustomSteps([]) !== null);
check("dois planos de energia são recusados", checkCustomSteps(["energia-equilibrado", "energia-alto-desempenho"]) !== null);
check("passo desconhecido é recusado", checkCustomSteps(["formatar-c"]) !== null);
check("passos válidos passam", checkCustomSteps(["limpar-temp-usuario", "trim-ssd"]) === null);

// --- Módulo ---
check("módulo C (Desempenho) com 10 telas, uma por cartão", moduleDef.key === "C" && moduleDef.features.length === 10 && moduleDef.features.every((f) => moduleDef.pages[f.id]));
check("códigos C1–C10 em sequência (C10 = Limpeza Completa por script)", moduleDef.features.map((f) => f.code).join() === "C1,C2,C3,C4,C5,C6,C7,C8,C9,C10" && moduleDef.features[9].id === "limpeza-turbo");
check("rótulo curto no menu", moduleDef.label === "Desempenho" && moduleDef.subtitle.includes("Professional Performance Optimizer"));
check("painel em tempo real no módulo", typeof moduleDef.aside === "function");

// --- Validação das respostas ---
check("painel: leitura válida", parseLive({ cpuPercent: 12.5, ramPercent: 80, ramUsedBytes: 1, ramTotalBytes: 2, diskPercent: null, systemDrive: "C:", diskFreeBytes: 5, diskTotalBytes: 10, uptimeSeconds: 60, processes: 200 })?.cpuPercent === 12.5);
check("painel: porcentagem acima de 100 é descartada", parseLive({ cpuPercent: 150 }) === null);
const disk = { drive: "C:", fileSystem: "NTFS", done: null, error: null };
check("unidades: TRIM em SSD aceito", parseDrives([{ ...disk, media: "ssd", action: "trim" }])?.length === 1);
check("unidades: desfragmentar SSD descarta a leitura", parseDrives([{ ...disk, media: "ssd", action: "defrag" }]) === null);
check("unidades: TRIM em HD descarta a leitura", parseDrives([{ ...disk, media: "hdd", action: "trim" }]) === null);
const svc = { name: "WSearch", displayName: "Windows Search", state: "Running", start: "delayed-auto", description: null, category: "opcionais", changeable: true, impact: "Médio", recommendation: "x" };
check("serviços: opcional alterável aceito", parseServices([svc])?.[0].changeable === true);
check("serviços: essencial marcado como alterável descarta a resposta", parseServices([{ ...svc, category: "essenciais" }]) === null);
check("serviços: tipo de início desconhecido descarta", parseServices([{ ...svc, start: "boot" }]) === null);
const entry = { id: "hkcu-run|OneDrive", source: "hkcu-run", sourceLabel: "Registro (usuário)", scope: "user", name: "OneDrive", command: "x", path: null, exists: true, enabled: true, company: null, description: null, product: null, version: null, sizeBytes: null, signer: null, signed: true, protected: false, protectReason: null, impact: "alto", recommendation: null };
check("inicialização: item válido aceito", parseStartup([entry])?.length === 1);
check("inicialização: id que não bate com a origem descarta", parseStartup([{ ...entry, id: "hklm-run|OneDrive" }]) === null);
check("inicialização: ids repetidos descartam", parseStartup([entry, entry]) === null);
const q = { label: "Gateway", target: "192.168.0.1", sent: 20, received: 21, lossPercent: 0, minMs: 1, avgMs: 1, maxMs: 2, jitterMs: 0, verdict: "boa" };
check("rede: mais respostas que pacotes descarta", parseQuality({ results: [q], dns: [] }) === null);
check("rede: resultado válido aceito", parseQuality({ results: [{ ...q, received: 20 }], dns: [{ name: "www.google.com", ok: true, ms: 12, addresses: ["1.2.3.4"] }] })?.results.length === 1);

// --- Alvo das ferramentas de rede (mesma regra do backend) ---
for (const ok of ["8.8.8.8", "192.168.0.1", "www.google.com", "servidor-01", "router.local"]) check(`alvo aceito: ${ok}`, validTarget(ok));
for (const bad of ["", "192.168.001.1", "999.1.1.1", "1.2.3", "-n 100 x", "a b", "x;calc", "\"x\"", ".com", "host..local"]) check(`alvo recusado: ${JSON.stringify(bad)}`, !validTarget(bad));

// --- Formatação ---
check("tempo ligado em dias", formatUptime(3 * 86400 + 4 * 3600) === "3 d 4 h");
check("faixas de uso", usageTone(50) === "ok" && usageTone(80) === "warn" && usageTone(95) === "error");

// --- Relatório ---
const raw = {
  readAtMs: 1, computer: "PC-<TESTE>", model: "X", domain: null, os: "Windows 11 Pro", osBuild: "26100", architecture: "64 bits", cpuName: "i5", cpuCores: 4, cpuThreads: 8, cpuMhz: 2500,
  ramTotalBytes: 8 * 2 ** 30, ramFreeBytes: 2 ** 30, disks: [{ model: "NVMe", kind: "NVMe", sizeBytes: 512e9, health: "Healthy" }], systemDiskKind: "NVMe",
  volumes: [{ letter: "C", label: null, fileSystem: "NTFS", sizeBytes: 500e9, freeBytes: 100e9, system: true }], topCpu: [{ name: "chrome", pid: 1, cpuPercent: 5, memoryBytes: 100 }], topMemory: [],
  processes: 200, backgroundCount: 150, backgroundTop: [], servicesRunning: 100, servicesTotal: 300, autoServicesStopped: [], startupEnabled: 9, startupHeavy: [], rebootPending: ["Windows Update"],
  imageHealth: null, security: { defenderRealtime: true, defenderSignatureAgeDays: 1, antivirus: [["Microsoft Defender", true]], firewall: [["Domain", false]] }, powerPlan: "Equilibrado",
  powerPlanGuid: "381b4222-f694-41f0-9685-ff5bb260df2e", highPerformanceAvailable: false, hasBattery: true, uptimeSeconds: 3600, elevated: false,
  assessment: { score: 55, rating: "atencao", label: "Atenção", findings: [{ level: "atencao", area: "Segurança", message: "Firewall desligado nos perfis: Domain.", recommendation: "Ligue o Firewall.", tool: null }] },
};
const d = parseDiagnosis(raw) as Diagnosis;
check("diagnóstico válido aceito", d !== null && d.assessment.score === 55);
check("diagnóstico com nota acima de 100 descartado", parseDiagnosis({ ...raw, assessment: { ...raw.assessment, score: 120 } }) === null);
check("diagnóstico com classificação desconhecida descartado", parseDiagnosis({ ...raw, assessment: { ...raw.assessment, rating: "otimo" } }) === null);
const input = { diagnosis: d, startup: null, history: null, optimization: null, network: null, generatedAt: new Date(2026, 11, 4, 10, 5) };
const txt = buildTextReport(input);
const html = buildHtmlReport(input);
check("TXT tem classificação, problema e recomendação", txt.includes("Atenção (55/100)") && txt.includes("Firewall desligado") && txt.includes("Ligue o Firewall."));
check("TXT usa quebras de linha do Windows", txt.includes("\r\n"));
check("HTML começa com <!DOCTYPE html> (exigido pelo backend)", html.startsWith("<!DOCTYPE html>"));
check("HTML escapa o nome do computador", html.includes("PC-&lt;TESTE&gt;") && !html.includes("PC-<TESTE>"));
check("HTML sem scripts", !/<script/i.test(html));
check("data do relatório", txt.includes("04/12/2026 10:05"));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
