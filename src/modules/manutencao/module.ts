import { defineModule } from "../../core/registry/module";
import { AnydeskPage } from "./pages/AnydeskPage";
import { BitlockerPage } from "./pages/BitlockerPage";
import { BuscarDriversPage } from "./pages/BuscarDriversPage";
import { LimpezaTurboPage } from "./pages/LimpezaTurboPage";

/**
 * C — Manutenção. As especificações de cada função ficam em core/catalog/maintenanceActions.ts.
 * A tela do BitLocker (C2) é deste módulo; o cartão principal "bitlocker" fica em Formatação e o daqui é atalho.
 * A ativação fica na tela "Licença e Ativação" (B4, Sistema); o cartão daqui é atalho (necessário no Manutencao.exe).
 */
export default defineModule({
  id: "manutencao",
  key: "C",
  label: "Manutenção",
  subtitle: "Limpeza, segurança, acesso remoto, ativação e drivers",
  icon: "wrench",
  features: [
    { id: "limpeza-turbo", code: "C1", title: "Limpeza / Otimização", description: "Limpeza, Defrag, otimização.", icon: "broom", risk: "escrita", status: "disponivel", tags: ["admin", "disco"] },
    { id: "bitlocker-manutencao", code: "C2", title: "BitLocker Check", description: "Ver status e conferir onde está a chave de recuperação.", icon: "lock", risk: "leitura", status: "disponivel", tags: ["admin"], opens: "bitlocker" },
    { id: "anydesk", code: "C3", title: "Acesso Remoto (AnyDesk)", description: "AnyDesk incluído no app, download oficial e orientação de uso.", icon: "monitor", risk: "escrita", status: "disponivel", tags: ["offline", "internet"] },
    { id: "ativacao", code: "B4", title: "Licença e Ativação", description: "Status da licença e ativação digital oficial. Também em Sistema.", icon: "shield", risk: "escrita", status: "disponivel", tags: ["admin", "internet"], opens: "licenca" },
    { id: "buscar-drivers", code: "C5", title: "Buscar Drivers", description: "3DP Chip (Rede/Vídeo/Áudio).", icon: "chip", risk: "leitura", status: "disponivel", tags: ["internet", "offline"] },
  ],
  pages: {
    "limpeza-turbo": LimpezaTurboPage,
    bitlocker: BitlockerPage,
    anydesk: AnydeskPage,
    "buscar-drivers": BuscarDriversPage,
  },
});
