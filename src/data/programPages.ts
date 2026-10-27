import type { IconName } from "../components/common/Icon";

/**
 * D4 (CPU-Z), D5 (HWMonitor) e D7 (EasyBCD): programas de terceiros que o app localiza e abre depois de conferir a
 * assinatura digital. Os assinantes aceitos e os locais de busca ficam no backend (`src-tauri/src/appkit/mod.rs`).
 */
export interface ProgramPageConfig {
  /** Igual ao `id` do cartão e ao `id` da lista fixa do backend. */
  appId: string;
  name: string;
  icon: IconName;
  /** Fabricante que assina o programa (texto da tela). */
  signerName: string;
  /** Pode ser instalado pelo winget (mesmo caminho do D1). */
  wingetInstall: boolean;
  /** Pasta de instalação padrão (texto da tela). */
  searchedIn: string;
  /** Título e texto do aviso do diálogo de abertura. */
  openTitle: string;
  openMessage: string;
  /** Abrir pode alterar o sistema (diálogo em vermelho). */
  danger: boolean;
  stepsTitle: string;
  steps: string[];
}

export const PROGRAM_PAGES: Record<string, ProgramPageConfig> = {
  cpuz: {
    appId: "cpuz",
    name: "CPU-Z",
    icon: "chip",
    signerName: "CPUID",
    wingetInstall: true,
    searchedIn: "Arquivos de Programas\\CPUID\\CPU-Z, Downloads\\JP Windows Toolkit e Downloads",
    openTitle: "Abrir o CPU-Z?",
    openMessage: "O CPU-Z abre em uma janela própria e só mostra as informações do hardware. O Windows pode pedir permissão de administrador (UAC).",
    danger: false,
    stepsTitle: "O que olhar no CPU-Z",
    steps: [
      'Aba "CPU": modelo do processador, núcleos, threads e frequência. Confira se bate com o que o cliente comprou.',
      'Abas "Mainboard" e "Memory"/"SPD": modelo da placa-mãe, versão da BIOS, tipo, quantidade e frequência da memória e os pentes instalados.',
      'Aba "Graphics": placa de vídeo e memória de vídeo.',
      'Use "Tools > Save Report (.TXT)" para guardar o relatório no atendimento.',
    ],
  },
  hwmonitor: {
    appId: "hwmonitor",
    name: "HWMonitor",
    icon: "thermometer",
    signerName: "CPUID",
    wingetInstall: true,
    searchedIn: "Arquivos de Programas\\CPUID\\HWMonitor, Downloads\\JP Windows Toolkit e Downloads",
    openTitle: "Abrir o HWMonitor?",
    openMessage: "O HWMonitor abre em uma janela própria e só lê os sensores do equipamento. Este app não lê nem mostra temperaturas. O Windows pode pedir permissão de administrador (UAC).",
    danger: false,
    stepsTitle: "Como interpretar o HWMonitor",
    steps: [
      "Deixe o computador em uso normal por alguns minutos antes de olhar as temperaturas; em repouso os valores são mais baixos.",
      'Observe a coluna "Max" das temperaturas do processador e da placa de vídeo: valores constantes muito altos indicam problema de refrigeração ou pasta térmica.',
      "Os sensores variam por placa-mãe e notebook: um sensor ausente ou zerado não significa defeito.",
      'Use "File > Save Monitoring Data" para guardar as leituras no atendimento.',
    ],
  },
  easybcd: {
    appId: "easybcd",
    name: "EasyBCD",
    icon: "boot",
    signerName: "NeoSmart Technologies",
    wingetInstall: false,
    searchedIn: "Arquivos de Programas (x86)\\NeoSmart Technologies\\EasyBCD, Downloads\\JP Windows Toolkit e Downloads",
    openTitle: "Abrir o EasyBCD?",
    openMessage: "O EasyBCD edita o BCD, que decide como o Windows inicia. Uma alteração errada pode impedir o Windows de iniciar. Faça o backup do BCD e tenha uma mídia de recuperação antes de editar qualquer entrada. O app só abre o programa: nada é alterado por ele.",
    danger: true,
    stepsTitle: "Antes de editar o BCD",
    steps: [
      'No EasyBCD, use "BCD Backup/Repair" > "Backup settings" e guarde o arquivo de backup fora do disco do Windows.',
      "Tenha à mão um pendrive de instalação/recuperação do Windows (use o D2 Rufus e o A1 Baixar ISOs).",
      "Para só consultar as entradas de inicialização, a função A3 (Remover Boot) lê o BCD sem alterar nada.",
      "Faça uma alteração por vez, reinicie e confirme que o Windows inicia antes da próxima.",
      "O EasyBCD gratuito é apenas para uso não comercial: atendimento pago exige licença da NeoSmart.",
    ],
  },
};
