export type WindowsIsoId = "win11-x64" | "win11-arm64" | "win10";

/** Opções que a página oficial apresenta (conferidas em `ISO_OPTIONS_VERIFIED_ON`). */
export interface OfficialOptions {
  /** Caminho de download oferecido pela página, com o nome usado por ela. */
  method: string;
  /** Edição/versão exatamente como aparece na página, quando houver seleção. */
  edition: string;
  /** Arquiteturas oferecidas por esse caminho. */
  architectures: string[];
  /** Onde o idioma é escolhido (a lista é carregada pela Microsoft, não pelo app). */
  language: string;
}

export interface WindowsIsoSource {
  /** Também é o identificador na lista fixa do backend (`open_official_link`). */
  id: WindowsIsoId;
  name: string;
  architecture: string;
  /** Página oficial de download da Microsoft (o download é feito pela página). */
  url: string;
  support: "suportado" | "suporte-encerrado";
  notes: string;
  options: OfficialOptions;
  /** Roteiro na página oficial. O app não executa nenhum destes passos. */
  pageSteps: string[];
}

/** Data em que as opções abaixo foram conferidas nas páginas oficiais. */
export const ISO_OPTIONS_VERIFIED_ON = "2026-10-15";

const LANGUAGE_ON_PAGE =
  "Escolhido na própria página, em \"Selecionar o idioma do produto\" (a lista é carregada pela Microsoft depois da edição).";

/**
 * Páginas oficiais da Microsoft. Nenhuma imagem é hospedada ou baixada pelo app,
 * e nenhum endereço direto de arquivo ISO é usado: os links de download são
 * gerados pela própria página da Microsoft.
 */
export const WINDOWS_ISO_SOURCES: WindowsIsoSource[] = [
  {
    id: "win11-x64",
    name: "Windows 11",
    architecture: "x64",
    url: "https://www.microsoft.com/pt-br/software-download/windows11",
    support: "suportado",
    notes: "Requer TPM 2.0, Secure Boot e processador compatível. A página oferece ISO, Assistente de Instalação e Ferramenta de Criação de Mídia.",
    options: {
      method: "Baixar imagem de disco (ISO) do Windows 11 para dispositivos x64",
      edition: "Windows 11 (ISO de várias edições para dispositivos x64)",
      architectures: ["x64"],
      language: LANGUAGE_ON_PAGE,
    },
    pageSteps: [
      "Na página, vá até \"Baixar imagem de disco (ISO) do Windows 11 para dispositivos x64\".",
      "Selecione \"Windows 11 (ISO de várias edições para dispositivos x64)\" e confirme.",
      "Em \"Selecionar o idioma do produto\", escolha o idioma e confirme.",
      "Use o botão de download gerado pela Microsoft. O link é temporário.",
      "O arquivo é salvo pelo navegador, no local que você escolher.",
    ],
  },
  {
    id: "win11-arm64",
    name: "Windows 11",
    architecture: "Arm64",
    url: "https://www.microsoft.com/pt-br/software-download/windows11arm64",
    support: "suportado",
    notes: "Somente para computadores com processador Arm (ex.: Snapdragon).",
    options: {
      method: "Baixar a imagem (ISO) do disco do Windows 11 para PCs baseados em ARM",
      edition: "Windows 11 (ISO de várias edições do Arm64)",
      architectures: ["Arm64"],
      language: LANGUAGE_ON_PAGE,
    },
    pageSteps: [
      "Na página, selecione \"Windows 11 (ISO de várias edições do Arm64)\" e confirme.",
      "Em \"Selecionar o idioma do produto\", escolha o idioma e confirme.",
      "Use o botão de download gerado pela Microsoft. O link é temporário.",
      "O arquivo é salvo pelo navegador, no local que você escolher.",
    ],
  },
  {
    id: "win10",
    name: "Windows 10",
    architecture: "x64 / x86",
    url: "https://www.microsoft.com/pt-br/software-download/windows10",
    support: "suporte-encerrado",
    notes: "Suporte padrão encerrado em 14/10/2025. Atualizações de segurança apenas pelo programa ESU.",
    options: {
      method: "Criar a mídia de instalação do Windows 10 (Ferramenta de Criação de Mídia)",
      edition: "Windows 10 2022 Update — versão 22H2",
      architectures: ["64 bits (x64)", "32 bits (x86)"],
      language: "Escolhido dentro da Ferramenta de Criação de Mídia, junto com a edição e a arquitetura.",
    },
    pageSteps: [
      "Acessada a partir do Windows, a página oferece a Ferramenta de Criação de Mídia (botão \"Baixar agora\").",
      "Execute a ferramenta fora do JP Windows Toolkit (o Windows pedirá administrador).",
      "Escolha criar mídia de instalação e selecione idioma, edição e arquitetura.",
      "Escolha \"Arquivo ISO\" para salvar o ISO. A opção de pendrive grava e apaga o dispositivo escolhido.",
    ],
  },
];
