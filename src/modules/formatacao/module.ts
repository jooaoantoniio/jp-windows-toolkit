import { ChecklistPanel } from "./checklist/ChecklistPanel";
import { defineModule } from "../../core/registry/module";
import { BackupDriversPage } from "./pages/BackupDriversPage";
import { BackupUsuarioPage } from "./pages/BackupUsuarioPage";
import { BaixarIsosPage } from "./pages/BaixarIsosPage";
import { BitlockerPage } from "./pages/BitlockerPage";

/**
 * A — Formatação, na ordem do trabalho: backups, lista de programas, chave do BitLocker, ISO, pendrive e,
 * depois de instalar, drivers. Os cartões com `opens` são atalhos para ferramentas de outros módulos: só aparecem
 * no Formatacao.exe (no app completo cada ferramenta fica só no módulo dela, e o checklist a abre de lá).
 */
export default defineModule({
  id: "formatacao",
  key: "A",
  label: "Formatação",
  subtitle: "Preparação do equipamento antes de formatar",
  icon: "disk",
  features: [
    { id: "backup-usuario", code: "A1", title: "Backup Usuário", description: "Copiar Desktop, Documentos, Downloads, Imagens, Vídeos e os favoritos dos navegadores.", icon: "user", risk: "escrita", status: "disponivel", tags: ["offline"] },
    { id: "backup-drivers", code: "A2", title: "Backup de Drivers", description: "Todos os de terceiros (DISM) ou só o de rede.", icon: "chip", risk: "escrita", status: "disponivel", tags: ["admin", "offline"] },
    { id: "programas-atalho", code: "B3", title: "Programas Instalados", description: "Lista para reinstalar depois.", icon: "apps", risk: "leitura", status: "disponivel", tags: ["offline"], opens: "programas" },
    { id: "bitlocker", code: "A3", title: "BitLocker", description: "Ver status e conferir onde está a chave de recuperação antes de formatar.", icon: "lock", risk: "leitura", status: "disponivel", tags: ["admin"] },
    { id: "baixar-isos", code: "A4", title: "Baixar ISOs", description: "Imagens oficiais do Windows.", icon: "download", risk: "leitura", status: "disponivel", tags: ["internet"] },
    { id: "pendrive-instalacao", code: "D2", title: "Pendrive de Instalação", description: "Escolher a ISO e o pendrive e gravar pelo Rufus.", icon: "usb", risk: "critico", status: "disponivel", tags: ["admin", "disco"], opens: "pendrive-bootavel" },
    { id: "buscar-drivers-formatacao", code: "C3", title: "Buscar Drivers", description: "Depois de formatar: 3DP Chip (Rede/Vídeo/Áudio).", icon: "chip", risk: "leitura", status: "disponivel", tags: ["internet", "offline"], opens: "buscar-drivers" },
  ],
  pages: {
    "backup-usuario": BackupUsuarioPage,
    "backup-drivers": BackupDriversPage,
    bitlocker: BitlockerPage,
    "baixar-isos": BaixarIsosPage,
  },
  aside: ChecklistPanel,
  machineSummary: true,
});
