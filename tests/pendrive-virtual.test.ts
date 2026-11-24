// A2 — Pendrive Virtual, fase de identificação (somente leitura).
import { readFileSync, readdirSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { CapacityValue, isoLogDetails, ReviewSummary } from "../src/modules/uteis/pages/PendriveDisplay";
import { formatExactBytes, formatGiB, formatGiBExact, GIB } from "../src/core/lib/format";
import { listMediaCandidates, selectIso } from "../src/modules/uteis/media/api";
import { compareIdentity, trackDevice, trackingMessage } from "../src/modules/uteis/media/identity";
import { canWrite, confirmationPhrase, isConfirmationValid, selectableDevice, writeEffects } from "../src/modules/uteis/media/review";
import type { MediaDevice, MediaListing } from "../src/modules/uteis/media/types";
import { parseIsoInfo, parseMediaListing } from "../src/modules/uteis/media/validate";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const BS = String.fromCharCode(92); // barra invertida (IDs PnP)
// Identificadores FICTÍCIOS (nenhum vem de hardware real).
const PNP_SYS = `SCSI${BS}DISK&VEN_&PROD_SSD_INTERNO${BS}0&FICTICIO&0&000000`;
const PNP_A = `USBSTOR${BS}DISK&VEN_SANDISK&PROD_CRUZER_FIT&REV_1.27${BS}4C530001&0`;
const PNP_B = `USBSTOR${BS}DISK&VEN_SANDISK&PROD_CRUZER_FIT&REV_1.27${BS}4C530099&0`;

const sysDisk = (): Record<string, unknown> => ({
  number: 0, model: "SSD Interno", sizeBytes: 480_000_000_000, bus: "SATA", removable: false,
  serialNumber: "SERIAL-FICTICIO-0001", pnpId: PNP_SYS,
  volumes: [{ letter: "C:", label: null, fileSystem: "NTFS", totalBytes: 479_000_000_000, freeBytes: 280_000_000_000 }],
  isSystemDisk: true, holdsIso: false, eligible: false, reasons: ["Disco do sistema: contém o Windows."], warnings: [],
});
const usbDisk = (): Record<string, unknown> => ({
  number: 1, model: "Pendrive Teste", sizeBytes: 7_914_651_648, bus: "USB", removable: true,
  serialNumber: "4C530001", pnpId: PNP_A,
  volumes: [{ letter: "E:", label: "DADOS", fileSystem: "FAT32", totalBytes: 7_896_825_856, freeBytes: 2_810_351_616 }],
  isSystemDisk: false, holdsIso: false, eligible: true, reasons: [],
  warnings: ["Contém dados: 4,74 GiB (5.086.474.240 bytes) em uso em E: — TUDO será apagado na gravação."],
});
const listing = (devices: unknown[]) => ({ readAtMs: 1, systemDisk: 0, isoDisk: null, devices });

console.log("--- Validação da ISO ---");
const iso = { fileName: "Win11.iso", sizeBytes: 5_800_000_000, format: "ISO 9660 + UDF", volumeLabel: "CCCOMA", drive: "C:" };
check("ISO válida aceita", parseIsoInfo(iso)?.fileName === "Win11.iso");
check("formato desconhecido recusado", parseIsoInfo({ ...iso, format: "ZIP" }) === null);
check("unidade malformada recusada", parseIsoInfo({ ...iso, drive: "C:\\Users" }) === null);
check("campo extra (caminho) não é repassado", !JSON.stringify(parseIsoInfo({ ...iso, path: "C:\\x\\Win11.iso" })).includes("path"));

console.log("--- Validação da lista de dispositivos ---");
const ok = parseMediaListing(listing([sysDisk(), usbDisk()]));
check("lista válida aceita (2 discos)", ok?.devices.length === 2);
check("disco elegível COM motivo de bloqueio é recusado", parseMediaListing(listing([{ ...usbDisk(), reasons: ["x"] }])) === null);
check("disco do sistema marcado como elegível é recusado", parseMediaListing(listing([{ ...sysDisk(), eligible: true, reasons: [] }])) === null);
check("disco da ISO marcado como elegível é recusado", parseMediaListing(listing([{ ...usbDisk(), holdsIso: true }])) === null);
check("números de disco repetidos são recusados", parseMediaListing(listing([usbDisk(), usbDisk()])) === null);
check("volume com livre > total é recusado", parseMediaListing(listing([{ ...usbDisk(), volumes: [{ letter: "E:", label: null, fileSystem: null, totalBytes: 1, freeBytes: 2 }] }])) === null);
check("campo extra desconhecido não é repassado", !JSON.stringify(parseMediaListing(listing([{ ...usbDisk(), firmware: "XYZ987" }]))).includes("XYZ987"));
check("nº de série e ID PnP são repassados", ok?.devices[1].serialNumber === "4C530001" && ok?.devices[1].pnpId === PNP_A);
const noIds = parseMediaListing(listing([{ ...usbDisk(), serialNumber: null, pnpId: null }]));
check("identificadores ausentes chegam como null (não inventados)", noIds?.devices[0].serialNumber === null && noIds?.devices[0].pnpId === null);
check("campo de identificador ausente (undefined) é recusado", parseMediaListing(listing([(({ pnpId: _p, ...rest }) => rest)(usbDisk())])) === null);
check("identificador vazio é recusado", parseMediaListing(listing([{ ...usbDisk(), serialNumber: "" }])) === null);
check("identificador com espaços nas pontas é recusado", parseMediaListing(listing([{ ...usbDisk(), serialNumber: " 4C53 " }])) === null);
check("identificador não textual é recusado", parseMediaListing(listing([{ ...usbDisk(), pnpId: 123 }])) === null);
check("identificador longo demais é recusado", parseMediaListing(listing([{ ...usbDisk(), pnpId: "X".repeat(513) }])) === null);

console.log("--- Unidades: GiB (1 GiB = 1.073.741.824 bytes) ---");
check("GIB = 1.073.741.824", GIB === 1_073_741_824);
check("1 GiB exato", formatGiB(GIB) === "1,00 GiB");
check("pendrive real: 8.004.304.896 bytes = 7,45 GiB", formatGiB(8_004_304_896) === "7,45 GiB");
check("ISO real: 8.731.574.272 bytes = 8,13 GiB", formatGiB(8_731_574_272) === "8,13 GiB");
check("mínimo: 7.500.000.000 bytes = 6,98 GiB", formatGiB(7_500_000_000) === "6,98 GiB");
check("SSD 480 GB = 447,13 GiB", formatGiB(480_103_981_056) === "447,13 GiB");
check("zero", formatGiB(0) === "0,00 GiB");
check("valor inválido -> —", formatGiB(-1) === "—" && formatGiB(1.5) === "—" && formatGiB(Number.NaN) === "—");
check("bytes exatos com separador", formatExactBytes(8_004_304_896) === "8.004.304.896 bytes" && formatExactBytes(999) === "999 bytes");
check("formato completo igual ao do backend", formatGiBExact(8_004_304_896) === "7,45 GiB (8.004.304.896 bytes)");
const rustParse = read("src-tauri/src/shared/media/parse.rs");
check("Rust usa o mesmo GIB", /pub const GIB: u64 = 1_073_741_824;/.test(rustParse));
const minRust = Number((/pub const MIN_CAPACITY: u64 = ([\d_]+);/.exec(rustParse)?.[1] ?? "").replace(/_/g, ""));
const pageSrc = read("src/modules/uteis/pages/PendriveVirtualPage.tsx");
const minTs = Number((/const MIN_CAPACITY_BYTES = ([\d_]+);/.exec(pageSrc)?.[1] ?? "").replace(/_/g, ""));
check(`mínimo exibido na tela = mínimo aplicado no backend (${minRust} bytes)`, minRust === 7_500_000_000 && minTs === minRust);
check("mensagens do backend não usam mais o GB decimal antigo", !/fn gb\(|1_000_000_000\.0/.test(rustParse) && /size_text\(f\.size_bytes\)/.test(rustParse));
check("tela da A2 não usa formatBytes (unidade 'GB' binária)", !/formatBytes/.test(pageSrc) && /formatGiBExact\(d\.sizeBytes\)/.test(pageSrc));
const displaySrc = read("src/modules/uteis/pages/PendriveDisplay.tsx");
check("tela exibe 'Não disponível' para identificador ausente", /Não disponível/.test(displaySrc) && /<IdValue value=\{d\.serialNumber\}/.test(pageSrc) && /<IdValue value=\{d\.pnpId\}/.test(pageSrc));
// Coerência das mensagens: valores de exemplo como o backend os escreve batem com formatGiBExact.
const reasonExample = `Menor que a ISO selecionada: dispositivo com ${formatGiBExact(8_004_304_896)} < ISO com ${formatGiBExact(8_731_574_272)}.`;
check("mensagem de bloqueio por tamanho igual à verificada no Rust", rustParse.includes(reasonExample));

console.log("--- Apresentação (componentes renderizados, dados sintéticos) ---");
const mkDev = (o: Record<string, unknown>) => parseMediaListing(listing([{ ...usbDisk(), ...o }]))!.devices[0];
const html = (el:Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const plain = (h: string) => h.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const isoReal = { fileName: "Windows11.iso", sizeBytes: 8_731_574_272, format: "ISO 9660 + UDF" as const, volumeLabel: "CCCOMA_X64FRE_PT-BR_DV9", drive: "C:" };
const isoTiny = { fileName: "teste-valido.iso", sizeBytes: 1_179_648, format: "ISO 9660 + UDF" as const, volumeLabel: "JP_TESTE_A2", drive: "C:" };
check("log da ISO: espaço antes do formato", isoLogDetails(isoReal) === "8,13 GiB (8.731.574.272 bytes), ISO 9660 + UDF, rótulo CCCOMA_X64FRE_PT-BR_DV9");
check("log da ISO sem rótulo", isoLogDetails({ ...isoTiny, volumeLabel: null }) === "0,00 GiB (1.179.648 bytes), ISO 9660 + UDF");
check("log da ISO: mensagem preservada na página", /ISO válida: \$\{r\.iso\.fileName\} \(\$\{isoLogDetails\(r\.iso\)\}\)\./.test(pageSrc));
check("log da ISO: nenhuma vírgula colada ao formato", !/\),ISO/.test(isoLogDetails(isoReal)) && !/\},\$\{r\.iso\.format\}/.test(pageSrc));
for (const [label, bytes, gib, exact] of [
  ["grande (SSD 480 GB)", 480_103_981_056, "447,13 GiB", "480.103.981.056 bytes"],
  ["muito grande (2 TB)", 2_000_398_934_016, "1863,02 GiB", "2.000.398.934.016 bytes"],
  ["pendrive 8 GB", 8_004_304_896, "7,45 GiB", "8.004.304.896 bytes"],
  ["pequena (1,1 MB)", 1_179_648, "0,00 GiB", "1.179.648 bytes"],
  ["zero", 0, "0,00 GiB", "0 bytes"],
] as const) {
  const h = html(createElement(CapacityValue, { bytes }));
  check(`capacidade ${label}: GiB numa linha e bytes na segunda`,
    h === `<span class="media-cap"><span class="media-cap__gib">${gib}</span><span class="media-cap__bytes">${exact}</span></span>`, h);
}
const css = read("src/core/styles/pages/formatacao.css");
check("CSS: GiB sem quebra de linha", /\.media-cap__gib\s*\{[^}]*white-space:\s*nowrap/.test(css));
check("CSS: bytes em segunda linha com fonte menor", /\.media-cap\s*\{[^}]*flex-direction:\s*column/.test(css) && /\.media-cap__bytes\s*\{[^}]*font-size:\s*10\.5px/.test(css));
check("CSS: regra responsiva da lista mantida", /@media \(max-width: 1100px\)\s*\{\s*\.media-row__facts\s*\{\s*grid-template-columns: auto 1fr;/.test(css));
check("linha do disco usa CapacityValue", /<CapacityValue bytes=\{d\.sizeBytes\} \/>/.test(pageSrc));
const pen1 = mkDev({});
const rev1 = plain(html(createElement(ReviewSummary, { iso: isoTiny, device: pen1 })));
check("revisão: origem sem parênteses redundantes", rev1.includes("Origemteste-valido.iso — 0,00 GiB (1.179.648 bytes)Destino"), rev1);
check("revisão: destino com unidade", rev1.includes("DestinoDisco 1 — Pendrive Teste — 7,37 GiB (7.914.651.648 bytes) — unidade E:Nº de série"), rev1);
check("revisão: nenhum '((' ou ') ('", !/\(\(|\)\)|\) \(/.test(rev1), rev1);
check("revisão: identificadores", rev1.includes("Nº de série4C530001") && rev1.includes(`ID PnP${PNP_A}`));
const rev2 = plain(html(createElement(ReviewSummary, { iso: isoReal, device: mkDev({ volumes: [...pen1.volumes, { letter: "F:", label: null, fileSystem: "NTFS", totalBytes: 10, freeBytes: 5 }] }) })));
check("revisão: várias unidades", rev2.includes("— unidades E:, F:"), rev2);
const rev3 = plain(html(createElement(ReviewSummary, { iso: isoReal, device: mkDev({ volumes: [], model: null, serialNumber: null, pnpId: null }) })));
check("revisão: sem volume, sem modelo e sem identificadores (nada inventado)",
  rev3.includes("DestinoDisco 1 — modelo desconhecido — 7,37 GiB (7.914.651.648 bytes)Nº de sérieNão disponívelID PnPNão disponível"), rev3);
check("revisão continua com 'Gravar' bloqueado (2 PendingAction)", (pageSrc.match(/<PendingAction label="Gravar"/g) ?? []).length === 2);

console.log("--- Identidade entre leituras (dados sintéticos) ---");
const mk = (o: Record<string, unknown>) => parseMediaListing(listing([{ ...usbDisk(), ...o }]))!.devices[0];
const lst = (...ds: Record<string, unknown>[]) => parseMediaListing({ readAtMs: 2, systemDisk: 0, isoDisk: null, devices: [sysDisk(), ...ds] })!;
const prev = mk({});
check("compare: mesmo PnP e série = same", compareIdentity(prev, mk({ number: 3 })) === "same");
check("compare: outra série/PnP = different", compareIdentity(prev, mk({ serialNumber: "4C530099", pnpId: PNP_B })) === "different");
check("compare: PnP igual mas série diferente = different", compareIdentity(prev, mk({ serialNumber: "4C530099" })) === "different");
check("compare: sem identificador em comum = unknown", compareIdentity(prev, mk({ serialNumber: null, pnpId: null })) === "unknown");
check("compare: modelo/tamanho/número iguais não provam identidade", compareIdentity(mk({ serialNumber: null, pnpId: null }), mk({ serialNumber: null, pnpId: null })) === "unknown");

let t = trackDevice(prev, lst(usbDisk()));
check("sem mudança: unchanged", t.kind === "unchanged");
t = trackDevice(prev, lst({ ...usbDisk(), number: 2 }));
check("mudança no número do disco (1 → 2): renumbered", t.kind === "renumbered" && t.device.number === 2 && t.from === 1);
check("mensagem de renumeração cita o novo número", trackingMessage(prev, t).text.includes("agora é o Disco 2") && trackingMessage(prev, t).level === "warn");
const vol = (letter: string) => [{ letter, label: "DADOS", fileSystem: "FAT32", totalBytes: 7_896_825_856, freeBytes: 2_810_351_616 }];
t = trackDevice(prev, lst({ ...usbDisk(), volumes: vol("F:") }));
check("mudança na letra da unidade (E: → F:): letters-changed", t.kind === "letters-changed" && t.from === "E:" && t.to === "F:");
check("mensagem de letra cita E: → F:", trackingMessage(prev, t).text.includes("E: → F:"));
t = trackDevice(prev, lst({ ...usbDisk(), number: 4, volumes: vol("G:") }));
check("número e letra mudam juntos: renumbered (prioridade ao número)", t.kind === "renumbered" && t.device.number === 4);
t = trackDevice(prev, lst({ ...usbDisk(), serialNumber: "4C530099", pnpId: PNP_B }));
check("troca de dispositivo (mesmo nº, modelo e tamanho): replaced", t.kind === "replaced" && t.device.pnpId === PNP_B);
check("mensagem de troca diz OUTRO dispositivo", trackingMessage(prev, t).text.includes("OUTRO dispositivo"));
t = trackDevice(prev, lst({ ...usbDisk(), serialNumber: "4C530099", pnpId: PNP_B, volumes: vol("E:") }));
check("troca com a MESMA letra E: ainda é detectada", t.kind === "replaced");
t = trackDevice(prev, lst({ ...usbDisk(), number: 1, serialNumber: "4C530099", pnpId: PNP_B }, { ...usbDisk(), number: 2 }));
check("troca de portas: o original virou Disco 2 e outro ocupou o 1 -> renumbered", t.kind === "renumbered" && t.device.number === 2);
t = trackDevice(prev, lst());
check("dispositivo removido: missing", t.kind === "missing");
t = trackDevice(prev, lst({ ...usbDisk(), serialNumber: null, pnpId: null }));
check("no mesmo número, disco sem identificadores: missing (não afirma que é o mesmo)", t.kind === "missing");
t = trackDevice(prev, lst(usbDisk(), { ...usbDisk(), number: 2 }));
check("dois discos com o mesmo identificador: ambiguous", t.kind === "ambiguous");
t = trackDevice(mk({ serialNumber: null, pnpId: null }), lst(usbDisk()));
check("escolhido sem identificador estável: unverifiable", t.kind === "unverifiable");
check("mensagem de não verificável explica a ausência", trackingMessage(mk({ serialNumber: null, pnpId: null }), t).text.includes("não informa número de série nem ID PnP"));
t = trackDevice(mk({ pnpId: null }), lst({ ...usbDisk(), pnpId: null, number: 5 }));
check("só número de série disponível ainda rastreia", t.kind === "renumbered" && t.device.number === 5);
check("página nunca reescolhe após rastrear (sem setSelected(t.device...))", !/setSelected\([^)]*(device\.number|\.device)/.test(pageSrc));
check("página limpa a seleção antes de comparar", /setSelected\(null\); \/\/ a lista nova/.test(pageSrc) && /trackDevice\(previous, r\.listing\)/.test(pageSrc));

console.log("--- Destino não elegível continua bloqueado ---");
const blockedPen = {
  ...usbDisk(), sizeBytes: 8_004_304_896, eligible: false, warnings: [],
  reasons: [reasonExample],
};
const lb = parseMediaListing(listing([sysDisk(), blockedPen]))!;
check("pendrive menor que a ISO não pode ser escolhido", selectableDevice(lb, 1) === null);
check("disco do sistema continua não selecionável", selectableDevice(lb, 0) === null);
check("bloqueado marcado como elegível é recusado na validação", parseMediaListing(listing([{ ...blockedPen, eligible: true }])) === null);
check("renumeração detectada não torna um bloqueado selecionável", selectableDevice(lst({ ...blockedPen, number: 2 }), 2) === null);

console.log("--- Seleção: nunca automática, só candidatos ---");
const l = ok as MediaListing;
check("sem escolha do técnico: nenhum dispositivo selecionado", selectableDevice(l, null) === null);
check("disco do sistema não pode ser escolhido", selectableDevice(l, 0) === null);
check("pendrive candidato pode ser escolhido explicitamente", selectableDevice(l, 1)?.number === 1);
check("número inexistente não seleciona nada", selectableDevice(l, 7) === null);
check("sem lista: nada selecionado", selectableDevice(null, 1) === null);

console.log("--- Revisão e gravação ---");
const dev = l.devices[1] as MediaDevice;
check("frase de confirmação cita o disco", confirmationPhrase(dev) === "APAGAR DISCO 1");
check("confirmação correta aceita (com espaços/minúsculas)", isConfirmationValid("  apagar disco 1 ", dev));
check("confirmação de outro disco recusada", !isConfirmationValid("APAGAR DISCO 0", dev));
check("confirmação sem dispositivo recusada", !isConfirmationValid("APAGAR DISCO 1", null));
check("gravação desabilitada (canWrite = false)", canWrite() === false);
check("efeitos citam apagar os arquivos de E:", writeEffects(dev).some((e) => e.includes("E:") && e.includes("apagados")));

console.log("--- Fora do desktop nada é lido ---");
check("selecionar ISO no navegador -> indisponível", (await selectIso()).status === "unavailable");
check("listar dispositivos no navegador -> indisponível", (await listMediaCandidates()).status === "unavailable");

console.log("--- Código: sem gravação, sem seleção automática ---");
const page = read("src/modules/uteis/pages/PendriveVirtualPage.tsx");
const gravar = page.match(/<PendingAction label="Gravar"/g) ?? [];
check(`"Gravar" é sempre PendingAction (${gravar.length} ocorrências)`, gravar.length === 2 && !/<button[^>]*>\s*(<Icon[^>]*\/>\s*)?Gravar/.test(page));
check("seleção só ocorre por escolha (choose) ou é limpa (null)", [...page.matchAll(/setSelected\(([^)]*)\)/g)].every((m) => m[1] === "null" || m[1] === "d.number"));
const rust = readdirSync("src-tauri/src/shared/media").map((f) => read(`src-tauri/src/shared/media/${f}`)).join("\n") + read("src-tauri/src/shared/system/disks.rs");
const forbidden = ["GENERIC_WRITE", "FILE_WRITE", "WriteFile", "DeleteFile", "IOCTL_DISK_SET", "IOCTL_DISK_DELETE", "FSCTL_LOCK", "diskpart", "format.com", "Command::new", "OpenOptions"];
for (const f of forbidden) check(`backend da A2 não usa ${f}`, !rust.includes(f));
const lib = read("src-tauri/src/lib.rs");
check("comandos da A2 registrados: só select/clear/list", /media::select_iso,\s*media::clear_iso,\s*media::list_media_candidates/.test(lib) && !/media::(write|burn|format)/.test(lib));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');
const pkg = JSON.parse(read("package.json"));
check("nenhuma dependência npm nova", JSON.stringify(Object.keys(pkg.dependencies).sort()) === JSON.stringify(["@tauri-apps/api", "react", "react-dom"]));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
