import type { NoticeVariant } from "../components/feature/Notice";
import type { ToolAction } from "./maintenanceActions";

/**
 * - `programa`: um programa de terceiros (página oficial);
 * - `pacote`: vários programas de terceiros;
 * - `recurso-windows`: recurso nativo do Windows, sem programas de terceiros.
 */
export type UtilityKind = "programa" | "pacote" | "recurso-windows";

export const UTILITY_KIND_LABELS: Record<UtilityKind, string> = {
  programa: "Programa de terceiros",
  pacote: "Pacote de programas",
  "recurso-windows": "Recurso do Windows",
};

export interface UtilityWarning {
  variant: NoticeVariant;
  title: string;
  body: string;
}

export interface UtilityToolSpec {
  /** Igual ao `id` do cartão em data/sections.ts. */
  id: string;
  kind: UtilityKind;
  description: string;
  requirements: string[];
  warnings: UtilityWarning[];
  /** Programas do catálogo (data/appCatalog.ts) envolvidos. Vazio para recursos do Windows. */
  apps: string[];
  safetyRules: string[];
  neverDoes: string[];
  actions: ToolAction[];
}

const OFFICIAL_ONLY = "Links apenas para a página oficial do fabricante, validados por domínio.";

export const UTILITY_TOOLS: Record<string, UtilityToolSpec> = {
  "pack-apps": {
    id: "pack-apps",
    kind: "pacote",
    description: "Pacote de programas comuns após a formatação: navegadores, leitor de PDF e CCleaner. Todos os programas de terceiros ficam aqui.",
    requirements: ["Internet para o winget baixar os instaladores dos fabricantes.", "Administrador para instalar para todos os usuários (o app precisa estar aberto como administrador)."],
    warnings: [
      {
        variant: "info",
        title: "Instaladores oficiais podem oferecer software adicional.",
        body: "Revise cada tela do instalador e desmarque ofertas que o cliente não pediu.",
      },
    ],
    apps: ["chrome", "firefox", "foxit", "ccleaner"],
    safetyRules: [OFFICIAL_ONLY, "A instalação usa o winget (Microsoft), que confere o hash do instalador do fabricante.", "Se o winget recusar o CCleaner por hash desatualizado no catálogo, o técnico pode baixar o instalador oficial do fabricante: o app confere a assinatura digital e só o executa se o técnico pedir e a assinatura continuar válida.", "Lista fixa de 4 programas; a interface só envia ids, nunca comandos.", "Instalação somente dos programas selecionados, após confirmação, um por vez.", "Verificar se já estão instalados antes de oferecer instalação."],
    neverDoes: ["Instalar sem seleção e confirmação do técnico.", "Usar instaladores de sites espelho ou pacotes modificados.", "Afirmar que um programa está instalado sem verificar.", "Reinstalar programas que já estão instalados.", "Ignorar a verificação de hash do winget nem executar um instalador sem assinatura digital válida do fabricante."],
    actions: [
      { id: "verificar", label: "Verificar programas instalados", description: "Consulta quais programas do pacote já estão instalados.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "instalar", label: "Instalar selecionados", description: "Instala somente os programas marcados, a partir dos instaladores oficiais.", kind: "instalacao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "between-steps" },
      { id: "instalador-oficial", label: "Instalador oficial do CCleaner", description: "Alternativa ao winget: baixa o instalador do fabricante, confere a assinatura digital e o abre quando o técnico pedir.", kind: "instalacao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "safe" },
    ],
  },

  rufus: {
    id: "rufus",
    kind: "programa",
    description: "Criar pendrive bootável a partir de uma imagem ISO oficial. O app localiza e abre o Rufus; a gravação é feita por você, dentro dele.",
    requirements: ["Pendrive de 8 GB ou mais.", "Imagem ISO oficial (ver A1 Baixar ISOs).", "Backup do conteúdo do pendrive.", "App aberto como administrador para instalar o Rufus pelo winget (abrir já é permitido)."],
    warnings: [
      {
        variant: "warn",
        title: "Gravar um pendrive bootável APAGA todos os dados do pendrive.",
        body: "Confira duas vezes o dispositivo selecionado no Rufus antes de iniciar.",
      },
    ],
    apps: ["rufus"],
    safetyRules: [
      OFFICIAL_ONLY,
      "O Rufus é procurado só em locais fixos e só é aberto com assinatura digital válida de \"Akeo Consulting\" (o autor).",
      "A instalação, quando o Rufus não existe, usa o winget (hash conferido) e pede confirmação.",
      "A seleção do dispositivo e a gravação são feitas pelo técnico, dentro do próprio Rufus.",
    ],
    neverDoes: ["Abrir um arquivo do Rufus sem assinatura válida do autor.", "Formatar ou gravar dispositivos.", "Escolher o dispositivo de destino pelo técnico.", "Baixar ou instalar o Rufus sem o técnico pedir."],
    actions: [
      { id: "verificar", label: "Procurar o Rufus e conferir a assinatura", description: "Procura o Rufus (winget, Downloads) e confere a assinatura digital do arquivo.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "instalar", label: "Instalar o Rufus (winget)", description: "Instala o Rufus pelo winget quando não existe neste computador.", kind: "instalacao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "safe" },
      { id: "abrir", label: "Abrir o Rufus", description: "Abre o Rufus (assinatura válida exigida); a gravação é feita pelo técnico dentro dele.", kind: "alteracao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "safe" },
    ],
  },

  cpuz: {
    id: "cpuz",
    kind: "programa",
    description: "Informações de hardware: processador, placa-mãe, memória e vídeo.",
    requirements: ["CPU-Z instalado ou versão portátil.", "App aberto como administrador para instalar o CPU-Z pelo winget (abrir já é permitido)."],
    warnings: [],
    apps: ["cpuz"],
    safetyRules: [
      OFFICIAL_ONLY,
      "O CPU-Z é procurado só em locais fixos e só é aberto com assinatura digital válida de CPUID (o fabricante).",
      "As informações são exibidas pelo próprio CPU-Z; o JP Windows Toolkit não as reproduz.",
      "A instalação, quando o CPU-Z não existe, usa o winget (hash conferido) e pede confirmação.",
    ],
    neverDoes: ["Abrir um arquivo do CPU-Z sem assinatura válida do fabricante.", "Baixar ou instalar o CPU-Z sem o técnico pedir.", "Inventar ou estimar dados de hardware."],
    actions: [
      { id: "verificar", label: "Procurar o CPU-Z e conferir a assinatura", description: "Procura o CPU-Z e confere a assinatura digital do executável.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "instalar", label: "Instalar o CPU-Z (winget)", description: "Instala o CPU-Z pelo winget quando não existe neste computador.", kind: "instalacao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "safe" },
      { id: "abrir", label: "Abrir o CPU-Z", description: "Abre o CPU-Z (assinatura válida exigida); o Windows pode pedir administrador (UAC).", kind: "consulta", requiresAdmin: "parcial", requiresConfirmation: false, cancelPolicy: "safe" },
    ],
  },

  hwmonitor: {
    id: "hwmonitor",
    kind: "programa",
    description: "Temperaturas, voltagens, velocidade de ventoinhas e consumo, pelos sensores do equipamento.",
    requirements: ["HWMonitor instalado ou versão portátil.", "Sensores compatíveis (variam por placa-mãe e notebook).", "App aberto como administrador para instalar o HWMonitor pelo winget (abrir já é permitido)."],
    warnings: [
      {
        variant: "info",
        title: "Nenhuma leitura de sensor é feita pelo JP Windows Toolkit.",
        body: "Temperaturas e voltagens aparecem somente no HWMonitor. Esta tela nunca exibe valores estimados.",
      },
    ],
    apps: ["hwmonitor"],
    safetyRules: [
      OFFICIAL_ONLY,
      "O HWMonitor é procurado só em locais fixos e só é aberto com assinatura digital válida de CPUID (o fabricante).",
      "Nenhuma temperatura ou voltagem é exibida sem leitura real.",
      "A instalação, quando o HWMonitor não existe, usa o winget (hash conferido) e pede confirmação.",
    ],
    neverDoes: ["Abrir um arquivo do HWMonitor sem assinatura válida do fabricante.", "Baixar ou instalar o HWMonitor sem o técnico pedir.", "Inventar leituras de temperatura, voltagem ou ventoinhas."],
    actions: [
      { id: "verificar", label: "Procurar o HWMonitor e conferir a assinatura", description: "Procura o HWMonitor e confere a assinatura digital do executável.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "instalar", label: "Instalar o HWMonitor (winget)", description: "Instala o HWMonitor pelo winget quando não existe neste computador.", kind: "instalacao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "safe" },
      { id: "abrir", label: "Abrir o HWMonitor", description: "Abre o HWMonitor (assinatura válida exigida); o Windows pode pedir administrador (UAC).", kind: "consulta", requiresAdmin: "parcial", requiresConfirmation: false, cancelPolicy: "safe" },
    ],
  },

  "bateria-info": {
    id: "bateria-info",
    kind: "recurso-windows",
    description:
      "Saúde da bateria pelo relatório oficial do Windows: capacidade de projeto, capacidade total atual, desgaste e ciclos.",
    requirements: ["Notebook ou equipamento com bateria (desktops não têm relatório de bateria).", "Pasta de destino para o relatório HTML."],
    warnings: [],
    apps: [],
    safetyRules: [
      "Usar somente o relatório de bateria nativo do Windows.",
      "Saúde só é calculada com capacidade de projeto e capacidade atual reais; caso contrário, aparece como não lida.",
    ],
    neverDoes: ["Inventar ou estimar a saúde da bateria.", "Alterar planos de energia ou configurações de bateria."],
    actions: [
      { id: "relatorio", label: "Gerar relatório de bateria", description: "Gera o relatório oficial (HTML) do Windows na pasta escolhida.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
    ],
  },

  easybcd: {
    id: "easybcd",
    kind: "programa",
    description: "Gerenciamento de entradas de inicialização (BCD) pelo EasyBCD.",
    requirements: ["EasyBCD instalado.", "Licença comercial para uso em atendimento pago.", "Backup do BCD antes de qualquer alteração (o EasyBCD oferece esse recurso)."],
    warnings: [
      {
        variant: "warn",
        title: "Alterar o BCD pode impedir o Windows de iniciar.",
        body: "Faça backup do BCD e tenha uma mídia de recuperação antes de editar entradas.",
      },
      {
        variant: "info",
        title: "Licença: o EasyBCD gratuito é apenas para uso não comercial.",
        body: "Confirme os termos na página oficial da NeoSmart.",
      },
    ],
    apps: ["easybcd"],
    safetyRules: [
      OFFICIAL_ONLY,
      "O EasyBCD é procurado só em locais fixos e só é aberto com assinatura digital válida da NeoSmart Technologies.",
      "O JP Windows Toolkit não altera o BCD; alterações são feitas pelo técnico, no EasyBCD.",
      "O EasyBCD não está no winget: a instalação é feita pelo técnico, a partir da página oficial.",
    ],
    neverDoes: ["Abrir um arquivo do EasyBCD sem assinatura válida da NeoSmart.", "Baixar ou instalar o EasyBCD.", "Alterar o BCD ou configurações de inicialização automaticamente."],
    actions: [
      { id: "verificar", label: "Procurar o EasyBCD e conferir a assinatura", description: "Procura o EasyBCD instalado e confere a assinatura digital do executável.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "abrir", label: "Abrir o EasyBCD", description: "Abre o programa (assinatura válida exigida); o Windows pedirá administrador (UAC).", kind: "alteracao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "safe" },
    ],
  },

  "driver-rede-off": {
    id: "driver-rede-off",
    kind: "recurso-windows",
    description:
      "Backup do driver de rede atual para um pendrive antes de formatar, para reinstalá-lo depois sem internet.",
    requirements: [
      "Pendrive ou disco externo como destino (não use a unidade que será formatada).",
      "Administrador para exportar pacotes de driver.",
      "Para o backup de todos os drivers, use A4 Backup Drivers.",
    ],
    warnings: [
      {
        variant: "info",
        title: "Faça este backup ANTES de formatar.",
        body: "Sem o driver de rede, o computador recém-formatado pode ficar sem internet para baixar os demais drivers.",
      },
    ],
    apps: [],
    safetyRules: [
      "Usar somente a exportação de drivers nativa do Windows.",
      "Exportar apenas os drivers dos adaptadores de rede (Ethernet e Wi-Fi).",
      "Gravar apenas na pasta de destino escolhida e validada.",
    ],
    neverDoes: ["Remover ou substituir drivers instalados.", "Baixar drivers de sites não oficiais."],
    actions: [
      { id: "identificar", label: "Identificar adaptadores de rede", description: "Lista os adaptadores Ethernet e Wi-Fi e o driver de cada um.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "exportar", label: "Exportar driver de rede", description: "Copia os pacotes de driver de rede para a pasta de destino.", kind: "alteracao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "between-steps" },
    ],
  },
};
