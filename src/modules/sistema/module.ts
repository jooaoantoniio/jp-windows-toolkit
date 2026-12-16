import { defineModule } from "../../core/registry/module";
import { BateriaInfoPage } from "./pages/BateriaInfoPage";
import { DiagnosticoSistemaPage } from "./pages/DiagnosticoSistemaPage";
import { DispositivosDriversPage } from "./pages/DispositivosDriversPage";
import { EventosCriticosPage } from "./pages/EventosCriticosPage";
import { LicencaWindowsPage } from "./pages/LicencaWindowsPage";
import { ProgramasInstaladosPage } from "./pages/ProgramasInstaladosPage";
import { RedePage } from "./pages/RedePage";
import { SaudeHdPage } from "./pages/SaudeHdPage";

/** B — Sistema. O HWMonitor (D3) é de Úteis: o cartão daqui é atalho e só aparece no Sistema.exe. */
export default defineModule({
  id: "sistema",
  key: "B",
  label: "Sistema",
  subtitle: "Diagnóstico, inventário e licença do computador",
  icon: "chip",
  machineSummary: true,
  features: [
    { id: "diagnostico", code: "B1", title: "Diagnóstico do Sistema", description: "Windows, processador, memória, discos, rede e privilégios.", icon: "info", risk: "leitura", status: "disponivel", tags: ["offline"] },
    { id: "drivers", code: "B2", title: "Dispositivos e Drivers", description: "Listar drivers e dispositivos com problema.", icon: "device", risk: "leitura", status: "disponivel", tags: ["offline"] },
    { id: "programas", code: "B3", title: "Programas Instalados", description: "Inventário de softwares para reinstalar depois.", icon: "apps", risk: "leitura", status: "disponivel", tags: ["offline"] },
    { id: "licenca", code: "B4", title: "Licença e Ativação", description: "Edição, status e ativação oficial do Windows (a chave de produto não é exibida).", icon: "key", risk: "escrita", status: "disponivel", tags: ["admin", "internet"] },
    { id: "rede", code: "B5", title: "Rede", description: "Adaptadores, IP, DNS e teste de conectividade.", icon: "network", risk: "leitura", status: "disponivel", tags: ["internet"] },
    { id: "eventos", code: "B6", title: "Eventos Críticos", description: "Erros recentes do Visualizador de Eventos.", icon: "alert", risk: "leitura", status: "disponivel", tags: ["offline"] },
    { id: "saude-hd", code: "B7", title: "Saúde do HD", description: "Verificar informações S.M.A.R.T. do HD/SSD.", icon: "gauge", risk: "leitura", status: "disponivel", tags: ["admin", "offline"] },
    { id: "bateria-info", code: "B8", title: "Bateria Info", description: "Saúde de baterias (relatório oficial do Windows).", icon: "battery", risk: "leitura", status: "disponivel", tags: ["offline"] },
    { id: "hwmonitor-sistema", code: "D3", title: "HWMonitor", description: "Temperaturas e voltagens.", icon: "thermometer", risk: "leitura", status: "disponivel", tags: ["offline"], opens: "hwmonitor" },
  ],
  pages: {
    diagnostico: DiagnosticoSistemaPage,
    drivers: DispositivosDriversPage,
    programas: ProgramasInstaladosPage,
    licenca: LicencaWindowsPage,
    rede: RedePage,
    eventos: EventosCriticosPage,
    "saude-hd": SaudeHdPage,
    "bateria-info": BateriaInfoPage,
  },
});
