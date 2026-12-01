import { ChecklistPanel } from "./checklist/ChecklistPanel";
import { defineModule } from "../../core/registry/module";
import { BackupDriversPage } from "./pages/BackupDriversPage";
import { BackupUsuarioPage } from "./pages/BackupUsuarioPage";
import { BaixarIsosPage } from "./pages/BaixarIsosPage";

/** A — Formatação. Os cartões com `opens` são atalhos para ferramentas de outros módulos. */
export default defineModule({
  id: "formatacao",
  key: "A",
  label: "Formatação",
  subtitle: "Preparação do equipamento antes de formatar",
  icon: "disk",
  features: [
    { id: "backup-usuario", code: "A5", title: "Backup Usuário", description: "Copiar Desktop, Documentos, Downloads, Imagens e Vídeos.", icon: "user", risk: "escrita", status: "disponivel", tags: ["offline"] },
    { id: "backup-drivers", code: "A4", title: "Backup de Drivers", description: "Todos os de terceiros (DISM) ou só o de rede.", icon: "chip", risk: "escrita", status: "disponivel", tags: ["admin", "offline"] },
    { id: "programas-atalho", code: "B3", title: "Programas Instalados", description: "Lista para reinstalar depois. Também em Sistema.", icon: "apps", risk: "leitura", status: "disponivel", tags: ["offline"], opens: "programas" },
    { id: "bitlocker", code: "C2", title: "BitLocker", description: "Ver status e conferir onde está a chave de recuperação.", icon: "lock", risk: "leitura", status: "disponivel", tags: ["admin"] },
    { id: "baixar-isos", code: "A1", title: "Baixar ISOs", description: "Imagens oficiais do Windows.", icon: "download", risk: "leitura", status: "disponivel", tags: ["internet"] },
    { id: "pendrive-instalacao", code: "D2", title: "Pendrive de Instalação", description: "Escolher a ISO e o pendrive e gravar pelo Rufus. Também em Úteis.", icon: "usb", risk: "critico", status: "disponivel", tags: ["admin", "disco"], opens: "pendrive-bootavel" },
  ],
  pages: {
    "backup-usuario": BackupUsuarioPage,
    "backup-drivers": BackupDriversPage,
    "baixar-isos": BaixarIsosPage,
  },
  aside: ChecklistPanel,
});
