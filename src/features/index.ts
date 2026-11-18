import type { ComponentType } from "react";
import { BackupDriversPage } from "./formatacao/BackupDriversPage";
import { BackupUsuarioPage } from "./formatacao/BackupUsuarioPage";
import { BaixarIsosPage } from "./formatacao/BaixarIsosPage";
import { PendriveVirtualPage } from "./formatacao/PendriveVirtualPage";
import { RemoverBootPage } from "./formatacao/RemoverBootPage";
import { SaudeHdPage } from "./formatacao/SaudeHdPage";
import { BitlockerPage } from "./manutencao/BitlockerPage";
import { AnydeskPage } from "./manutencao/AnydeskPage";
import { AtivarWindowsPage } from "./manutencao/AtivarWindowsPage";
import { BuscarDriversPage } from "./manutencao/BuscarDriversPage";
import { LimpezaTurboPage } from "./manutencao/LimpezaTurboPage";
import { DiagnosticoSistemaPage } from "./sistema/DiagnosticoSistemaPage";
import { DispositivosDriversPage } from "./sistema/DispositivosDriversPage";
import { EventosCriticosPage } from "./sistema/EventosCriticosPage";
import { LicencaWindowsPage } from "./sistema/LicencaWindowsPage";
import { ProgramasInstaladosPage } from "./sistema/ProgramasInstaladosPage";
import { RedePage } from "./sistema/RedePage";
import { CorrecaoAutomaticaPage } from "./impressoras/CorrecaoAutomaticaPage";
import { CorrecoesAvancadasPage } from "./impressoras/CorrecoesAvancadasPage";
import { ImpressorasDiagnosticoPage } from "./impressoras/ImpressorasDiagnosticoPage";
import { BateriaInfoPage } from "./uteis/BateriaInfoPage";
import { PackAppsPage } from "./uteis/PackAppsPage";
import { ProgramPage } from "./uteis/ProgramPage";
import { RufusPage } from "./uteis/RufusPage";

/**
 * Registro das telas de função, indexado pelo `id` do cartão (ver data/sections.ts).
 * Para adicionar uma tela: crie o componente e registre-o aqui.
 */
export const FEATURE_PAGES: Partial<Record<string, ComponentType>> = {
  "baixar-isos": BaixarIsosPage,
  "pendrive-virtual": PendriveVirtualPage,
  "remover-boot": RemoverBootPage,
  "backup-drivers": BackupDriversPage,
  "backup-usuario": BackupUsuarioPage,
  "saude-hd": SaudeHdPage,
  diagnostico: DiagnosticoSistemaPage,
  drivers: DispositivosDriversPage,
  programas: ProgramasInstaladosPage,
  licenca: LicencaWindowsPage,
  rede: RedePage,
  eventos: EventosCriticosPage,
  // Manutenção: uma tela própria por função (as especificações ficam em data/maintenanceActions.ts).
  "limpeza-turbo": LimpezaTurboPage,
  bitlocker: BitlockerPage,
  anydesk: AnydeskPage,
  ativacao: AtivarWindowsPage,
  "buscar-drivers": BuscarDriversPage,
  // Úteis: uma tela genérica, alimentada por data/utilityTools.ts e data/appCatalog.ts.
  "pack-apps": PackAppsPage,
  rufus: RufusPage,
  cpuz: ProgramPage,
  hwmonitor: ProgramPage,
  "bateria-info": BateriaInfoPage,
  // Impressoras: três telas que compartilham a varredura e a impressora selecionada (ver impressoras/shared.tsx).
  "impressoras-diagnostico": ImpressorasDiagnosticoPage,
  "impressoras-automatica": CorrecaoAutomaticaPage,
  "impressoras-avancadas": CorrecoesAvancadasPage,
};
