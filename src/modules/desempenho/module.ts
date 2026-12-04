import { defineModule } from "../../core/registry/module";
import { LivePanel } from "./LivePanel";
import { DiagnosticoPage } from "./pages/DiagnosticoPage";
import { InicializacaoPage } from "./pages/InicializacaoPage";
import { LimpezaPage } from "./pages/LimpezaPage";
import { OtimizacaoPage } from "./pages/OtimizacaoPage";
import { PersonalizadaPage } from "./pages/PersonalizadaPage";
import { RedePage } from "./pages/RedePage";
import { RelatorioPage } from "./pages/RelatorioPage";
import { RestaurarPage } from "./pages/RestaurarPage";
import { ServicosPage } from "./pages/ServicosPage";

/**
 * F — Desempenho (Professional Performance Optimizer): diagnóstico, otimização segura por perfil, limpeza,
 * inicialização, serviços, rede, relatório e restauração. Painel lateral com o uso em tempo real.
 * Toda alteração fica no histórico (F9) com o valor anterior; nada desliga segurança, rede ou serviços essenciais.
 */
export default defineModule({
  id: "desempenho",
  key: "F",
  label: "Desempenho",
  subtitle: "Professional Performance Optimizer — diagnóstico e otimização segura",
  icon: "gauge",
  features: [
    { id: "desempenho-diagnostico", code: "F1", title: "Diagnóstico Completo", description: "Nota de Excelente a Crítico, problemas e recomendações. Somente leitura.", icon: "search", risk: "leitura", status: "disponivel", tags: ["offline"] },
    { id: "desempenho-otimizacao", code: "F2", title: "Otimização Automática", description: "Perfis Equilibrado e Alto Desempenho, com ponto de restauração antes.", icon: "rocket", risk: "escrita", status: "disponivel", tags: ["admin", "offline"] },
    { id: "desempenho-personalizada", code: "F3", title: "Otimização Personalizada", description: "Escolha cada passo: limpeza, energia, TRIM, DNS.", icon: "settings", risk: "escrita", status: "disponivel", tags: ["admin", "offline"] },
    { id: "desempenho-limpeza", code: "F4", title: "Limpeza de Sistema", description: "Temporários, caches, logs e Lixeira (com autorização). TRIM/Defrag pelo tipo.", icon: "broom", risk: "escrita", status: "disponivel", tags: ["admin", "disco"] },
    { id: "desempenho-inicializacao", code: "F5", title: "Otimização de Inicialização", description: "Ativar/desativar como o Gerenciador de Tarefas. Nunca exclui.", icon: "power", risk: "escrita", status: "disponivel", tags: ["offline"] },
    { id: "desempenho-servicos", code: "F6", title: "Gerenciar Serviços", description: "Por categoria; só opcionais alteráveis, com confirmação.", icon: "list", risk: "escrita", status: "disponivel", tags: ["admin", "offline"] },
    { id: "desempenho-rede", code: "F7", title: "Otimização de Rede", description: "Latência, perda, DNS, ping, tracert, pathping. Não altera a rede.", icon: "network", risk: "leitura", status: "disponivel", tags: ["internet"] },
    { id: "desempenho-relatorio", code: "F8", title: "Relatório de Desempenho", description: "TXT e HTML com diagnóstico, alterações e recomendações.", icon: "report", risk: "leitura", status: "disponivel", tags: ["offline"] },
    { id: "desempenho-restaurar", code: "F9", title: "Restaurar Configurações", description: "Histórico, desfazer alterações e pontos de restauração.", icon: "refresh", risk: "escrita", status: "disponivel", tags: ["admin"] },
  ],
  pages: {
    "desempenho-diagnostico": DiagnosticoPage,
    "desempenho-otimizacao": OtimizacaoPage,
    "desempenho-personalizada": PersonalizadaPage,
    "desempenho-limpeza": LimpezaPage,
    "desempenho-inicializacao": InicializacaoPage,
    "desempenho-servicos": ServicosPage,
    "desempenho-rede": RedePage,
    "desempenho-relatorio": RelatorioPage,
    "desempenho-restaurar": RestaurarPage,
  },
  aside: LivePanel,
});
