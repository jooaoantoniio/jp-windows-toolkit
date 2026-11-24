import type { IconName } from "../components/common/Icon";

/** Identificador do módulo (nome da pasta em src/modules), ex.: "formatacao". */
export type SectionId = string;

/** Nível de impacto da ação no computador do cliente. */
export type RiskLevel = "leitura" | "escrita" | "critico";

/**
 * - `planejado`: ainda não tem tela;
 * - `interface`: tem tela, mas sem integração com o sistema (somente prévia);
 * - `disponivel`: integrada e funcional.
 */
export type FeatureStatus = "planejado" | "interface" | "disponivel";

export interface Feature {
  id: string;
  /** Código curto exibido no cartão, ex.: "A1". */
  code: string;
  title: string;
  description: string;
  icon: IconName;
  risk: RiskLevel;
  status: FeatureStatus;
  /** Grupo dentro do painel (ver `Section.groups`). */
  group?: string;
  /** Etiquetas exibidas no cartão (o que a ferramenta precisa ou faz). "disco" também deixa o ícone vermelho. */
  tags: FeatureTag[];
  /** Atalho: abre a tela da ferramenta com este id (de qualquer módulo) em vez de ter tela própria. */
  opens?: string;
}

export type FeatureTag = "admin" | "internet" | "offline" | "disco";

export interface FeatureGroup {
  id: string;
  title: string;
  hint: string;
}

export interface Section {
  id: SectionId;
  /** Tecla de atalho e prefixo do menu, ex.: "A". */
  key: string;
  label: string;
  subtitle: string;
  icon: IconName;
  features: Feature[];
  /** Quando definido, os cartões são exibidos separados por grupo. */
  groups?: FeatureGroup[];
}

/* ---------- Logs ---------- */

/** Nível do evento: define cor, rótulo e filtro no console. */
export type LogLevel = "info" | "success" | "warning" | "error";

/** Origem do evento: a própria interface ou o backend Rust. */
export type LogSource = "ui" | "backend";

/**
 * Marcação explícita para eventos que NÃO representam uma operação real:
 * - `indisponivel`: a função foi acionada, mas ainda não existe;
 * - `demo`: o app está em modo de demonstração (ex.: rodando no navegador).
 */
export type LogTag = "indisponivel" | "demo";

export interface LogEntry {
  id: number;
  time: Date;
  level: LogLevel;
  source: LogSource;
  message: string;
  tag?: LogTag;
  /** Identificador da operação do backend que gerou o evento, se houver. */
  operation?: string;
}

/** Dados para registrar um novo evento (id e horário são gerados automaticamente). */
export interface LogInput {
  level: LogLevel;
  message: string;
  source?: LogSource;
  tag?: LogTag;
  operation?: string;
  time?: Date;
}

export type RuntimeKind = "tauri" | "browser";
