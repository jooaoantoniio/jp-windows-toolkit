import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Toast, type ToastMessage } from "./components/common/Toast";
import { LogConsole, type StatusItem } from "./components/console/LogConsole";
import { AppShell } from "./components/layout/AppShell";
import { Sidebar } from "./components/layout/Sidebar";
import { TopBar } from "./components/layout/TopBar";
import { SECTIONS } from "./data/sections";
import { FEATURE_PAGES } from "./features";
import { isTextEntry } from "./lib/dom";
import { detectRuntime, pingBackend } from "./lib/runtime";
import { getSystemDrive } from "./lib/systemDrive";
import { useLog, useLogEntries } from "./logging/LogProvider";
import type { Feature, SectionId } from "./types";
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
  const logger = useLog();
  const entries = useLogEntries();
  const runtime = useMemo(detectRuntime, []);
  const booted = useRef(false);
  const toastId = useRef(0);

  const activeSection = SECTIONS.find((s) => s.id === activeId) ?? SECTIONS[0];
  const openFeature = activeSection.features.find((f) => f.id === openFeatureId) ?? null;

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
    (feature: Feature) => {
      const label = `[${feature.code}] ${feature.title.toUpperCase()}`;
      if (FEATURE_PAGES[feature.id]) {
        // Sem etiqueta: DEMONSTRAÇÃO é reservada para dados fictícios.
        logger.info(
          feature.status === "disponivel"
            ? `Cartão ${label} clicado: tela aberta.`
            : `Cartão ${label} clicado: tela aberta (somente interface: nenhuma ação é executada).`,
        );
        setOpenFeatureId(feature.id);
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

  // Nesta fase o botão é apenas visual: nenhum comando é enviado ao Windows.
  const handleRestart = useCallback(() => {
    logger.warning("Botão REINICIAR PC clicado: função apenas visual nesta versão, nenhum comando foi enviado.", {
      tag: "indisponivel",
    });
    showToast({
      title: "Reiniciar PC",
      message: "A reinicialização ainda não está disponível nesta versão.",
      icon: "power",
    });
  }, [logger, showToast]);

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
    <AppShell
      consoleCollapsed={consoleCollapsed}
      sidebar={
        <Sidebar
          sections={SECTIONS}
          activeId={activeId}
          runtime={runtime}
          version={APP_VERSION}
          onSelect={(id) => selectSection(id, "menu")}
          onRestartClick={handleRestart}
        />
      }
      topbar={<TopBar section={activeSection} feature={openFeature} />}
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
      overlay={<Toast toast={toast} onClose={closeToast} />}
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
        <SectionView key={activeSection.id} section={activeSection} onActivate={handleFeature} />
      )}
    </AppShell>
  );
}
