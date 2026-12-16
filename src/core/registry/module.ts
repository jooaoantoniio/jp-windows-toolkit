import type { ComponentType } from "react";
import type { Section } from "../types";

/**
 * Registro de um módulo do menu lateral. Cada pasta em `src/modules/<módulo>/` tem um `module.ts` que exporta
 * (como `default`) o resultado de `defineModule`. O app encontra esses arquivos sozinho (ver `registry/index.ts`):
 * para adicionar um módulo basta criar a pasta; para remover, apagá-la.
 */
export interface ModuleDefinition extends Section {
  /**
   * Telas das ferramentas que o MÓDULO implementa, pelo `id` do cartão. Um cartão pode estar em outro módulo
   * (ex.: o atalho "programas-atalho" fica em Formatação, mas a tela é a B3 de Sistema); o registro junta tudo.
   */
  pages: Partial<Record<string, ComponentType>>;
  /** Painel opcional ao lado dos cartões do módulo (ex.: checklist da Formatação). */
  aside?: ComponentType<{ onOpenTool: (id: string) => void }>;
}

/** Só ajuda na tipagem do `module.ts`; não altera nada. */
export const defineModule = (m: ModuleDefinition): ModuleDefinition => m;
