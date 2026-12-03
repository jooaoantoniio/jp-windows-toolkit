// C5 — Buscar Drivers: classificação dos dispositivos, estado do driver, fabricante do chip e garantias de somente leitura.
import { readFileSync } from "node:fs";
import { DRIVER_VENDORS } from "../src/modules/manutencao/data/driverSources";
import type { DeviceInfo } from "../src/core/services/devices/types";
import { assessDriver, buildDriverSummary, chipVendor, groupDevices, isPhysical, suggestedVendors } from "../src/modules/manutencao/driversearch/view";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};

const dev = (over: Partial<DeviceInfo> = {}): DeviceInfo => ({
  instanceId: "PCI\\VEN_8086&DEV_1\\1",
  name: "Dispositivo",
  className: null,
  classId: "Net",
  manufacturer: null,
  driverProvider: "Intel",
  driverVersion: "1.0",
  driverDate: "2024-01-01",
  driverInf: null,
  service: null,
  location: null,
  hardwareIds: ["PCI\\VEN_8086&DEV_1"],
  status: "ok",
  problemCode: null,
  problemText: null,
  present: true,
  hidden: false,
  ...over,
});

check("driver sem problema = instalado", assessDriver(dev(), "rede").state === "ok" && !assessDriver(dev(), "rede").attention);
check("código 28 = sem driver", assessDriver(dev({ status: "problem", problemCode: 28 }), "rede").state === "missing");
check("outro código = com problema", assessDriver(dev({ status: "problem", problemCode: 10 }), "rede").state === "problem");
check("desativado exige atenção", assessDriver(dev({ status: "disabled" }), "audio").attention);
check("vídeo com driver da Microsoft = básico", assessDriver(dev({ classId: "Display", driverProvider: "Microsoft" }), "video").state === "generic");
check("rede/áudio com driver da Microsoft NÃO são marcados como genéricos", assessDriver(dev({ driverProvider: "Microsoft" }), "rede").state === "ok" && assessDriver(dev({ classId: "MEDIA", driverProvider: "Microsoft" }), "audio").state === "ok");

check("adaptador virtual (ROOT\\) não é físico", !isPhysical(dev({ instanceId: "ROOT\\VMS_MP\\0", hardwareIds: ["ROOT\\VMS_MP"] })));
check("adaptador de software (SWD\\) não é físico", !isPhysical(dev({ instanceId: "SWD\\MSRRAS\\1", hardwareIds: ["SWD\\MSRRAS"] })));
check("placa PCI é física", isPhysical(dev()));

check("reconhece Intel pelo PCI\\VEN_8086", chipVendor(dev())?.name === "Intel");
check("reconhece NVIDIA pelo PCI\\VEN_10DE", chipVendor(dev({ hardwareIds: ["PCI\\VEN_10DE&DEV_2"] }))?.name === "NVIDIA");
check("reconhece Realtek em USB\\VEN_10EC", chipVendor(dev({ hardwareIds: ["USB\\VEN_10EC&PID_8153"] }))?.name === "Realtek");
check("fabricante desconhecido não gera sugestão", chipVendor(dev({ hardwareIds: ["PCI\\VEN_ABCD&DEV_1"] })) === null);

const devices = [
  dev({ instanceId: "PCI\\A", name: "Wi-Fi", classId: "Net" }),
  dev({ instanceId: "PCI\\B", name: "Placa de vídeo", classId: "Display", status: "problem", problemCode: 28, hardwareIds: ["PCI\\VEN_10DE&DEV_2"] }),
  dev({ instanceId: "ROOT\\C", name: "VPN", classId: "Net", hardwareIds: ["ROOT\\VPN"] }),
  dev({ instanceId: "PCI\\D", name: "Som", classId: "MEDIA" }),
  dev({ instanceId: "PCI\\E", name: "Rede antiga", classId: "Net", present: false }),
  dev({ instanceId: "PCI\\F", name: "Mouse", classId: "Mouse" }),
];
const groups = groupDevices(devices);
check("três categorias: Rede, Vídeo e Áudio", groups.map((g) => g.id).join() === "rede,video,audio");
check("Rede: só o adaptador físico presente (sem virtual nem desconectado)", groups[0].devices.length === 1 && groups[0].devices[0].device.name === "Wi-Fi");
check("outras classes (mouse) são ignoradas", groups.every((g) => g.devices.every((r) => r.device.name !== "Mouse")));
check("contagem de atenção por categoria", groups[1].attention === 1 && groups[0].attention === 0);
check("fabricante sugerido vem do dispositivo com problema", suggestedVendors(groups).map((v) => v.name).join() === "NVIDIA");
const text = buildDriverSummary(groups, "PC-TESTE", 0);
check("resumo lista o dispositivo e o estado", text.includes("Placa de vídeo: Sem driver") && text.includes("PC-TESTE"));

// Links: só páginas HTTPS de domínios dos fabricantes, e nenhum arquivo para baixar.
check("todos os links dos fabricantes são HTTPS e sem arquivo executável", DRIVER_VENDORS.every((v) => v.url.startsWith("https://") && !/\.(exe|msi|zip|cab|inf)(\?|$)/i.test(v.url)));
check("host do link = host declarado", DRIVER_VENDORS.every((v) => new URL(v.url).hostname === v.host));

// A tela não instala nada nem chama comandos que alterem o sistema.
const page = readFileSync("src/modules/manutencao/pages/BuscarDriversPage.tsx", "utf8");
check("tela só usa a leitura de dispositivos e links oficiais", page.includes("listDevices") && !/invoke\(|run_|install|pnputil/i.test(page.replace(/Nenhum driver é baixado, instalado ou removido\./, "").replace(/o download e a instalação são feitos[\s\S]*?por você/i, "")));

process.exit(fail ? 1 : 0);
