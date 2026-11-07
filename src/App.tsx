import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "./components/common/ConfirmDialog";
import { Toast, type ToastMessage } from "./components/common/Toast";
import { LogConsole, type StatusItem } from "./components/console/LogConsole";
import { AppShell } from "./components/layout/AppShell";
import { Sidebar } from "./components/layout/Sidebar";
import { TopBar } from "./components/layout/TopBar";
import { useOnline } from "./lib/online";
import { privilegeState } from "./summary/privilege";
import { ChecklistPanel } from "./checklist/ChecklistPanel";
import { SECTIONS } from "./data/sections";
import { findFeature, resolveFeature } from "./data/shortcuts";
import { MachineSummaryBar } from "./summary/MachineSummaryBar";
import { SummaryContext } from "./summary/SummaryContext";
import { useMachineSummary } from "./summary/useMachineSummary";
import { FEATURE_PAGES } from "./features";
import { isTextEntry } from "./lib/dom";
import { detectRuntime, pingBackend } from "./lib/runtime";
import { cancelRestart, restartPc } from "./power/api";
import { getSystemDrive } from "./lib/systemDrive";
import { useLog, useLogEntries } from "./logging/LogProvider";
import type { Feature, Section, SectionId } from "./types";
import { FeatureView } from "./views/FeatureView";
import { SectionView } from "./views/SectionView";

const APP_VERSION = "0.1.0";

/** Como o usuário chegou a um painel (aparece no log). */
type NavOrigin = "menu" | "atalho";

export default function App() {
  const [activeId, setActiveId] = useState<SectionId>("formatacao");
  const [openFeatureId, setOpenFeatureId] = useState<string | null>(null);
  // O console sempre inicia recolhido; o técnico o expande quando quiser.
  const [consoleCollapsed, setConsoleCollapsed] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [restartAt, setRestartAt] = useState<number | null>(null);
  const [restartLeft, setRestartLeft] = useState<number | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const logger = useLog();
  const entries = useLogEntries();
  const runtime = useMemo(detectRuntime, []);
  const summary = useMachineSummary();
  const online = useOnline();
  const booted = useRef(false);
  const toastId = useRef(0);

  const activeSection = SECTIONS.find((s) => s.id === activeId) ?? SECTIONS[0];
  // Atalhos (cartões com `opens`) abrem a ferramenta de origem; o botão Voltar continua no módulo atual.
  const openCard = activeSection.features.find((f) => f.id === openFeatureId) ?? null;
  const openFeature = openCard ? resolveFeature(SECTIONS, openCard) : null;

  const showToast = useCallback((t: Omit<ToastMessage, "id">) => {
    setToast({ ...t, id: ++toastId.current });
  }, []);
  const closeToast = useCallback(() => setToast(null), []);

  // Mensagens de inicialização (o ref evita duplicar no StrictMode).
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;

    logger.success(`Interface JP Windows Toolkit v${APP_VERSION} carregada.`);
    if (runtime === "browser") {
      logger.warning("Executando no navegador: sem acesso ao backend, nenhuma função do sistema está ativa.", {
        tag: "demo",
      });
      return;
    }
    pingBackend()
      .then((reply) => reply && logger.success(`Comunicação com o backend estabelecida (${reply}).`, { source: "backend" }))
      .catch((err) => logger.error(`Falha ao contatar o backend: ${String(err)}`, { source: "backend" }));
    void getSystemDrive().then((s) =>
      s.status === "known"
        ? logger.info(`Unidade do Windows identificada: ${s.drive} (${s.windowsDir}).`, { source: "backend" })
        : logger.warning(`Unidade do Windows não identificada: ${s.reason}`, { source: "backend" }),
    );
  }, [logger, runtime]);

  const selectSection = useCallback(
    (id: SectionId, origin: NavOrigin) => {
      const section = SECTIONS.find((s) => s.id === id);
      if (!section) return;
      const label = `[${section.key}] ${section.label.toUpperCase()}`;
      const via = origin === "menu" ? "Menu" : `Atalho de teclado "${section.key}"`;

      if (id === activeId && !openFeatureId) {
        logger.info(`${via}: ${label} (painel já aberto).`);
        return;
      }
      logger.info(`${via}: painel ${label} aberto.`);
      setActiveId(id);
      setOpenFeatureId(null);
    },
    [activeId, openFeatureId, logger],
  );

  const closeFeature = useCallback(() => {
    if (!openFeature) return;
    logger.info(`[${openFeature.code}] Tela fechada; retorno ao painel ${activeSection.label.toUpperCase()}.`);
    setOpenFeatureId(null);
  }, [openFeature, activeSection, logger]);

  // Atalhos de teclado A/B/C/D para trocar de painel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      // Não interfere quando o usuário estiver digitando em um campo.
      if (isTextEntry(e.target as HTMLInputElement | null)) return;
      const section = SECTIONS.find((s) => s.key.toLowerCase() === e.key.toLowerCase());
      if (section) selectSection(section.id, "atalho");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectSection]);

  const handleFeature = useCallback(
    (card: Feature) => {
      const feature = resolveFeature(SECTIONS, card);
      const label = `[${feature.code}] ${feature.title.toUpperCase()}`;
      if (FEATURE_PAGES[feature.id]) {
        // Sem etiqueta: DEMONSTRAÇÃO é reservada para dados fictícios.
        logger.info(
          feature.status === "disponivel"
            ? `Cartão ${label} clicado: tela aberta.`
            : `Cartão ${label} clicado: tela aberta (somente interface: nenhuma ação é executada).`,
        );
        setOpenFeatureId(card.id);
        return;
      }
      if (feature.status === "planejado") {
        logger.warning(`Cartão ${label} clicado: função em desenvolvimento, nenhuma ação foi executada.`, {
          tag: "indisponivel",
        });
        showToast({
          title: feature.title,
          message: "Esta função está em desenvolvimento e ainda não está disponível.",
          icon: feature.icon,
        });
        return;
      }
      // Funções reais registrarão seus próprios eventos (início, progresso, resultado).
      logger.info(`Cartão ${label} clicado.`);
    },
    [logger, showToast],
  );

  // Busca (Ctrl+K): vai para o módulo da ferramenta escolhida e abre a tela dela.
  const pickTool = useCallback(
    (section: Section, feature: Feature) => {
      logger.info(`Busca: [${feature.code}] ${feature.title.toUpperCase()} (painel ${section.label.toUpperCase()}).`);
      setActiveId(section.id);
      handleFeature(feature);
    },
    [logger, handleFeature],
  );

  // Checklist: abre a ferramenta pelo id do cartão (troca de módulo quando ela está em outra aba).
  const openToolById = useCallback(
    (id: string) => {
      const hit = findFeature(SECTIONS, id);
      if (!hit) return;
      setActiveId(hit.section.id);
      handleFeature(hit.feature);
    },
    [handleFeature],
  );

  // Reiniciar PC: confirma, agenda o reinício com prazo (30 s, sem forçar os programas) e permite cancelar.
  const handleRestart = useCallback(async () => {
    if (restartAt !== null) {
      const r = await cancelRestart();
      if (r.status === "ok") {
        setRestartAt(null);
        showToast({ title: "Reiniciar PC", message: "Reinício cancelado.", icon: "power" });
      } else if (r.status === "error") {
        if (r.code === "NOTHING_TO_CANCEL") setRestartAt(null);
        logger.error(r.message);
        showToast({ title: "Reiniciar PC", message: r.message, icon: "alert" });
      }
      return;
    }
    if (runtime !== "tauri") {
      logger.warning("Reiniciar PC: disponível apenas no aplicativo desktop.", { tag: "indisponivel" });
      showToast({ title: "Reiniciar PC", message: "Disponível apenas no aplicativo desktop.", icon: "power" });
      return;
    }
    setConfirmRestart(true);
  }, [restartAt, runtime, logger, showToast]);

  const confirmAndRestart = useCallback(async () => {
    setConfirmRestart(false);
    const r = await restartPc();
    if (r.status === "ok") {
      setRestartAt(Date.now() + r.seconds * 1000);
      logger.warning(`Reinício do computador agendado para daqui a ${r.seconds} segundos. Use "Cancelar reinício" para desfazer.`);
      showToast({ title: "Reiniciar PC", message: `O computador reinicia em ${r.seconds} segundos. Clique em "Cancelar reinício" para desfazer.`, icon: "power" });
    } else if (r.status === "error") {
      logger.error(r.message);
      showToast({ title: "Reiniciar PC", message: r.message, icon: "alert" });
    } else {
      logger.warning(`Reiniciar PC: ${r.message}`, { tag: "indisponivel" });
    }
  }, [logger, showToast]);

  // Contagem regressiva do reinício agendado (some alguns segundos depois do prazo).
  useEffect(() => {
    if (restartAt === null) {
      setRestartLeft(null);
      return;
    }
    const tick = () => {
      const ms = restartAt - Date.now();
      setRestartLeft(Math.max(0, Math.ceil(ms / 1000)));
      if (ms < -5000) setRestartAt(null);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [restartAt]);

  const toggleConsole = useCallback(() => setConsoleCollapsed((c) => !c), []);

  const handleCopy = useCallback(
    (count: number, ok: boolean) => {
      if (ok) logger.info(`${count} evento${count === 1 ? "" : "s"} copiado${count === 1 ? "" : "s"} para a área de transferência.`);
      else logger.error("Não foi possível copiar os eventos para a área de transferência.");
    },
    [logger],
  );

  const status: StatusItem[] = [
    { label: "ESTADO", value: "PRONTO", tone: "ok" },
    { label: "PAINEL", value: activeSection.label.toUpperCase() },
    ...(openFeature ? [{ label: "TELA", value: `${openFeature.code} ${openFeature.title.toUpperCase()}` }] : []),
    runtime === "tauri"
      ? { label: "AMBIENTE", value: "DESKTOP", tone: "ok" }
      : { label: "AMBIENTE", value: "NAVEGADOR (DEMO)", tone: "warn" },
  ];

  return (
    <SummaryContext.Provider value={summary}>
    <AppShell
      consoleCollapsed={consoleCollapsed}
      sidebar={
        <Sidebar
          sections={SECTIONS}
          activeId={activeId}
          privilege={privilegeState(summary.sources.snapshot)}
          online={online}
          version={APP_VERSION}
          onSelect={(id) => selectSection(id, "menu")}
          onRestartClick={() => void handleRestart()}
          restartSeconds={restartLeft}
        />
      }
      topbar={<TopBar section={activeSection} feature={openFeature} sections={SECTIONS} onPickTool={pickTool} />}
      summary={<MachineSummaryBar sources={summary.sources} onReload={summary.reload} />}
      console={
        <LogConsole
          entries={entries}
          status={status}
          collapsed={consoleCollapsed}
          onToggle={toggleConsole}
          onClear={logger.clear}
          onCopy={handleCopy}
        />
      }
      overlay={
        <>
          <Toast toast={toast} onClose={closeToast} />
          <ConfirmDialog
            open={confirmRestart}
            danger
            icon="power"
            title="Reiniciar o computador?"
            message={'O Windows vai reiniciar em 30 segundos. Salve o trabalho e feche os programas: o app não força o fechamento deles. Durante esse prazo você pode clicar em "Cancelar reinício".'}
            confirmLabel="Reiniciar"
            onConfirm={() => void confirmAndRestart()}
            onCancel={() => setConfirmRestart(false)}
          />
        </>
      }
    >
      {openFeature ? (
        <FeatureView
          key={openFeature.id}
          section={activeSection}
          feature={openFeature}
          runtime={runtime}
          onBack={closeFeature}
        />
      ) : (
        <SectionView
          key={activeSection.id}
          section={activeSection}
          onActivate={handleFeature}
          aside={activeSection.id === "formatacao" ? <ChecklistPanel onOpenTool={openToolById} /> : undefined}
        />
      )}
    </AppShell>
    </SummaryContext.Provider>
  );
}
