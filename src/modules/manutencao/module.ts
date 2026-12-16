import { defineModule } from "../../core/registry/module";
import { AnydeskPage } from "./pages/AnydeskPage";
import { BuscarDriversPage } from "./pages/BuscarDriversPage";
import { LimpezaTurboPage } from "./pages/LimpezaTurboPage";

/**
 * C — Manutenção. As especificações de cada função ficam em core/catalog/maintenanceActions.ts.
 * Atalhos (só aparecem no Manutencao.exe): BitLocker (A3, Formatação), Licença e Ativação (B4, Sistema) e
 * Limpeza de Sistema (F4, Desempenho: a limpeza por categoria e o TRIM/desfragmentação ficam só lá).
 */
export default defineModule({
  id: "manutencao",
  key: "C",
  label: "Manutenção",
  subtitle: "Limpeza, segurança, acesso remoto, ativação e drivers",
  icon: "wrench",
  features: [
    { id: "limpeza-turbo", code: "C1", title: "Limpeza Completa (Script)", description: "Script em todos os perfis: navegadores, Prefetch, logs e Lixeira.", icon: "broom", risk: "escrita", status: "disponivel", tags: ["admin", "disco"] },
    { id: "anydesk", code: "C2", title: "Acesso Remoto (AnyDesk)", description: "AnyDesk incluído no app, download oficial e orientação de uso.", icon: "monitor", risk: "escrita", status: "disponivel", tags: ["offline", "internet"] },
    { id: "buscar-drivers", code: "C3", title: "Buscar Drivers", description: "3DP Chip (Rede/Vídeo/Áudio).", icon: "chip", risk: "leitura", status: "disponivel", tags: ["internet", "offline"] },
    { id: "bitlocker-manutencao", code: "A3", title: "BitLocker Check", description: "Ver status e conferir onde está a chave de recuperação.", icon: "lock", risk: "leitura", status: "disponivel", tags: ["admin"], opens: "bitlocker" },
    { id: "ativacao", code: "B4", title: "Licença e Ativação", description: "Status da licença e ativação digital oficial.", icon: "shield", risk: "escrita", status: "disponivel", tags: ["admin", "internet"], opens: "licenca" },
    { id: "limpeza-sistema-manutencao", code: "F4", title: "Limpeza de Sistema", description: "Por categoria (medida antes) e TRIM/Defrag pelo tipo de disco.", icon: "broom", risk: "escrita", status: "disponivel", tags: ["admin", "disco"], opens: "desempenho-limpeza" },
  ],
  pages: {
    "limpeza-turbo": LimpezaTurboPage,
    anydesk: AnydeskPage,
    "buscar-drivers": BuscarDriversPage,
  },
});
