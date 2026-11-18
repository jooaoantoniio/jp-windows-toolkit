import type { RiskLevel, Section } from "../types";

export const RISK_LABELS: Record<RiskLevel, string> = {
  leitura: "Somente leitura",
  escrita: "Altera arquivos",
  critico: "Crítico",
};

/**
 * Catálogo de módulos exibidos na interface.
 * Todos estão como "planejado" nesta etapa: clicar apenas registra no console.
 */
export const SECTIONS: Section[] = [
  {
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
      { id: "pendrive-instalacao", code: "D2", title: "Pendrive de Instalação", description: "Gravar a ISO em um pendrive (via Rufus).", icon: "usb", risk: "critico", status: "disponivel", tags: ["admin", "disco"], opens: "rufus" },
    ],
  },
  {
    id: "sistema",
    key: "B",
    label: "Sistema",
    subtitle: "Diagnóstico e inventário do computador",
    icon: "chip",
    features: [
      { id: "diagnostico", code: "B1", title: "Diagnóstico do Sistema", description: "Windows, processador, memória, discos, rede e privilégios.", icon: "info", risk: "leitura", status: "disponivel", tags: ["offline"] },
      { id: "drivers", code: "B2", title: "Dispositivos e Drivers", description: "Listar drivers e dispositivos com problema.", icon: "device", risk: "leitura", status: "disponivel", tags: ["offline"] },
      { id: "programas", code: "B3", title: "Programas Instalados", description: "Inventário de softwares para reinstalar depois.", icon: "apps", risk: "leitura", status: "disponivel", tags: ["offline"] },
      { id: "licenca", code: "B4", title: "Licença do Windows", description: "Edição e status de ativação (a chave de produto não é exibida).", icon: "key", risk: "leitura", status: "disponivel", tags: ["offline"] },
      { id: "rede", code: "B5", title: "Rede", description: "Adaptadores, IP, DNS e teste de conectividade.", icon: "network", risk: "leitura", status: "disponivel", tags: ["internet"] },
      { id: "eventos", code: "B6", title: "Eventos Críticos", description: "Erros recentes do Visualizador de Eventos.", icon: "alert", risk: "leitura", status: "disponivel", tags: ["offline"] },
      { id: "saude-hd", code: "B7", title: "Saúde do HD", description: "Verificar informações S.M.A.R.T. do HD/SSD.", icon: "gauge", risk: "leitura", status: "disponivel", tags: ["admin", "offline"] },
    ],
  },
  {
    id: "manutencao",
    key: "C",
    label: "Manutenção",
    subtitle: "Limpeza, segurança, acesso remoto, ativação, drivers e boot",
    icon: "wrench",
    features: [
      { id: "limpeza-turbo", code: "C1", title: "Limpeza / Otimização", description: "Limpeza, Defrag, otimização.", icon: "broom", risk: "escrita", status: "disponivel", tags: ["admin", "disco"] },
      { id: "bitlocker-manutencao", code: "C2", title: "BitLocker Check", description: "Ver status e conferir onde está a chave de recuperação.", icon: "lock", risk: "leitura", status: "disponivel", tags: ["admin"], opens: "bitlocker" },
      { id: "anydesk", code: "C3", title: "Acesso Remoto (AnyDesk)", description: "AnyDesk incluído no app, download oficial e orientação de uso.", icon: "monitor", risk: "escrita", status: "disponivel", tags: ["offline", "internet"] },
      { id: "ativacao", code: "C4", title: "Ativar Windows", description: "Ativação digital oficial (HWID).", icon: "shield", risk: "escrita", status: "disponivel", tags: ["admin", "internet"] },
      { id: "buscar-drivers", code: "C5", title: "Buscar Drivers", description: "3DP Chip (Rede/Vídeo/Áudio).", icon: "chip", risk: "leitura", status: "disponivel", tags: ["internet", "offline"] },
      { id: "remover-boot", code: "C6", title: "Remover Boot", description: "Gerenciar entradas de inicialização.", icon: "boot", risk: "critico", status: "disponivel", tags: ["admin", "disco"] },
    ],
  },
  {
    id: "uteis",
    key: "D",
    label: "Úteis",
    subtitle: "Programas e recursos auxiliares para o técnico",
    icon: "apps",
    features: [
      { id: "pack-apps", code: "D1", title: "Pack Apps", description: "Chrome, Firefox, Foxit, CCleaner.", icon: "package", risk: "escrita", status: "disponivel", tags: ["admin", "internet"] },
      { id: "rufus", code: "D2", title: "Rufus", description: "Criar pendrive bootável abrindo o Rufus.", icon: "usb", risk: "critico", status: "disponivel", tags: ["admin", "disco"] },
      { id: "pendrive-virtual", code: "D7", title: "Pendrive Virtual", description: "Identificar ISO e disco de destino (gravação ainda não disponível).", icon: "usb", risk: "critico", status: "disponivel", tags: ["admin", "disco"] },
      { id: "cpuz", code: "D4", title: "CPU-Z", description: "Informações de hardware.", icon: "chip", risk: "leitura", status: "disponivel", tags: ["offline"] },
      { id: "hwmonitor", code: "D5", title: "HWMonitor", description: "Temperaturas e voltagens.", icon: "thermometer", risk: "leitura", status: "disponivel", tags: ["offline"] },
      { id: "bateria-info", code: "D6", title: "Bateria Info", description: "Saúde de baterias.", icon: "battery", risk: "leitura", status: "disponivel", tags: ["offline"] },    ],
  },
  {
    id: "impressoras",
    key: "E",
    label: "Impressoras",
    subtitle: "Diagnóstico e correção de impressoras de rede e USB",
    icon: "printer",
    features: [
      { id: "impressoras-diagnostico", code: "E1", title: "Diagnóstico e Ações", description: "Status, fila, rede (ping e portas) e correções rápidas.", icon: "printer", risk: "escrita", status: "disponivel", tags: ["admin", "offline"] },
      { id: "impressoras-automatica", code: "E2", title: "Correção Automática", description: "Spooler, fila, modo offline e rede em sequência, com resumo.", icon: "rocket", risk: "escrita", status: "disponivel", tags: ["admin", "offline"] },
      { id: "impressoras-avancadas", code: "E3", title: "Correções Avançadas", description: "Reinstalar, porta/IP, drivers órfãos e erros 0x11b, 0x709, 0xbcb.", icon: "wrench", risk: "critico", status: "disponivel", tags: ["admin"] },
    ],
  },
];
