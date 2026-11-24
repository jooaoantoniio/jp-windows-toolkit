import { defineModule } from "../../core/registry/module";
import { BateriaInfoPage } from "./pages/BateriaInfoPage";
import { PackAppsPage } from "./pages/PackAppsPage";
import { PendriveVirtualPage } from "./pages/PendriveVirtualPage";
import { ProgramPage } from "./pages/ProgramPage";
import { RufusPage } from "./pages/RufusPage";

/** D — Úteis. A tela genérica de programa é alimentada por core/catalog/utilityTools.ts e data/appCatalog.ts. */
export default defineModule({
  id: "uteis",
  key: "D",
  label: "Úteis",
  subtitle: "Programas e recursos auxiliares para o técnico",
  icon: "apps",
  features: [
    { id: "pack-apps", code: "D1", title: "Pack Apps", description: "Chrome, Firefox, Foxit, CCleaner.", icon: "package", risk: "escrita", status: "disponivel", tags: ["admin", "internet"] },
    { id: "rufus", code: "D2", title: "Rufus", description: "Criar pendrive bootável abrindo o Rufus.", icon: "usb", risk: "critico", status: "disponivel", tags: ["admin", "disco"] },
    { id: "pendrive-virtual", code: "D7", title: "Pendrive Virtual", description: "Identificar ISO e disco de destino (gravação ainda não disponível).", icon: "usb", risk: "critico", status: "disponivel", tags: ["admin", "disco"] },
    { id: "cpuz", code: "D4", title: "CPU-Z", description: "Informações de hardware.", icon: "chip", risk: "leitura", status: "disponivel", tags: ["offline"] },
    { id: "hwmonitor", code: "D5", title: "HWMonitor", description: "Temperaturas e voltagens.", icon: "thermometer", risk: "leitura", status: "disponivel", tags: ["offline"] },
    { id: "bateria-info", code: "D6", title: "Bateria Info", description: "Saúde de baterias.", icon: "battery", risk: "leitura", status: "disponivel", tags: ["offline"] },
  ],
  pages: {
    "pack-apps": PackAppsPage,
    rufus: RufusPage,
    "pendrive-virtual": PendriveVirtualPage,
    cpuz: ProgramPage,
    hwmonitor: ProgramPage,
    "bateria-info": BateriaInfoPage,
  },
});
