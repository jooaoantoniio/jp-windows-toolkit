import { defineModule } from "../../core/registry/module";
import { AnydeskPage } from "./pages/AnydeskPage";
import { AtivarWindowsPage } from "./pages/AtivarWindowsPage";
import { BitlockerPage } from "./pages/BitlockerPage";
import { BuscarDriversPage } from "./pages/BuscarDriversPage";
import { LimpezaTurboPage } from "./pages/LimpezaTurboPage";

/**
 * C — Manutenção. As especificações de cada função ficam em core/catalog/maintenanceActions.ts.
 * A tela do BitLocker (C2) é deste módulo; o cartão principal "bitlocker" fica em Formatação e o daqui é atalho.
 */
export default defineModule({
  id: "manutencao",
  key: "C",
  label: "Manutenção",
  subtitle: "Limpeza, segurança, acesso remoto, ativação, drivers e boot",
  icon: "wrench",
  features: [
    { id: "limpeza-turbo", code: "C1", title: "Limpeza / Otimização", description: "Limpeza, Defrag, otimização.", icon: "broom", risk: "escrita", status: "disponivel", tags: ["admin", "disco"] },
    { id: "bitlocker-manutencao", code: "C2", title: "BitLocker Check", description: "Ver status e conferir onde está a chave de recuperação.", icon: "lock", risk: "leitura", status: "disponivel", tags: ["admin"], opens: "bitlocker" },
    { id: "anydesk", code: "C3", title: "Acesso Remoto (AnyDesk)", description: "AnyDesk incluído no app, download oficial e orientação de uso.", icon: "monitor", risk: "escrita", status: "disponivel", tags: ["offline", "internet"] },
    { id: "ativacao", code: "C4", title: "Ativar Windows", description: "Ativação digital oficial (HWID).", icon: "shield", risk: "escrita", status: "disponivel", tags: ["admin", "internet"] },
    { id: "buscar-drivers", code: "C5", title: "Buscar Drivers", description: "3DP Chip (Rede/Vídeo/Áudio).", icon: "chip", risk: "leitura", status: "disponivel", tags: ["internet", "offline"] },
  ],
  pages: {
    "limpeza-turbo": LimpezaTurboPage,
    bitlocker: BitlockerPage,
    anydesk: AnydeskPage,
    ativacao: AtivarWindowsPage,
    "buscar-drivers": BuscarDriversPage,
  },
});
