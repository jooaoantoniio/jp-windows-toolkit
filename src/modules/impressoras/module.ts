import { defineModule } from "../../core/registry/module";
import { CorrecaoAutomaticaPage } from "./pages/CorrecaoAutomaticaPage";
import { CorrecoesAvancadasPage } from "./pages/CorrecoesAvancadasPage";
import { ImpressorasDiagnosticoPage } from "./pages/ImpressorasDiagnosticoPage";

/** D — Impressoras. As três telas compartilham a varredura e a impressora selecionada (ver pages/shared.tsx). */
export default defineModule({
  id: "impressoras",
  key: "D",
  label: "Impressoras",
  subtitle: "Diagnóstico e correção de impressoras de rede e USB",
  icon: "printer",
  features: [
    { id: "impressoras-diagnostico", code: "D1", title: "Diagnóstico e Ações", description: "Status, fila, rede (ping e portas) e correções rápidas.", icon: "printer", risk: "escrita", status: "disponivel", tags: ["admin", "offline"] },
    { id: "impressoras-automatica", code: "D2", title: "Correção Automática", description: "Spooler, fila, modo offline e rede em sequência, com resumo.", icon: "rocket", risk: "escrita", status: "disponivel", tags: ["admin", "offline"] },
    { id: "impressoras-avancadas", code: "D3", title: "Correções Avançadas", description: "Reinstalar, porta/IP, drivers órfãos e erros 0x11b, 0x709, 0xbcb.", icon: "wrench", risk: "critico", status: "disponivel", tags: ["admin"] },
  ],
  pages: {
    "impressoras-diagnostico": ImpressorasDiagnosticoPage,
    "impressoras-automatica": CorrecaoAutomaticaPage,
    "impressoras-avancadas": CorrecoesAvancadasPage,
  },
});
