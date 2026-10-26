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
  /** Igual ao `id` do cartão em data/sections.ts. */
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

const INTERFACE_ONLY = "Somente interface: nenhuma consulta ou alteração está implementada nesta versão.";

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
      "Verificar a instalação do AnyDesk e, futuramente, auxiliar em senha de acesso, redefinição de ID e acesso não assistido.",
    functionState: INTERFACE_ONLY,
    prerequisites: [
      "AnyDesk instalado (o app não instala o AnyDesk).",
      "Autorização do cliente para qualquer configuração de acesso remoto.",
      "Administrador para alterar o serviço e a configuração global.",
    ],
    safetyRules: [
      "Senhas nunca são exibidas, salvas ou registradas no console.",
      "Nenhuma credencial é coletada em logs; os eventos registram apenas a ação, nunca valores.",
      "Acesso não assistido só com autorização explícita e separada, confirmada no momento da ação.",
      "Redefinir o ID desconecta sessões e exige reiniciar o serviço; requer confirmação.",
    ],
    neverDoes: [
      "Habilitar acesso não assistido automaticamente.",
      "Enviar senha, ID ou configuração para qualquer servidor.",
      "Instalar o AnyDesk sem pedido do técnico.",
    ],
    actions: [
      { id: "status", label: "Verificar instalação e serviço", description: "Verifica se o AnyDesk está instalado e se o serviço está em execução.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "senha", label: "Definir senha de acesso", description: "Define a senha de acesso não assistido. O valor nunca é registrado.", kind: "alteracao", requiresAdmin: "sim", requiresConfirmation: true, requiresExplicitAuthorization: true, cancelPolicy: "unsafe" },
      { id: "reset-id", label: "Redefinir ID", description: "Gera um novo ID do AnyDesk (desconecta sessões ativas).", kind: "alteracao", requiresAdmin: "sim", requiresConfirmation: true, cancelPolicy: "unsafe" },
      { id: "unattended", label: "Habilitar acesso não assistido", description: "Permite conexões sem aceite local. Exige autorização explícita.", kind: "alteracao", requiresAdmin: "sim", requiresConfirmation: true, requiresExplicitAuthorization: true, cancelPolicy: "unsafe" },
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
    functionState: "Implementada (somente leitura): identifica os dispositivos de Rede, Vídeo e Áudio e o estado do driver, e abre as páginas oficiais dos fabricantes. O app nunca baixa nem instala drivers.",
    prerequisites: [
      "Driver de rede disponível offline (ver A4 Backup Drivers): sem rede não há download.",
      "Identificação do modelo do computador ou da placa-mãe.",
      "Não precisa de administrador: o app só lê e abre páginas no navegador.",
    ],
    safetyRules: [
      "Prioridade: Windows Update → fabricante do computador → fabricante do chip → ferramentas de terceiros.",
      "Nenhuma instalação sem confirmação explícita, mostrando dispositivo, versão e origem.",
      "Ferramentas de terceiros (ex.: 3DP Chip) são apenas referência; o app não as baixa nem instala.",
    ],
    neverDoes: [
      "Instalar drivers automaticamente.",
      "Baixar drivers de sites não oficiais.",
      "Remover drivers existentes.",
    ],
    actions: [
      { id: "identificar", label: "Identificar dispositivos sem driver", description: "Lista dispositivos de Rede, Vídeo e Áudio e o estado do driver.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
      { id: "fontes", label: "Abrir a página oficial do fabricante", description: "Abre no navegador a página de drivers do fabricante escolhido; o download é feito por você.", kind: "consulta", requiresAdmin: "nao", requiresConfirmation: false, cancelPolicy: "safe" },
    ],
  },
};
