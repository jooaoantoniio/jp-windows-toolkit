/**
 * Programas incluídos no app. O `id` é o da lista fixa do backend (`src-tauri/src/embedded.rs`) e o
 * `signer` é o assinante digital exigido (igual ao do Rust). Os executáveis ficam em `src-tauri/embedded`.
 */
export type EmbeddedId = "anydesk" | "3dp-chip";

export interface EmbeddedProgram {
  id: EmbeddedId;
  name: string;
  version: string;
  signer: string;
  description: string;
}

export const EMBEDDED_PROGRAMS: Record<EmbeddedId, EmbeddedProgram> = {
  anydesk: {
    id: "anydesk",
    name: "AnyDesk",
    version: "6.0.6",
    signer: "philandro Software GmbH",
    description: "Versão estável escolhida, já incluída no app: funciona sem internet e sem baixar nada.",
  },
  "3dp-chip": {
    id: "3dp-chip",
    name: "3DP Chip",
    version: "v2609",
    signer: "3DP",
    description: "Identifica o hardware e traz os drivers. Já incluído no app: funciona sem internet e sem baixar nada.",
  },
};
