import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { DestinationField } from "../../../core/components/feature/DestinationField";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { pickBackupFolder } from "../../../core/services/drivers/api";
import { formatBytes } from "../../../core/lib/format";
import { markChecklistDone } from "../../../core/checklist/store";
import { useSessionState, writeSessionState } from "../../../core/lib/sessionState";
import { knownDrive, useSystemDrive } from "../../../core/lib/systemDrive";
import { validateDestinationPath } from "../../../core/lib/validation/destinationPath";
import { useLog } from "../../../core/logging/LogProvider";
import { useOperation } from "../../../core/operations/useOperation";
import { cancelUserBackup, checkUserBackup, exportUserBackup, openUserBackupFolder, scanBrowserBookmarks, scanUserFolders } from "../userbackup/api";
import { browserTotals, requiredBytes, selectedBrowsers, selectedTotals, startBlockReason, userBackupOperation } from "../userbackup/backup";
import type { BackupResult, BrowserCopyStatus, BrowserId, BrowserScan, FolderScan, ProfileInfo, UserBackupCheck, UserFolderId } from "../userbackup/types";
import { BROWSER_IDS } from "../userbackup/validate";
import type { BadgeKind } from "../../../core/components/feature/Badge";
import { OperationView } from "../../../core/components/feature/OperationView";
import "../../../core/styles/pages/manutencao.css";
import "../../../core/styles/pages/formatacao.css";

const LAST_KEY = "a5.last";

const FOLDERS: { id: UserFolderId; label: string; path: string; icon: IconName }[] = [
  { id: "desktop", label: "Área de Trabalho", path: "%USERPROFILE%\\Desktop", icon: "desktop" },
  { id: "documents", label: "Documentos", path: "%USERPROFILE%\\Documents", icon: "file" },
  { id: "downloads", label: "Downloads", path: "%USERPROFILE%\\Downloads", icon: "download" },
  { id: "pictures", label: "Imagens", path: "%USERPROFILE%\\Pictures", icon: "image" },
  { id: "videos", label: "Vídeos", path: "%USERPROFILE%\\Videos", icon: "video" },
];

const count = (n: number) => n.toLocaleString("pt-BR");

/** "Default (Pessoa 1)" ou só "Default" quando o nome exibido é o da pasta. */
const profileLabel = (p: ProfileInfo) => (p.name && p.name !== p.dir ? `${p.dir} (${p.name})` : p.dir);

const COPY_STATUS: Record<BrowserCopyStatus, { label: string; kind: BadgeKind }> = {
  copied: { label: "Copiado e conferido", kind: "ok" },
  partial: { label: "Copiado em parte", kind: "warn" },
  failed: { label: "Falhou", kind: "error" },
  "no-bookmarks": { label: "Sem favoritos", kind: "neutral" },
  "not-installed": { label: "Não instalado", kind: "neutral" },
};

export function BackupUsuarioPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const systemDrive = knownDrive(useSystemDrive());

  const [selectedIds, setSelectedIds] = useSessionState<UserFolderId[]>("a5.selected", FOLDERS.map((f) => f.id));
  const [browserIds, setBrowserIds] = useSessionState<BrowserId[]>("a1.browsers", [...BROWSER_IDS]);
  const [browserScans, setBrowserScans] = useState<BrowserScan[] | null>(null);
  const [browserScanning, setBrowserScanning] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const browserSeq = useRef(0);
  const [destination, setDestination] = useSessionState("a5.destination", "");
  const [last, setLast] = useSessionState<BackupResult | null>(LAST_KEY, null);
  const [scans, setScans] = useState<FolderScan[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [check, setCheck] = useState<UserBackupCheck | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [picking, setPicking] = useState(false);
  const scanSeq = useRef(0);
  const checkSeq = useRef(0);

  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allSelected = selected.size === FOLDERS.length;
  const textValid = useMemo(
    () => destination.trim() !== "" && validateDestinationPath(destination, { systemDrive }).valid,
    [destination, systemDrive],
  );
  const scanOf = (id: UserFolderId) => scans?.find((s) => s.id === id) ?? null;

  const toggle = (id: UserFolderId) => setSelectedIds(selected.has(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  const browserSelected = useMemo(() => new Set(browserIds), [browserIds]);
  const toggleBrowser = (id: BrowserId) => setBrowserIds(browserSelected.has(id) ? browserIds.filter((x) => x !== id) : [...browserIds, id]);
  // Só entram no backup os navegadores marcados que têm favoritos.
  const browsersToCopy = useMemo(() => selectedBrowsers(browserScans, browserSelected).map((b) => b.id), [browserScans, browserSelected]);
  const browsersFound = (browserScans ?? []).filter((b) => b.status === "found");
  const allBrowsersSelected = browsersFound.length > 0 && browsersFound.every((b) => browserSelected.has(b.id));

  /** Leitura do tamanho das pastas (somente leitura). Respostas antigas são descartadas. */
  const runScan = useCallback(async () => {
    const id = ++scanSeq.current;
    setScanning(true);
    const r = await scanUserFolders();
    if (id !== scanSeq.current) return;
    setScanning(false);
    if (r.status === "ok") {
      setScans(r.folders);
      setScanError(null);
    } else {
      setScans(null);
      setScanError(r.message);
      if (r.status === "error") logger.error(`${prefix} Falha ao ler as pastas do usuário: ${r.message}`, { operation: feature.id });
    }
  }, [logger, prefix, feature.id]);

  useEffect(() => {
    if (desktop) void runScan();
  }, [desktop, runScan]);

  /** Navegadores, perfis e favoritos (somente leitura). Informa no console o que foi e o que não foi encontrado. */
  const runBrowserScan = useCallback(async () => {
    const id = ++browserSeq.current;
    setBrowserScanning(true);
    const r = await scanBrowserBookmarks();
    if (id !== browserSeq.current) return;
    setBrowserScanning(false);
    if (r.status !== "ok") {
      setBrowserScans(null);
      setBrowserError(r.message);
      if (r.status === "error") logger.error(`${prefix} Falha ao procurar os favoritos dos navegadores: ${r.message}`, { operation: feature.id });
      return;
    }
    setBrowserScans(r.browsers);
    setBrowserError(null);
    const by = (s: BrowserScan["status"]) => r.browsers.filter((b) => b.status === s);
    const found = by("found").map((b) => `${b.label} (${b.profiles.length} perfil(is))`);
    const parts = [found.length ? `com favoritos: ${found.join(", ")}` : "nenhum navegador com favoritos"];
    if (by("no-bookmarks").length) parts.push(`sem favoritos: ${by("no-bookmarks").map((b) => b.label).join(", ")}`);
    if (by("not-installed").length) parts.push(`não instalados: ${by("not-installed").map((b) => b.label).join(", ")}`);
    logger.info(`${prefix} Navegadores — ${parts.join("; ")}.`, { operation: feature.id });
  }, [logger, prefix, feature.id]);

  useEffect(() => {
    if (desktop) void runBrowserScan();
  }, [desktop, runBrowserScan]);

  /** Verificação do destino no backend (somente leitura). */
  const runCheck = useCallback(async () => {
    const id = ++checkSeq.current;
    setChecking(true);
    const r = await checkUserBackup(textValid ? destination.trim() : null, selectedIds);
    if (id !== checkSeq.current) return;
    setChecking(false);
    if (r.status === "ok") {
      setCheck(r.check);
      setCheckError(null);
    } else {
      setCheck(null);
      setCheckError(r.message);
      if (r.status === "error") logger.error(`${prefix} Falha na verificação do backup: ${r.message}`, { operation: feature.id });
    }
  }, [destination, textValid, selectedIds, logger, prefix, feature.id]);

  useEffect(() => {
    if (!desktop) return;
    const t = window.setTimeout(() => void runCheck(), 400);
    return () => window.clearTimeout(t);
  }, [desktop, runCheck]);

  const definition = useMemo(
    () =>
      userBackupOperation(destination, selectedIds, browsersToCopy, exportUserBackup, cancelUserBackup, (r) => {
        // Gravado direto na sessão: vale mesmo se a tela tiver sido fechada durante a cópia.
        writeSessionState(LAST_KEY, r);
        setLast(r);
        // Checklist: só conta como concluído quando nenhum arquivo falhou.
        if (r.failed === 0) markChecklistDone("backup-usuario");
      }),
    [destination, selectedIds, browsersToCopy, setLast],
  );
  const op = useOperation(definition);
  const status = op.state.status;
  const running = status === "running" || status === "cancelling";
  // Falha na leitura dos navegadores não bloqueia o backup das pastas (só os favoritos ficam de fora).
  const blockReason = startBlockReason(scans, selected, check, destination, textValid, { scans: browserError ? [] : browserScans, selected: browserSelected });

  // Ao terminar, lê tudo de novo (o espaço livre e o conteúdo das pastas mudaram).
  const refreshRef = useRef({ runCheck, runScan, runBrowserScan });
  refreshRef.current = { runCheck, runScan, runBrowserScan };
  useEffect(() => {
    if (status === "succeeded" || status === "failed" || status === "cancelled") {
      void refreshRef.current.runCheck();
      void refreshRef.current.runScan();
      void refreshRef.current.runBrowserScan();
    }
  }, [status]);

  const pick = async () => {
    setPicking(true);
    const r = await pickBackupFolder();
    setPicking(false);
    if (r.status === "selected") {
      setDestination(r.path);
      logger.info(`${prefix} Pasta de destino escolhida: ${r.path}`, { operation: feature.id });
    } else if (r.status === "error") {
      logger.error(`${prefix} Seletor de pastas: ${r.message}`, { operation: feature.id });
    } else if (r.status === "unavailable") {
      logger.warning(`${prefix} Seletor de pastas: ${r.message}`, { tag: "indisponivel" });
    }
  };

  const openFolder = async () => {
    const r = await openUserBackupFolder();
    if (r.ok) logger.info(`${prefix} Pasta do backup aberta no Explorador: ${r.path}`, { operation: feature.id });
    else logger.error(`${prefix} Não foi possível abrir a pasta do backup: ${r.message}`, { operation: feature.id });
  };

  const folderTotals = scans ? selectedTotals(scans, selected) : null;
  const fav = browserTotals(browserScans, browserSelected);
  const totals = folderTotals ? { files: folderTotals.files + fav.files, bytes: folderTotals.bytes + fav.bytes } : null;
  const dest = check?.destination ?? null;
  const need = totals ? requiredBytes(totals.bytes) : null;
  const enough = dest?.status === "ok" && dest.freeBytes !== null && need !== null ? dest.freeBytes >= need : null;

  return (
    <div className="stack">
      <Panel
        title="1. Pastas do usuário"
        icon="user"
        badge={!desktop ? <Badge kind="pending">Apenas no desktop</Badge> : scanning ? <Badge kind="pending">Calculando…</Badge> : undefined}
        actions={
          <>
            {desktop && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void runScan()} disabled={scanning || running}>
                <Icon name="refresh" size={13} />
                {scanning ? "Calculando…" : "Recalcular"}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSelectedIds(allSelected ? [] : FOLDERS.map((f) => f.id))}
              disabled={running}
            >
              {allSelected ? "Desmarcar todas" : "Marcar todas"}
            </button>
          </>
        }
      >
        <div className="stack">
          <ul className="folder-list">
            {FOLDERS.map((folder) => {
              const checked = selected.has(folder.id);
              const scan = scanOf(folder.id);
              return (
                <li key={folder.id}>
                  <label className={`folder-item${checked ? " is-checked" : ""}`}>
                    <input type="checkbox" className="checkbox" checked={checked} onChange={() => toggle(folder.id)} disabled={running} />
                    <span className="folder-item__icon">
                      <Icon name={folder.icon} size={17} />
                    </span>
                    <span className="folder-item__text">
                      <span className="folder-item__label">{folder.label}</span>
                      <span className="folder-item__path mono">{scan?.path ?? folder.path}</span>
                    </span>
                    <span className="folder-item__size" title={scan && scan.links > 0 ? `${scan.links} link(s)/junção(ões) não serão copiados` : undefined}>
                      {!desktop
                        ? "não calculado"
                        : scan
                          ? scan.exists
                            ? `${formatBytes(scan.bytes)} · ${count(scan.files)} arquivo(s)`
                            : "pasta não existe"
                          : scanning
                            ? "calculando…"
                            : "não calculado"}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {scanError && desktop && (
            <Notice variant="warn" title="Não foi possível ler as pastas do usuário.">
              {scanError}
            </Notice>
          )}
        </div>
      </Panel>

      <Panel
        title="Favoritos dos navegadores"
        icon="star"
        badge={!desktop ? <Badge kind="pending">Apenas no desktop</Badge> : browserScanning ? <Badge kind="pending">Procurando…</Badge> : undefined}
        actions={
          <>
            {desktop && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void runBrowserScan()} disabled={browserScanning || running}>
                <Icon name="refresh" size={13} />
                {browserScanning ? "Procurando…" : "Procurar de novo"}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setBrowserIds(allBrowsersSelected ? browserIds.filter((id) => !browsersFound.some((b) => b.id === id)) : [...new Set([...browserIds, ...browsersFound.map((b) => b.id)])])}
              disabled={running || browsersFound.length === 0}
            >
              {allBrowsersSelected ? "Desmarcar todos" : "Marcar todos"}
            </button>
          </>
        }
      >
        <div className="stack">
          <p className="text-dim text-small" style={{ margin: 0 }}>
            Copia só os arquivos de favoritos de cada perfil (Chrome, Edge, Brave, Vivaldi e Opera: Bookmarks; Firefox: places.sqlite,
            favicons.sqlite e as cópias automáticas) para <span className="mono">Favoritos_Navegadores\&lt;navegador&gt;\&lt;perfil&gt;</span>,
            com um LEIA-ME de como restaurar. Senhas, cookies e caches não são copiados.
          </p>
          {!browserScans ? (
            <p className="text-dim text-small" style={{ margin: 0 }}>
              {desktop ? (browserScanning ? "Procurando navegadores e perfis…" : "Navegadores não verificados.") : "A busca pelos navegadores só funciona no aplicativo desktop."}
            </p>
          ) : (
            <ul className="cleanup-list">
              {browserScans.map((b) => {
                const usable = b.status === "found";
                return (
                  <li key={b.id}>
                    <label className="cleanup-item">
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={usable && browserSelected.has(b.id)}
                        onChange={() => toggleBrowser(b.id)}
                        disabled={!usable || running}
                        aria-label={`Incluir os favoritos do ${b.label}`}
                      />
                      <span className="cleanup-item__text">
                        <span className="cleanup-item__label">
                          {b.label}{" "}
                          {b.status === "not-installed" && <Badge kind="neutral">Não instalado</Badge>}
                          {b.status === "no-bookmarks" && <Badge kind="neutral">Sem favoritos</Badge>}
                        </span>
                        {usable && (
                          <span className="cleanup-item__path">
                            {b.profiles.length} perfil(is): {b.profiles.map(profileLabel).join(", ")}
                            {b.emptyProfiles > 0 ? ` · ${b.emptyProfiles} sem favoritos` : ""}
                          </span>
                        )}
                        {b.path && <span className="cleanup-item__path mono">{b.path}</span>}
                      </span>
                      <span className="cleanup-item__size">{usable ? `${formatBytes(b.bytes)} · ${count(b.files)} arquivo(s)` : "—"}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          {browsersFound.length > 0 && (
            <Notice variant="info" title="Feche os navegadores antes de iniciar.">
              Com o navegador aberto, os favoritos mais recentes podem ainda não estar gravados no arquivo, e o Firefox pode impedir a cópia.
            </Notice>
          )}
          {browserError && desktop && (
            <Notice variant="warn" title="Não foi possível procurar os navegadores.">
              {browserError}
            </Notice>
          )}
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="2. Destino" icon="folder">
          <DestinationField
            value={destination}
            onChange={setDestination}
            onPick={desktop ? () => void pick() : undefined}
            picking={picking}
            hint={desktop ? "A pasta, o espaço livre e as permissões são conferidos pelo app antes da cópia." : undefined}
          />
          {dest?.onSystemDrive && (
            <Notice variant="warn" title="Destino na unidade do Windows.">
              O backup será perdido se esta unidade for formatada. Use um pendrive ou disco externo.
            </Notice>
          )}
        </Panel>

        <Panel
          title="Verificação e espaço"
          icon="gauge"
          badge={totals ? undefined : <Badge kind="pending">Não calculada</Badge>}
        >
          <dl className="kv">
            <dt>Pastas</dt>
            <dd>
              {selected.size} de {FOLDERS.length} selecionadas
            </dd>
            <dt>Favoritos</dt>
            <dd>
              {fav.browsers > 0 ? `${fav.browsers} navegador(es), ${formatBytes(fav.bytes)}` : <span className="text-dim">Nenhum navegador</span>}
            </dd>
            <dt>Tamanho total</dt>
            <dd>
              {totals ? `${formatBytes(totals.bytes)} em ${count(totals.files)} arquivo(s)` : <span className="text-dim">{desktop ? "Calculando…" : "Disponível apenas no aplicativo desktop"}</span>}
            </dd>
            <dt>Destino</dt>
            <dd>
              {!destination.trim() ? (
                <span className="text-dim">Não definido</span>
              ) : !textValid ? (
                <Badge kind="warn">Caminho inválido</Badge>
              ) : !dest ? (
                <span className="text-dim">{checking ? "Verificando…" : desktop ? "Não verificado" : "Disponível apenas no aplicativo desktop"}</span>
              ) : dest.status === "ok" ? (
                <Badge kind="ok">Pasta existente</Badge>
              ) : (
                <>
                  <Badge kind="error">Recusado</Badge> {dest.detail}
                </>
              )}
            </dd>
            <dt>Livre no destino</dt>
            <dd>{dest?.freeBytes != null ? `${formatBytes(dest.freeBytes)} de ${formatBytes(dest.totalBytes ?? 0)}` : <span className="text-dim">—</span>}</dd>
            <dt>Necessário</dt>
            <dd>
              {need !== null ? `cerca de ${formatBytes(need)} (com folga)` : <span className="text-dim">Não estimado</span>}{" "}
              {enough === true && <Badge kind="ok">Suficiente</Badge>}
              {enough === false && <Badge kind="error">Insuficiente</Badge>}
            </dd>
            <dt>Subpasta</dt>
            <dd>Usuario_&lt;computador&gt;_&lt;data e hora&gt; (sempre nova: backups anteriores nunca são substituídos)</dd>
          </dl>
          {checkError && desktop && (
            <Notice variant="warn" title="Não foi possível concluir a verificação.">
              {checkError}
            </Notice>
          )}
        </Panel>
      </div>

      <Panel title="3. Cópia" icon="download" badge={desktop ? undefined : <Badge kind="pending">Apenas no desktop</Badge>}>
        <div className="stack">
          <OperationView
            state={op.state}
            available={op.available}
            canCancel={op.canCancel}
            cancelPolicy={definition.cancelPolicy}
            onStart={op.start}
            onCancel={op.cancel}
            onReset={op.reset}
            startLabel="Iniciar backup"
            startDisabledReason={desktop ? blockReason : "disponível apenas no aplicativo desktop."}
          />
          {running && (
            <p className="text-dim text-small" style={{ margin: 0 }}>
              A cópia pode levar bastante tempo conforme o tamanho das pastas. Ao cancelar, o app para no próximo arquivo e
              mantém o que já foi copiado; nada é apagado dos originais.
            </p>
          )}
        </div>
      </Panel>

      {last && (
        <Panel
          title="Último backup"
          icon={last.failed > 0 ? "alert" : "checkCircle"}
          badge={last.failed > 0 ? <Badge kind="warn">Concluído com falhas</Badge> : <Badge kind="real">Conferido</Badge>}
        >
          <div className="stack">
            <dl className="kv">
              <dt>Salvo em</dt>
              <dd className="mono">{last.folder}</dd>
              <dt>Copiado</dt>
              <dd>
                {count(last.files)} arquivo(s), {formatBytes(last.bytes)}
              </dd>
              {last.folders.map((f) => (
                <FolderLine key={f.id} label={f.label} files={f.files} bytes={f.bytes} />
              ))}
              {(last.browsers ?? []).map((b) => (
                <BrowserLine key={b.id} result={b} />
              ))}
              <dt>Duração</dt>
              <dd>{Math.max(1, Math.round(last.durationMs / 1000))} s</dd>
              {last.skippedLinks > 0 && (
                <>
                  <dt>Links ignorados</dt>
                  <dd>{count(last.skippedLinks)} (links e junções não são copiados)</dd>
                </>
              )}
              {last.missing.length > 0 && (
                <>
                  <dt>Pastas inexistentes</dt>
                  <dd>{last.missing.join(", ")}</dd>
                </>
              )}
            </dl>
            {last.failed > 0 && (
              <Notice variant="warn" title={`${count(last.failed)} arquivo(s) NÃO foram copiados.`}>
                Arquivos em uso, sem permissão ou alterados durante a cópia. Copie-os manualmente antes de formatar.
                <ul className="doc-steps">
                  {last.failures.map((f) => (
                    <li key={f} className="mono">
                      {f}
                    </li>
                  ))}
                </ul>
                {last.failed > last.failures.length && <p style={{ margin: 0 }}>Há mais falhas do que as listadas acima ({last.failed} no total).</p>}
              </Notice>
            )}
            <div className="toolbar">
              <span className="toolbar__spacer" />
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void openFolder()} disabled={!desktop}>
                <Icon name="folder" size={13} />
                Abrir pasta
              </button>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}

function FolderLine({ label, files, bytes }: { label: string; files: number; bytes: number }) {
  return (
    <>
      <dt className="text-dim">— {label}</dt>
      <dd>
        {count(files)} arquivo(s), {formatBytes(bytes)}
      </dd>
    </>
  );
}

function BrowserLine({ result }: { result: BackupResult["browsers"][number] }) {
  const s = COPY_STATUS[result.status];
  return (
    <>
      <dt className="text-dim">— Favoritos {result.label}</dt>
      <dd>
        <Badge kind={s.kind}>{s.label}</Badge>{" "}
        {result.files > 0 && `${count(result.files)} arquivo(s), ${formatBytes(result.bytes)} · ${result.profiles.map(profileLabel).join(", ")}`}
        {result.detail && <div className="text-dim text-small">{result.detail}</div>}
      </dd>
    </>
  );
}
