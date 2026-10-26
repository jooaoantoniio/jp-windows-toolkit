import { validateHttpsUrl } from "../lib/validation/officialSource";
import type { ValidationResult } from "../lib/validation/types";

/**
 * C3 — AnyDesk. Página oficial de download (alternativa ao botão "Baixar") e textos de orientação.
 * O `id` é o identificador da lista fixa do backend (`src-tauri/src/official_links.rs`).
 */
export const ANYDESK_PAGE = {
  id: "anydesk-site",
  name: "Página oficial do AnyDesk",
  url: "https://anydesk.com/pt/downloads/windows",
  host: "anydesk.com",
} as const;

export function validateAnydeskLink(url: string): ValidationResult {
  return validateHttpsUrl(url, [ANYDESK_PAGE.host], "Domínio oficial do AnyDesk");
}

/** Nome do assinante digital que o app exige no instalador baixado (igual a `SIGNER` no Rust). */
export const ANYDESK_SIGNER = "AnyDesk Software GmbH";

export const INSTALL_STEPS: { title: string; detail: string }[] = [
  {
    title: "Baixe e abra a pasta",
    detail: 'Use "Baixar AnyDesk" e depois "Abrir pasta". O app só baixa e confere a assinatura; ele não executa nem instala o AnyDesk.',
  },
  {
    title: "Abra o AnyDesk.exe",
    detail: `Dê dois cliques no arquivo. Se o Windows pedir permissão, confira que o editor é "${ANYDESK_SIGNER}" antes de confirmar.`,
  },
  {
    title: "Escolha: só executar ou instalar",
    detail: "Sem instalar, o AnyDesk funciona nesta sessão e some ao fechar (bom para um atendimento pontual). Para uso contínuo, use a opção de instalar dentro do próprio AnyDesk e escolha atalhos e inicialização com o Windows.",
  },
  {
    title: "Anote o endereço (ID) deste computador",
    detail: 'O número exibido na janela principal ("Este computador") é o que o técnico usa para se conectar.',
  },
  {
    title: "Peça ao cliente para aceitar a conexão",
    detail: "Em um atendimento comum, o cliente vê a solicitação e clica em aceitar. Nenhuma senha é necessária.",
  },
  {
    title: "Acesso sem aceite (não assistido): só com autorização",
    detail: "Se o cliente autorizar, defina a senha nas configurações de segurança do próprio AnyDesk. A senha é definida e guardada por você no AnyDesk: este app nunca a vê, salva ou registra.",
  },
  {
    title: "Ao terminar o atendimento",
    detail: "Encerre a sessão. Se o AnyDesk foi instalado só para este suporte, desinstale-o e desative o acesso não assistido, para não deixar uma porta aberta.",
  },
];

export const SAFETY_TIPS: string[] = [
  "Baixe sempre do site oficial. O app confere se o arquivo tem assinatura digital válida de " + ANYDESK_SIGNER + " e descarta qualquer outro.",
  "Nunca peça nem envie a senha do cliente por mensagem. Quem digita a senha é o próprio cliente ou você, com autorização.",
  "Desconfie de ligações ou mensagens pedindo para instalar o AnyDesk: golpistas usam acesso remoto para fraudes.",
  "Confira o nome na solicitação de conexão antes de aceitar.",
];
