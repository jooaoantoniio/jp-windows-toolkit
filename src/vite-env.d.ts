/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Módulos do menu nesta edição, separados por vírgula (ex.: "formatacao"). Vazio = app completo. */
  readonly VITE_TOOLKIT_MODULES?: string;
}
