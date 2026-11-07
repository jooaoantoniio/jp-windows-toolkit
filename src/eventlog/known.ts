/**
 * B6 — eventos conhecidos do Windows: explicação em português e o que o técnico deve verificar.
 * Os textos são orientações gerais; a mensagem original do Windows continua disponível na tela.
 */

export type Topic = "energia" | "tela-azul" | "disco" | "hardware" | "video" | "servico" | "aplicativo" | "ruido";

export interface KnownEvent {
  /** Nome do provedor (comparação sem diferenciar maiúsculas). */
  provider: string;
  ids: number[];
  topic: Topic;
  title: string;
  hint: string;
}

export const TOPIC_LABEL: Record<Topic, string> = {
  energia: "Reinício ou desligamento inesperado",
  "tela-azul": "Tela azul (BugCheck)",
  disco: "Disco ou sistema de arquivos",
  hardware: "Erro de hardware (WHEA)",
  video: "Driver de vídeo",
  servico: "Falha de serviço do Windows",
  aplicativo: "Aplicativo travou",
  ruido: "Geralmente inofensivo",
};

/** Assuntos que merecem destaque no resumo (o técnico deve olhar primeiro). */
export const ALERT_TOPICS: Topic[] = ["energia", "tela-azul", "disco", "hardware", "video"];

export const KNOWN: KnownEvent[] = [
  {
    provider: "Microsoft-Windows-Kernel-Power",
    ids: [41],
    topic: "energia",
    title: "O computador reiniciou sem desligar corretamente",
    hint: "Queda de energia, travamento, superaquecimento ou tela azul. Verifique fonte/bateria, temperatura e se há eventos de tela azul no mesmo horário.",
  },
  {
    provider: "EventLog",
    ids: [6008],
    topic: "energia",
    title: "O desligamento anterior foi inesperado",
    hint: "O Windows não foi desligado normalmente (botão de energia segurado, queda de energia ou travamento).",
  },
  {
    provider: "Microsoft-Windows-WER-SystemErrorReporting",
    ids: [1001],
    topic: "tela-azul",
    title: "O Windows travou com uma tela azul",
    hint: "Anote o código de erro (BugCheck) da mensagem. Costuma ser driver, memória RAM ou disco: confira B2 (Dispositivos e Drivers) e B7 (Saúde do HD).",
  },
  {
    provider: "BugCheck",
    ids: [1001],
    topic: "tela-azul",
    title: "O Windows travou com uma tela azul",
    hint: "Anote o código de erro (BugCheck) da mensagem. Costuma ser driver, memória RAM ou disco.",
  },
  {
    provider: "disk",
    ids: [7, 11, 15, 51, 52, 153],
    topic: "disco",
    title: "Erro de leitura/gravação no disco",
    hint: "Possível setor defeituoso, cabo SATA/adaptador USB ruim ou disco falhando. Verifique B7 (Saúde do HD) e faça backup dos dados antes de formatar.",
  },
  {
    provider: "storahci",
    ids: [129],
    topic: "disco",
    title: "O controlador de disco precisou ser reiniciado",
    hint: "Costuma indicar cabo/porta SATA ruim ou disco instável. Verifique B7 (Saúde do HD).",
  },
  {
    provider: "stornvme",
    ids: [129, 153],
    topic: "disco",
    title: "Erro de comunicação com o SSD NVMe",
    hint: "Driver/firmware do SSD ou SSD falhando. Verifique B7 (Saúde do HD) e atualize o firmware.",
  },
  {
    provider: "Ntfs",
    ids: [55, 98, 137, 140],
    topic: "disco",
    title: "Erro no sistema de arquivos (NTFS)",
    hint: "Arquivos ou estruturas corrompidas. Rode a verificação do disco (chkdsk) e confira B7 (Saúde do HD).",
  },
  {
    provider: "Microsoft-Windows-Ntfs",
    ids: [55, 98, 137, 140],
    topic: "disco",
    title: "Erro no sistema de arquivos (NTFS)",
    hint: "Arquivos ou estruturas corrompidas. Rode a verificação do disco (chkdsk) e confira B7 (Saúde do HD).",
  },
  {
    provider: "Microsoft-Windows-WHEA-Logger",
    ids: [1, 17, 18, 19, 20, 47],
    topic: "hardware",
    title: "O hardware informou um erro (WHEA)",
    hint: "Erro corrigido ou fatal de processador, memória ou barramento PCIe. Teste a memória RAM, revise temperatura e atualize BIOS/chipset.",
  },
  {
    provider: "Display",
    ids: [4101],
    topic: "video",
    title: "O driver de vídeo parou de responder e foi recuperado",
    hint: "Atualize ou reinstale o driver de vídeo (B2) e verifique a temperatura da placa de vídeo.",
  },
  {
    provider: "Service Control Manager",
    ids: [7000, 7001, 7009, 7011, 7022, 7023, 7024, 7031, 7032, 7034],
    topic: "servico",
    title: "Um serviço do Windows falhou ou demorou para iniciar",
    hint: "Veja o nome do serviço na mensagem. Se for de um programa de terceiros, reinstale-o ou desative o serviço; se for do Windows, procure a causa no mesmo horário.",
  },
  {
    provider: "Application Error",
    ids: [1000],
    topic: "aplicativo",
    title: "Um programa fechou por erro",
    hint: "A mensagem indica o programa e o módulo que falhou. Reinstale ou atualize o programa; falhas em vários programas sugerem RAM, disco ou drivers.",
  },
  {
    provider: "Application Hang",
    ids: [1002],
    topic: "aplicativo",
    title: "Um programa parou de responder",
    hint: "Programa travado. Se ocorrer com vários programas, verifique disco e memória.",
  },
  {
    provider: ".NET Runtime",
    ids: [1026],
    topic: "aplicativo",
    title: "Exceção não tratada em um programa .NET",
    hint: "O programa indicado na mensagem falhou. Atualize ou reinstale esse programa.",
  },
  {
    provider: "Microsoft-Windows-DistributedCOM",
    ids: [10016],
    topic: "ruido",
    title: "Permissão de DCOM (muito comum)",
    hint: "Costuma ser inofensivo e pode ser ignorado se o computador funciona bem.",
  },
  {
    provider: "Microsoft-Windows-DistributedCOM",
    ids: [10010],
    topic: "ruido",
    title: "Um servidor DCOM não se registrou a tempo",
    hint: "Comum após o início do Windows ou de atualizações; só investigue se vier acompanhado de lentidão ou travamentos.",
  },
];

export function lookupKnown(provider: string, eventId: number): KnownEvent | null {
  const p = provider.trim().toLowerCase();
  return KNOWN.find((k) => k.provider.toLowerCase() === p && k.ids.includes(eventId)) ?? null;
}
