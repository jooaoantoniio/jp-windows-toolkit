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
      { id: "baixar-isos", code: "A1", title: "Baixar ISOs", description: "Download de imagens oficiais.", icon: "download", risk: "leitura", status: "disponivel" },
      { id: "pendrive-virtual", code: "A2", title: "Pendrive Virtual", description: "Preparação de mídia de instalação.", icon: "usb", risk: "critico", status: "disponivel" },
      { id: "remover-boot", code: "A3", title: "Remover Boot", description: "Gerenciar entradas de inicialização.", icon: "boot", risk: "critico", status: "disponivel" },
      { id: "backup-drivers", code: "A4", title: "Backup de Drivers", description: "Exportar drivers de terceiros (DISM).", icon: "chip", risk: "escrita", status: "disponivel" },
      { id: "backup-usuario", code: "A5", title: "Backup Usuário", description: "Mover ou salvar pastas do usuário.", icon: "user", risk: "escrita", status: "disponivel" },
      { id: "saude-hd", code: "A6", title: "Saúde do HD", description: "Verificar informações S.M.A.R.T. do HD/SSD.", icon: "gauge", risk: "leitura", status: "disponivel" },
    ],
  },
  {
    id: "sistema",
    key: "B",
    label: "Sistema",
    subtitle: "Diagnóstico e inventário do computador",
    icon: "chip",
    features: [
      { id: "diagnostico", code: "B1", title: "Diagnóstico do Sistema", description: "Windows, processador, memória, discos, rede e privilégios.", icon: "info", risk: "leitura", status: "disponivel" },
      { id: "drivers", code: "B2", title: "Dispositivos e Drivers", description: "Listar drivers e dispositivos com problema.", icon: "device", risk: "leitura", status: "disponivel" },
      { id: "programas", code: "B3", title: "Programas Instalados", description: "Inventário de softwares para reinstalar depois.", icon: "apps", risk: "leitura", status: "disponivel" },
      { id: "licenca", code: "B4", title: "Licença do Windows", description: "Edição e status de ativação (a chave de produto não é exibida).", icon: "key", risk: "leitura", status: "disponivel" },
      { id: "rede", code: "B5", title: "Rede", description: "Adaptadores, IP, DNS e teste de conectividade.", icon: "network", risk: "leitura", status: "disponivel" },
      { id: "eventos", code: "B6", title: "Eventos Críticos", description: "Erros recentes do Visualizador de Eventos.", icon: "alert", risk: "leitura", status: "disponivel" },
    ],
  },
  {
    id: "manutencao",
    key: "C",
    label: "Manutenção",
    subtitle: "Limpeza, segurança, acesso remoto, ativação e drivers",
    icon: "wrench",
    features: [
      { id: "limpeza-turbo", code: "C1", title: "Limpeza Turbo", description: "Limpeza, Defrag, otimização.", icon: "broom", risk: "escrita", status: "disponivel", accent: "cyan" },
      { id: "bitlocker", code: "C2", title: "BitLocker Check", description: "Verificar status da criptografia.", icon: "lock", risk: "leitura", status: "disponivel", accent: "green" },
      { id: "anydesk", code: "C3", title: "Config. AnyDesk", description: "Baixar do site oficial e orientação de instalação.", icon: "network", risk: "escrita", status: "disponivel", accent: "purple" },
      { id: "ativacao", code: "C4", title: "Ativar Windows", description: "Ativação digital oficial (HWID).", icon: "key", risk: "escrita", status: "disponivel", accent: "yellow" },
      { id: "buscar-drivers", code: "C5", title: "Buscar Drivers", description: "3DP Chip (Rede/Vídeo/Áudio).", icon: "chip", risk: "leitura", status: "disponivel", accent: "cyan" },
    ],
  },
  {
    id: "uteis",
    key: "D",
    label: "Úteis",
    subtitle: "Programas e recursos auxiliares para o técnico",
    icon: "apps",
    features: [
      { id: "pack-apps", code: "D1", title: "Pack Apps", description: "Chrome, Firefox, Foxit, CCleaner.", icon: "package", risk: "escrita", status: "disponivel" },
      { id: "rufus", code: "D2", title: "Rufus", description: "Criar pendrive bootável.", icon: "usb", risk: "critico", status: "disponivel" },
      { id: "ccleaner", code: "D3", title: "CCleaner", description: "Limpeza de sistema.", icon: "broom", risk: "escrita", status: "interface" },
      { id: "cpuz", code: "D4", title: "CPU-Z", description: "Informações de hardware.", icon: "chip", risk: "leitura", status: "interface" },
      { id: "hwmonitor", code: "D5", title: "HWMonitor", description: "Temperaturas e voltagens.", icon: "thermometer", risk: "leitura", status: "interface" },
      { id: "bateria-info", code: "D6", title: "Bateria Info", description: "Saúde de baterias.", icon: "battery", risk: "leitura", status: "interface", accent: "green" },
      { id: "easybcd", code: "D7", title: "EasyBCD", description: "Gerenciamento de inicialização.", icon: "boot", risk: "critico", status: "interface" },
      { id: "driver-rede-off", code: "D8", title: "Driver Rede Off", description: "Backup do driver de rede para uso offline.", icon: "network", risk: "escrita", status: "interface", accent: "yellow" },
    ],
  },
];
