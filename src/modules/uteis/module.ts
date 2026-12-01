import { defineModule } from "../../core/registry/module";
import { BateriaInfoPage } from "./pages/BateriaInfoPage";
import { PackAppsPage } from "./pages/PackAppsPage";
import { PendriveBootavelPage } from "./pages/PendriveBootavelPage";
import { ProgramPage } from "./pages/ProgramPage";

/** D — Úteis. A tela genérica de programa é alimentada por core/catalog/utilityTools.ts e data/appCatalog.ts. */
export default defineModule({
  id: "uteis",
  key: "D",
  label: "Úteis",
  subtitle: "Programas e recursos auxiliares para o técnico",
  icon: "apps",
  features: [
    { id: "pack-apps", code: "D1", title: "Pack Apps", description: "Navegadores, leitor de PDF e utilitários pelo winget.", icon: "package", risk: "escrita", status: "disponivel", tags: ["admin", "internet"] },
    { id: "pendrive-bootavel", code: "D2", title: "Pendrive Bootável", description: "Escolher a ISO e o pendrive e gravar pelo Rufus.", icon: "usb", risk: "critico", status: "disponivel", tags: ["admin", "disco"] },
    { id: "hwmonitor", code: "D3", title: "HWMonitor", description: "Temperaturas e voltagens.", icon: "thermometer", risk: "leitura", status: "disponivel", tags: ["offline"] },
    { id: "bateria-info", code: "D4", title: "Bateria Info", description: "Saúde de baterias.", icon: "battery", risk: "leitura", status: "disponivel", tags: ["offline"] },
  ],
  pages: {
    "pack-apps": PackAppsPage,
    "pendrive-bootavel": PendriveBootavelPage,
    hwmonitor: ProgramPage,
    "bateria-info": BateriaInfoPage,
  },
});
