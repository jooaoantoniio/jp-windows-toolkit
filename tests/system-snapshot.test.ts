// Aba B: validação da resposta de get_system_snapshot (dados sintéticos).
import { parseSystemSnapshot } from "../src/system/validate";
import { defaultProviderId, PROVIDERS } from "../src/system/providers";
import type { SystemCategory } from "../src/system/types";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const ok = <T>(value: T) => ({ status: "available", value });
const CATS: SystemCategory[] = ["windows", "cpu", "memory", "motherboard", "disks", "volumes", "network", "computerName", "privileges"];

/** Resposta sintética no formato do backend Rust. */
function fixture() {
  return {
    collectedAtMs: 1_700_000_000_000,
    windows: ok({ productName: "Windows 11 Pro", edition: "Professional", displayVersion: "24H2", build: "26100.1", architecture: "x64" }),
    cpu: ok({ name: "CPU de teste", physicalCores: 4, logicalCores: 8, baseClockMhz: null }),
    memory: ok({ totalBytes: 8 * 1024 ** 3, availableBytes: 2 * 1024 ** 3 }),
    motherboard: ok({ manufacturer: "Fabricante", product: null }),
    disks: ok([{ id: "0", model: "SSD de teste", mediaType: "SSD", busType: "NVMe", sizeBytes: 500_000_000_000 }]),
    volumes: ok([{ mountPoint: "D:\\", label: null, fileSystem: "NTFS", totalBytes: 1000, freeBytes: 400, isSystem: true }]),
    network: ok([{ name: "Wi-Fi", kind: "wifi", connected: true, ipv4: ["192.168.0.2"] }]),
    computerName: ok("PC-TESTE"),
    privileges: ok({ isElevated: false }),
  };
}

console.log("--- Resposta válida ---");
const s = parseSystemSnapshot(fixture());
check("fonte 'real'", s.source === "real");
check("collectedAt em ISO 8601", s.collectedAt === new Date(1_700_000_000_000).toISOString());
for (const c of CATS) check(`${c}: disponível`, s[c].status === "available");
check("valores null preservados (clock, produto, rótulo)", (() => {
  const cpu = s.cpu.status === "available" ? s.cpu.value : null;
  const mb = s.motherboard.status === "available" ? s.motherboard.value : null;
  const vol = s.volumes.status === "available" ? s.volumes.value[0] : null;
  return cpu?.baseClockMhz === null && mb?.product === null && vol?.label === null;
})());
check("unidade do sistema não precisa ser C:", s.volumes.status === "available" && s.volumes.value[0].mountPoint === "D:\\" && s.volumes.value[0].isSystem);

console.log("--- Campos extras são descartados ---");
const extra = fixture() as Record<string, any>;
extra.disks.value[0].serialNumber = "SERIAL-SECRETO";
extra.network.value[0].macAddress = "AA-BB-CC-DD-EE-FF";
extra.windows.value.productKey = "XXXXX-XXXXX";
extra.userName = "usuario";
const json = JSON.stringify(parseSystemSnapshot(extra));
for (const proibido of ["SERIAL-SECRETO", "AA-BB-CC", "XXXXX-XXXXX", "usuario", "serialNumber", "macAddress", "productKey"]) {
  check(`não repassa "${proibido}"`, !json.includes(proibido));
}

console.log("--- Categoria malformada não contamina as outras ---");
const cases: [string, (f: Record<string, any>) => void, SystemCategory][] = [
  ["livre > total", (f) => (f.volumes.value[0].freeBytes = 5000), "volumes"],
  ["ponto de montagem estranho", (f) => (f.volumes.value[0].mountPoint = "\\\\srv\\x"), "volumes"],
  ["IPv4 inválido", (f) => (f.network.value[0].ipv4 = ["999.1.1.1"]), "network"],
  ["tipo de rede desconhecido", (f) => (f.network.value[0].kind = "satélite"), "network"],
  ["tipo de mídia inventado", (f) => (f.disks.value[0].mediaType = "Ótimo"), "disks"],
  ["tamanho de disco 0", (f) => (f.disks.value[0].sizeBytes = 0), "disks"],
  ["memória disponível > total", (f) => (f.memory.value.availableBytes = 99 * 1024 ** 3), "memory"],
  ["núcleos negativos", (f) => (f.cpu.value.physicalCores = -1), "cpu"],
  ["nome do Windows vazio", (f) => (f.windows.value.productName = ""), "windows"],
  ["placa-mãe sem fabricante e modelo", (f) => (f.motherboard.value = { manufacturer: null, product: null }), "motherboard"],
  ["privilégio não booleano", (f) => (f.privileges.value.isElevated = "sim"), "privileges"],
  ["status desconhecido", (f) => (f.computerName = { status: "talvez", value: "X" }), "computerName"],
];
for (const [name, mutate, cat] of cases) {
  const f = fixture() as Record<string, any>;
  mutate(f);
  const r = parseSystemSnapshot(f);
  const others = CATS.filter((c) => c !== cat).every((c) => r[c].status === "available");
  check(`${name}: só "${cat}" fica indisponível`, r[cat].status === "unavailable" && others);
}

console.log("--- Indisponível vindo do backend ---");
const u = fixture() as Record<string, any>;
u.motherboard = { status: "unavailable", reason: "O fabricante não disponibiliza." };
const ru = parseSystemSnapshot(u);
check("motivo do backend é preservado", ru.motherboard.status === "unavailable" && ru.motherboard.reason === "O fabricante não disponibiliza.");
check("resposta que não é objeto: tudo indisponível, nada inventado", CATS.every((c) => parseSystemSnapshot("lixo")[c].status === "unavailable"));
check("resposta null: tudo indisponível", CATS.every((c) => parseSystemSnapshot(null)[c].status === "unavailable"));

console.log("--- Escolha do provedor ---");
check("fora do desktop o padrão é 'none' (nunca dados reais simulados)", defaultProviderId() === "none");
check("provedor real registrado", PROVIDERS.real.id === "real");

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
