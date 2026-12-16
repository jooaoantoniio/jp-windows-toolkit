import { ChecklistPanel } from "./checklist/ChecklistPanel";
import { defineModule } from "../../core/registry/module";
import { BackupDriversPage } from "./pages/BackupDriversPage";
import { BackupUsuarioPage } from "./pages/BackupUsuarioPage";
import { BaixarIsosPage } from "./pages/BaixarIsosPage";
import { BitlockerPage } from "./pages/BitlockerPage";
import { BuscarDriversPage } from "./pages/BuscarDriversPage";
import { PackAppsPage } from "./pages/PackAppsPage";
import { PendriveBootavelPage } from "./pages/PendriveBootavelPage";

/**
 * A — Formatação: o trabalho inteiro, na ordem em que é feito e separado em três grupos (antes de formatar,
 * mídia de instalação e depois de formatar). O checklist ao lado tem um item por ferramenta desta aba.
 * O cartão com `opens` (Programas Instalados, da aba Sistema) é atalho: só aparece no Formatacao.exe.
 */
export default defineModule({
  id: "formatacao",
  key: "A",
  label: "Formatação",
  subtitle: "Do backup à instalação dos programas: tudo para formatar o computador",
  icon: "disk",
  groups: [
    { id: "antes", title: "Antes de formatar", hint: "Guardar os arquivos, os drivers e a chave do BitLocker." },
    { id: "midia", title: "Mídia de instalação", hint: "Baixar a ISO oficial e gravar o pendrive." },
    { id: "depois", title: "Depois de formatar", hint: "Instalar os drivers e os programas." },
  ],
  features: [
    { id: "backup-usuario", code: "A1", group: "antes", title: "Backup Usuário", description: "Copiar Desktop, Documentos, Downloads, Imagens, Vídeos e os favoritos dos navegadores.", icon: "user", risk: "escrita", status: "disponivel", tags: ["offline"] },
    { id: "backup-drivers", code: "A2", group: "antes", title: "Backup de Drivers", description: "Todos os de terceiros (DISM) ou só o de rede.", icon: "chip", risk: "escrita", status: "disponivel", tags: ["admin", "offline"] },
    { id: "programas-atalho", code: "B3", group: "antes", title: "Programas Instalados", description: "Lista para reinstalar depois.", icon: "apps", risk: "leitura", status: "disponivel", tags: ["offline"], opens: "programas" },
    { id: "bitlocker", code: "A3", group: "antes", title: "BitLocker", description: "Ver status e conferir onde está a chave de recuperação antes de formatar.", icon: "lock", risk: "leitura", status: "disponivel", tags: ["admin"] },
    { id: "baixar-isos", code: "A4", group: "midia", title: "Baixar ISOs", description: "Imagens oficiais do Windows.", icon: "download", risk: "leitura", status: "disponivel", tags: ["internet"] },
    { id: "pendrive-bootavel", code: "A5", group: "midia", title: "Pendrive Bootável", description: "Escolher a ISO e o pendrive e gravar pelo Rufus.", icon: "usb", risk: "critico", status: "disponivel", tags: ["admin", "disco"] },
    { id: "buscar-drivers", code: "A6", group: "depois", title: "Buscar Drivers", description: "3DP Chip (Rede/Vídeo/Áudio) e páginas oficiais dos fabricantes.", icon: "chip", risk: "leitura", status: "disponivel", tags: ["internet", "offline"] },
    { id: "pack-apps", code: "A7", group: "depois", title: "Pack Apps", description: "Navegadores, leitor de PDF e utilitários pelo winget.", icon: "package", risk: "escrita", status: "disponivel", tags: ["admin", "internet"] },
  ],
  pages: {
    "backup-usuario": BackupUsuarioPage,
    "backup-drivers": BackupDriversPage,
    bitlocker: BitlockerPage,
    "baixar-isos": BaixarIsosPage,
    "pendrive-bootavel": PendriveBootavelPage,
    "buscar-drivers": BuscarDriversPage,
    "pack-apps": PackAppsPage,
  },
  aside: ChecklistPanel,
});
