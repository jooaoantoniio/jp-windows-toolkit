import type { AdminRequirement, CancelPolicy } from "../operations/types";

/**
 * Tipo de ação:
 * - `consulta`: apenas lê informações;
 * - `alteracao`: muda arquivos ou configurações;
 * - `instalacao`: instala software ou drivers.
 */
export type ActionKind = "consulta" | "alteracao" | "instalacao";

export interface ToolAction {
  id: string;
  label: string;
  description: string;
  kind: ActionKind;
  requiresAdmin: AdminRequirement;
  /** Exige confirmação do técnico antes de executar (obrigatório para alteração/instalação). */
  requiresConfirmation: boolean;
  /** Exige autorização explícita e separada do cliente/responsável (ex.: acesso remoto). */
  requiresExplicitAuthorization?: boolean;
  cancelPolicy: CancelPolicy;
}

export interface MaintenanceToolSpec {
  /** Igual ao `id` do cartão no `module.ts` do módulo (src/modules/<módulo>/module.ts). */
  id: string;
  objective: string;
  /** Estado atual da função nesta versão. */
  functionState: string;
  prerequisites: string[];
  /** Requisitos de segurança que a implementação deverá cumprir. */
  safetyRules: string[];
  /** O que esta ferramenta nunca faz, por definição. */
  neverDoes: string[];
  actions: ToolAction[];
}


export const MAINTENANCE_TOOL_SPECS: Record<string, MaintenanceToolSpec> = {
  "limpeza-turbo": {
    id: "limpeza-turbo",
    objective:
      "Liberar espaço removendo arquivos temporários e caches do sistema e otimizar as unidades de acordo com o tipo (TRIM em SSD, desfragmentação em HD).",
    functionState:
      "Implementada no desktop: medição do tamanho, limpeza das 5 categorias (com confirmação e cancelamento) e otimização das unidades (TRIM em SSD, desfragmentação em HD). As ações de sistema exigem o app aberto como administrador.",
    prerequisites: [
      "Identificar o tipo de cada unidade antes de otimizar.",
      "Fechar programas abertos (arquivos em uso são ignorados).",
      "Revisar a prévia dos itens antes de confirmar.",
      "Administrador para temporários do sistema, cache do Windows Update e otimização de unidades.",
    ],
    safetyRules: [
      "Apresentar previamente cada categoria, com tamanho estimado, antes de remover qualquer arquivo.",
      "Nunca incluir arquivos pessoais nem pastas do usuário.",
      "Nunca desfragmentar SSD: em SSD, apenas TRIM (otimização do Windows).",
      "Não otimizar unidade cujo tipo não foi identificado.",
    ],
    neverDoes: [
      "Excluir Documentos, Área de Trabalho, Downloads, Imagens, Vídeos ou Músicas.",
      "Esvaziar a Lixeira sem seleção explícita.",
      "Desfragmentar SSD.",
      "Remover pontos de restauração ou arquivos de outros usuários.",
    ],
    actions: [
      { id: "analisar", label: "Analisar unidades e estimar limpeza", description: "Identifica o tipo das unidades e calcula o tamanho de cada categoria.", kind: "consulta", requiresAdmin: "parcial", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "limpar", label: "Limpar itens selecionados", description: "Remove apenas as categorias marcadas na prévia.", kind: "alteracao", requiresAdmin: "parcial", requiresConfirmation: true, cancelPolicy: "between-steps" },
      { id: "otimizar", label: "Otimizar unidades", description: "TRIM em SSD ou desfragmentação em HD, conforme o tipo identificado.", kind: "alteracao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "safe" },
    ],
  },

  bitlocker: {
    id: "bitlocker",
    objective:
      "Consultar o estado do BitLocker em cada volume (protegido, criptografando, suspenso ou desativado) antes de formatar ou trocar hardware.",
    functionState: "Consulta implementada (somente leitura): exige o app aberto como administrador. Nenhuma alteração no BitLocker é possível.",
    prerequisites: [
      "Administrador para consultar o estado dos volumes.",
      "Antes de trocar placa-mãe ou formatar: confirmar com o cliente onde está a chave de recuperação (ex.: conta Microsoft).",
    ],
    safetyRules: [
      "Começar sempre em modo de consulta.",
      "A chave de recuperação nunca é exibida nem registrada no console.",
      "Somente os tipos de protetores são mostrados (ex.: TPM, senha numérica), nunca os valores.",
    ],
    neverDoes: [
      "Desativar ou suspender a criptografia.",
      "Adicionar, remover ou alterar protetores.",
      "Exportar chaves de recuperação.",
    ],
    actions: [
      { id: "consultar", label: "Consultar status do BitLocker", description: "Lê o estado de proteção e criptografia de cada volume.", kind: "consulta", requiresAdmin: "sim", requiresConfirmation: false, cancelPolicy: "safe" },
    ],
  },

  anydesk: {
    id: "anydesk",
    objective:
      "Baixar o instalador oficial do AnyDesk (conferindo a assinatura digital) e orientar a instalação e o uso seguro do acesso remoto.",
    functionState:
      "Implementada: abre o AnyDesk 6.0.6 incluído no app (sem internet, com a assinatura conferida) ou baixa a versão mais recente de download.anydesk.com, também com a assinatura conferida. O app só abre o AnyDesk quando você clica, não o instala e não define, lê ou mostra senhas.",
    prerequisites: [
      "Nenhuma internet para a versão incluída; o download da versão mais recente precisa de internet (cerca de 8 MB).",
      "Autorização do cliente para qualquer acesso remoto ao computador dele.",
      "A instalação e a senha de acesso não assistido são feitas por você, no próprio AnyDesk.",
    ],
    safetyRules: [
      "O download só vem do endereço oficial fixo (HTTPS); a interface não envia endereço nem destino.",
      "O arquivo baixado só é mantido com assinatura digital válida de \"AnyDesk Software GmbH\"; qualquer outro é descartado.",
      "A cópia incluída no app só é aberta com assinatura digital válida de \"philandro Software GmbH\" (nome atual da empresa do AnyDesk); sem isso o arquivo é apagado.",
      "Senhas nunca são exibidas, salvas ou registradas no console: o app não as conhece.",
      "Acesso não assistido só com autorização explícita do cliente, configurado por você no AnyDesk.",
    ],
    neverDoes: [
      "Instalar ou executar o AnyDesk automaticamente.",
      "Ler, definir ou exibir senhas do AnyDesk.",
      "Habilitar acesso não assistido.",
      "Enviar senha, ID ou configuração para qualquer servidor.",
    ],
    actions: [
      { id: "abrir-incluido", label: "Abrir o AnyDesk incluído no app", description: "Grava a cópia incluída em Downloads\\JP Windows Toolkit, confere a assinatura digital e abre o programa (sem internet).", kind: "alteracao", requiresAdmin: "nao", requiresConfirmation: true, cancelPolicy: "safe" },
      { id: "baixar", label: "Baixar o AnyDesk (site oficial)", description: "Baixa o instalador, confere a assinatura digital e guarda em Downloads\\JP Windows Toolkit.", kind: "alteracao", requiresAdmin: "nao", requiresConfirmation: true, cancelPolicy: "safe" },
      { id: "abrir-pasta", label: "Abrir a pasta do instalador", description: "Abre no Explorador a pasta onde o instalador foi guardado.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
    ],
  },

  ativacao: {
    id: "ativacao",
    objective:
      "Consultar o estado de ativação do Windows e conduzir a ativação apenas pelos mecanismos oficiais da Microsoft (licença digital vinculada ao hardware ou chave de produto válida).",
    functionState: "Implementada: consulta o estado da licença (B4), abre Configurações > Ativação e pede ao Windows a ativação online oficial (slmgr /ato, com confirmação e administrador). Também inicia a troca de edição Home → Pro com a chave genérica da Microsoft (não ativa). Nunca instala a chave do cliente nem usa KMS.",
    prerequisites: [
      "Licença válida: licença digital vinculada ao hardware/conta Microsoft, ou chave de produto legítima.",
      "Internet para a ativação online.",
      "Administrador para pedir a ativação online (a consulta e a abertura das Configurações não exigem).",
      "Edição instalada compatível com a licença (ex.: Home x Pro).",
    ],
    safetyRules: [
      "Usar somente o licenciamento oficial do Windows (Configurações > Ativação, Solução de Problemas de Ativação).",
      "A chave de produto nunca é exibida por completo nem registrada no console.",
      "Não implementar bypass, emuladores KMS, scripts de ativação de terceiros nem alteração de arquivos de licença.",
      "A troca Home → Pro usa só a chave genérica de troca de edição publicada pela Microsoft (não é licença e não ativa), exige confirmação e administrador, e só roda em Windows Home.",
    ],
    neverDoes: [
      "Ativar o Windows sem licença válida (a troca de edição para Pro não ativa o Windows).",
      "Usar ferramentas de ativação não oficiais (ex.: KMS emulado, scripts de terceiros).",
      "Exibir ou exportar a chave de produto.",
    ],
    actions: [
      { id: "status", label: "Consultar estado da licença", description: "Edição, estado de ativação e canal da licença (sem expor a chave).", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "abrir-ativacao", label: "Abrir Configurações > Ativação", description: "Abre a página oficial de ativação do Windows, onde está a Solução de Problemas.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "trocar-edicao", label: "Alterar edição: Windows Home → Pro", description: "Inicia a troca de edição com a chave genérica da Microsoft. Não ativa o Windows; exige licença Pro válida depois.", kind: "alteracao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "unsafe" },
      { id: "ativar-online", label: "Tentar ativação online oficial", description: "Solicita ao Windows que ative com a licença já presente no equipamento.", kind: "alteracao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "unsafe" },
    ],
  },

  "buscar-drivers": {
    id: "buscar-drivers",
    objective:
      "Identificar dispositivos de Rede, Vídeo e Áudio sem driver adequado e indicar onde obter o driver, priorizando fontes oficiais.",
    functionState: "Implementada (somente leitura): identifica os dispositivos de Rede, Vídeo e Áudio e o estado do driver, e abre as páginas oficiais dos fabricantes e abre o 3DP Chip incluído no app (sem internet, com a assinatura conferida). O app nunca baixa nem instala drivers: quem usa o 3DP Chip é você.",
    prerequisites: [
      "Driver de rede disponível offline (ver A2 Backup Drivers): sem rede não há download.",
      "Identificação do modelo do computador ou da placa-mãe.",
      "Não precisa de administrador: o app só lê e abre páginas no navegador.",
    ],
    safetyRules: [
      "Prioridade: Windows Update → fabricante do computador → fabricante do chip → ferramentas de terceiros.",
      "Nenhuma instalação sem confirmação explícita, mostrando dispositivo, versão e origem.",
      "O 3DP Chip vai incluído no app e só é aberto quando você clica, com assinatura digital válida de \"3DP\"; o app não baixa nem instala drivers por conta própria.",
    ],
    neverDoes: [
      "Instalar drivers automaticamente.",
      "Baixar drivers de sites não oficiais.",
      "Remover drivers existentes.",
    ],
    actions: [
      { id: "abrir-3dp", label: "Abrir o 3DP Chip incluído no app", description: "Grava a cópia incluída em Downloads\\JP Windows Toolkit, confere a assinatura digital e abre o programa (sem internet).", kind: "alteracao", requiresAdmin: "nao", requiresConfirmation: true, cancelPolicy: "safe" },
      { id: "identificar", label: "Identificar dispositivos sem driver", description: "Lista dispositivos de Rede, Vídeo e Áudio e o estado do driver.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "fontes", label: "Abrir a página oficial do fabricante", description: "Abre no navegador a página de drivers do fabricante escolhido; o download é feito por você.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
    ],
  },
};
