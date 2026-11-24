import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Configuração recomendada para Tauri 2: porta fixa e sem limpar o terminal,
// para que os erros do Rust continuem visíveis durante o `tauri dev`.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: "chrome105",
    sourcemap: false,
    // A interface compilada vai para build/web (o Tauri a embute no .exe). A pasta dist/ fica para os .exe finais.
    outDir: "build/web",
    emptyOutDir: true,
  },
});
