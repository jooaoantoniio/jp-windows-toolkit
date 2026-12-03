import { defineModule } from "../../core/registry/module";
import { AnydeskPage } from "./pages/AnydeskPage";
import { BuscarDriversPage } from "./pages/BuscarDriversPage";
import { LimpezaTurboPage } from "./pages/LimpezaTurboPage";

/**
 * C — Manutenção. As especificações de cada função ficam em core/catalog/maintenanceActions.ts.
 * Atalhos (necessários no Manutencao.exe): BitLocker (A3, Formatação) e Licença e Ativação (B4, Sistema).
 */
export default defineModule({
  id: "manutencao",
  key: "C",
  label: "Manutenção",
  subtitle: "Limpeza, segurança, acesso remoto, ativação e drivers",
  icon: "wrench",
  features: [
    { id: "limpeza-turbo", code: "C1", title: "Limpeza / Otimização", description: "Limpeza, Defrag, otimização.", icon: "broom", risk: "escrita", status: "disponivel", tags: ["admin", "disco"] },
    { id: "anydesk", code: "C2", title: "Acesso Remoto (AnyDesk)", description: "AnyDesk incluído no app, download oficial e orientação de uso.", icon: "monitor", risk: "escrita", status: "disponivel", tags: ["offline", "internet"] },
    { id: "buscar-drivers", code: "C3", title: "Buscar Drivers", description: "3DP Chip (Rede/Vídeo/Áudio).", icon: "chip", risk: "leitura", status: "disponivel", tags: ["internet", "offline"] },
    { id: "bitlocker-manutencao", code: "A3", title: "BitLocker Check", description: "Ver status e conferir onde está a chave de recuperação. Também em Formatação.", icon: "lock", risk: "leitura", status: "disponivel", tags: ["admin"], opens: "bitlocker" },
    { id: "ativacao", code: "B4", title: "Licença e Ativação", description: "Status da licença e ativação digital oficial. Também em Sistema.", icon: "shield", risk: "escrita", status: "disponivel", tags: ["admin", "internet"], opens: "licenca" },
  ],
  pages: {
    "limpeza-turbo": LimpezaTurboPage,
    anydesk: AnydeskPage,
    "buscar-drivers": BuscarDriversPage,
  },
});
