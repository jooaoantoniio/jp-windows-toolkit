import type { IconName } from "../../../core/components/common/Icon";

/**
 * D3 (HWMonitor): programa de terceiros que o app localiza e abre depois de conferir a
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
};
