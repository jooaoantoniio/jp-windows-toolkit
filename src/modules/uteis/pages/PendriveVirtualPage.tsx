import { useEffect, useState } from "react";
import { Icon, type IconName } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { EmptyState } from "../../../core/components/feature/EmptyState";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { PendingAction } from "../../../core/components/feature/PendingAction";
import { formatGiB, formatGiBExact } from "../../../core/lib/format";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import { clearIso, listMediaCandidates, selectIso } from "../media/api";
import { trackDevice, trackingMessage } from "../media/identity";
import { confirmationPhrase, isConfirmationValid, selectableDevice, writeEffects } from "../media/review";
import type { IsoInfo, MediaDevice, MediaListing } from "../media/types";
import { CapacityValue, IdValue, isoLogDetails, ReviewSummary } from "./PendriveDisplay";
import "../../../core/styles/pages/formatacao.css";

/** Igual a `MIN_CAPACITY` em `src-tauri/src/media/parse.rs` (conferido pelos testes). Só para exibição. */
const MIN_CAPACITY_BYTES = 7_500_000_000;

const REQUIREMENTS:{ icon: IconName; title: string; detail: string }[] = [
  {
    icon: "usb",
    title: "Pendrive de 8 GB (nominal) ou mais",
    detail: `Mínimo aceito: ${formatGiBExact(MIN_CAPACITY_BYTES)}, e não menor que a ISO. Todo o conteúdo do pendrive será apagado durante a preparação.`,
  },
  { icon: "disk", title: "Imagem ISO oficial", detail: "Obtida pelas páginas oficiais da Microsoft (ver Baixar ISOs)." },
  { icon: "user", title: "Backup do conteúdo do pendrive", detail: "Copie os arquivos importantes antes de continuar." },
  { icon: "settings", title: "Modo de boot do computador de destino", detail: "UEFI usa partição GPT; BIOS/Legado usa MBR." },
  { icon: "shield", title: "Windows 11: TPM 2.0 e Secure Boot", detail: "Verifique a compatibilidade do computador de destino." },
  { icon: "key", title: "Permissão de administrador", detail: "Será solicitada pelo Windows quando a gravação for implementada." },
];

const RISKS = [
  "A gravação apaga TODAS as partições e arquivos do dispositivo escolhido, sem possibilidade de recuperação pelo app.",
  "Escolher o disco errado (ex.: um HD externo com backups) causa perda de dados.",
  "Reconectar o pendrive pode mudar o número do disco e a letra da unidade: atualize a lista e confira o número de série / ID PnP antes de revisar.",
  "Imagens do Windows 11 costumam conter arquivos maiores que 4 GB, o que exige cuidados na formatação (fase de gravação).",
];

type IsoState = { status: "none" } | { status: "selected"; iso: IsoInfo } | { status: "error"; message: string };
type ListState =
  | { status: "never" }
  | { status: "loading" }
  | { status: "ok"; listing: MediaListing; stale: boolean }
  | { status: "error"; message: string };

type TrackingNotice = { level: "info" | "warn"; text: string } | null;

export function PendriveVirtualPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";

  const [iso, setIso] = useSessionState<IsoState>("a2.iso", { status: "none" });
  const [list, setList] = useSessionState<ListState>("a2.list", { status: "never" });
  const [selected, setSelected] = useSessionState<number | null>("a2.selected", null);
  // Resultado da comparação de identidade do último destino escolhido (só informativo).
  const [tracking, setTracking] = useSessionState<TrackingNotice>("a2.tracking", null);
  // A confirmação NÃO é mantida ao sair da tela: precisa ser digitada novamente.
  const [typed, setTyped] = useState("");
  const [pickingIso, setPickingIso] = useState(false);

  // Sincroniza o backend se a interface não tem ISO (ex.: app recarregado). Só na montagem.
  const isoSelectedOnMount = iso.status === "selected";
  useEffect(() => {
    if (!isoSelectedOnMount) void clearIso();
  }, [isoSelectedOnMount]);

  const listing = list.status === "ok" ? list.listing : null;
  const device = selectableDevice(listing, selected);
  const confirmed = isConfirmationValid(typed, device);

  /** Qualquer mudança de ISO invalida a lista (a elegibilidade depende dela) e a seleção. */
  const invalidateSelection = () => {
    if (list.status === "ok") setList({ ...list, stale: true });
    setSelected(null);
    setTracking(null);
    setTyped("");
  };

  const pickIso = async () => {
    setPickingIso(true);
    logger.info(`${prefix} Seletor de arquivos aberto.`);
    const r = await selectIso();
    setPickingIso(false);
    switch (r.status) {
      case "selected":
        setIso({ status: "selected", iso: r.iso });
        invalidateSelection();
        logger.success(
          `${prefix} ISO válida: ${r.iso.fileName} (${isoLogDetails(r.iso)}).`,
        );
        break;
      case "cancelled":
        logger.info(`${prefix} Seleção de ISO cancelada.`);
        break;
      case "error":
        setIso({ status: "error", message: r.message });
        invalidateSelection();
        logger.error(`${prefix} Arquivo recusado: ${r.message}`);
        break;
      case "unavailable":
        logger.warning(`${prefix} Seleção de ISO: ${r.message}`, { tag: "indisponivel" });
        break;
    }
  };

  const removeIso = async () => {
    await clearIso();
    setIso({ status: "none" });
    invalidateSelection();
    logger.info(`${prefix} Seleção de ISO removida.`);
  };

  const refresh = async () => {
    const previous = device; // destino escolhido antes desta leitura (para comparar a identidade)
    setList({ status: "loading" });
    setSelected(null); // a lista nova pode ter outra numeração: nada fica selecionado
    setTracking(null);
    setTyped("");
    const r = await listMediaCandidates();
    if (r.status === "ok") {
      setList({ status: "ok", listing: r.listing, stale: false });
      const n = r.listing.devices.length;
      const cands = r.listing.devices.filter((d) => d.eligible).length;
      logger.info(`${prefix} Dispositivos lidos: ${n} disco(s), ${cands} candidato(s), ${n - cands} bloqueado(s). Nenhum foi selecionado.`);
      if (previous) {
        // Só informa: o destino NUNCA é reescolhido automaticamente.
        const msg = trackingMessage(previous, trackDevice(previous, r.listing));
        setTracking(msg);
        if (msg.level === "warn") logger.warning(`${prefix} ${msg.text}`);
        else logger.info(`${prefix} ${msg.text} Escolha o destino novamente.`);
      }
    } else {
      setList({ status: "error", message: r.message });
      if (r.status === "unavailable") logger.warning(`${prefix} Lista de dispositivos: ${r.message}`, { tag: "indisponivel" });
      else logger.error(`${prefix} Falha ao listar dispositivos: ${r.message}`);
    }
  };

  const choose = (d: MediaDevice) => {
    if (!d.eligible || (list.status === "ok" && list.stale)) return;
    setSelected(d.number);
    setTracking(null);
    setTyped("");
    logger.info(
      `${prefix} Destino escolhido pelo técnico: Disco ${d.number} (${d.model ?? "modelo desconhecido"}, ${formatGiBExact(d.sizeBytes)}, ` +
        `nº de série ${d.serialNumber ?? "não disponível"}, ID PnP ${d.pnpId ?? "não disponível"}).`,
    );
  };

  const onType = (v: string) => {
    const was = confirmed;
    setTyped(v);
    if (!was && isConfirmationValid(v, device)) {
      logger.info(`${prefix} Confirmação digitada para o Disco ${device!.number}. Gravação continua desabilitada nesta fase.`);
    }
  };

  return (
    <div className="stack">
      <Notice variant="warn" title="A preparação de mídia apaga todo o conteúdo do dispositivo.">
        Nesta fase o app apenas identifica a ISO e os dispositivos (somente leitura). Nenhum pendrive é formatado,
        particionado ou gravado, e o botão "Gravar" permanece desabilitado.
      </Notice>

      {/* 1. ISO */}
      <Panel
        title="1. Imagem ISO"
        icon="disk"
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void pickIso()} disabled={pickingIso}>
              <Icon name="folder" size={13} />
              {pickingIso ? "Aguardando seleção…" : iso.status === "selected" ? "Trocar ISO…" : "Selecionar ISO…"}
            </button>
          ) : (
            <PendingAction size="sm" icon="folder" label="Selecionar ISO…" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        {iso.status === "selected" ? (
          <div className="stack">
            <dl className="kv">
              <dt>Arquivo</dt>
              <dd className="mono">{iso.iso.fileName}</dd>
              <dt>Tamanho</dt>
              <dd>{formatGiBExact(iso.iso.sizeBytes)}</dd>
              <dt>Formato</dt>
              <dd>
                <Badge kind="ok">{iso.iso.format}</Badge>
              </dd>
              <dt>Rótulo</dt>
              <dd>{iso.iso.volumeLabel ?? <span className="text-dim">Não informado</span>}</dd>
              <dt>Unidade</dt>
              <dd>{iso.iso.drive ?? <span className="text-dim">Caminho de rede</span>}</dd>
            </dl>
            <div className="toolbar">
              <span className="text-dim text-small">
                Assinatura conferida lendo apenas o cabeçalho do arquivo. A integridade (hash) não é verificada nesta fase.
              </span>
              <span className="toolbar__spacer" />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void removeIso()}>
                Remover seleção
              </button>
            </div>
          </div>
        ) : iso.status === "error" ? (
          <Notice variant="warn" title="Arquivo recusado.">
            {iso.message}
          </Notice>
        ) : (
          <EmptyState icon="disk" title="Nenhuma ISO selecionada">
            {desktop
              ? "Escolha um arquivo .iso no seu computador. Ele é apenas lido; nada é copiado ou alterado."
              : "A seleção de arquivos funciona apenas no aplicativo desktop."}
          </EmptyState>
        )}
      </Panel>

      {/* 2. Dispositivo */}
      <Panel
        title="2. Dispositivo de destino"
        icon="usb"
        badge={list.status === "ok" && list.stale ? <Badge kind="warn">Lista desatualizada</Badge> : undefined}
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh()} disabled={list.status === "loading"}>
              <Icon name="refresh" size={13} />
              {list.status === "loading" ? "Lendo…" : "Atualizar lista"}
            </button>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Atualizar lista" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          <p className="text-dim text-small" style={{ margin: 0 }}>
            Leitura somente de propriedades dos discos (sem abrir dados). Nenhum dispositivo é escolhido automaticamente:
            o destino é sempre escolhido pelo técnico.
          </p>
          {list.status === "ok" && list.stale && (
            <Notice variant="warn" title="A ISO mudou depois da última leitura.">
              Atualize a lista: a elegibilidade depende do disco onde a ISO está.
            </Notice>
          )}
          {tracking && (
            <Notice variant={tracking.level === "warn" ? "warn" : "info"} title="Destino escolhido antes da atualização:">
              {tracking.text} Nenhum dispositivo é reescolhido automaticamente.
            </Notice>
          )}
          {list.status === "error" && (
            <Notice variant="warn" title="Não foi possível listar os dispositivos.">
              {list.message}
            </Notice>
          )}
          {list.status === "ok" ? (
            <ul className="media-list" role="radiogroup" aria-label="Dispositivo de destino">
              {list.listing.devices.map((d) => (
                <DeviceRow
                  key={d.number}
                  device={d}
                  checked={selected === d.number}
                  disabled={!d.eligible || list.stale}
                  onChoose={() => choose(d)}
                />
              ))}
            </ul>
          ) : list.status !== "error" && (
            <EmptyState icon="usb" title={list.status === "loading" ? "Lendo dispositivos…" : "Lista não carregada"}>
              {desktop ? 'Clique em "Atualizar lista" para ler os discos conectados.' : "Disponível apenas no aplicativo desktop."}
            </EmptyState>
          )}
        </div>
      </Panel>

      {/* 3. Revisão */}
      <Panel title="3. Revisão" icon="checkCircle" badge={<Badge kind="pending">Gravação desabilitada</Badge>}>
        {iso.status === "selected" && device ? (
          <div className="stack">
            <ReviewSummary iso={iso.iso} device={device} />
            <Notice variant="warn" title="Efeitos da gravação (quando implementada):">
              <ul>
                {writeEffects(device).map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </Notice>
            <div className="field">
              <label className="field__label" htmlFor="a2-confirm">
                Para confirmar, digite: <strong className="mono">{confirmationPhrase(device)}</strong>
              </label>
              <input
                id="a2-confirm"
                className="input"
                value={typed}
                onChange={(e) => onType(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              {confirmed && <Badge kind="ok">Confirmação registrada</Badge>}
            </div>
            <div className="toolbar">
              <span className="text-dim text-small">
                Mesmo confirmada, a gravação não está disponível: esta fase é apenas de identificação.
              </span>
              <span className="toolbar__spacer" />
              <PendingAction label="Gravar" icon="usb" reason="gravação de mídia não implementada nesta fase (somente identificação)." />
            </div>
          </div>
        ) : (
          <div className="stack">
            <EmptyState icon="checkCircle" title="Revisão indisponível">
              Selecione uma ISO válida e escolha um dispositivo candidato para revisar.
            </EmptyState>
            <div className="toolbar">
              <span className="toolbar__spacer" />
              <PendingAction label="Gravar" icon="usb" reason="gravação de mídia não implementada nesta fase (somente identificação)." />
            </div>
          </div>
        )}
      </Panel>

      <div className="grid-2">
        <Panel title="Requisitos" icon="checkCircle">
          <ul className="req-list">
            {REQUIREMENTS.map((r) => (
              <li key={r.title}>
                <Icon name={r.icon} size={16} />
                <div>
                  <div className="req-list__title">{r.title}</div>
                  <div className="req-list__detail">{r.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Riscos da gravação" icon="alert">
          <ul className="doc-list is-risk">
            {RISKS.map((r) => (
              <li key={r}>
                <Icon name="alertCircle" size={14} />
                {r}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function DeviceRow({ device: d, checked, disabled, onChoose }: { device: MediaDevice; checked: boolean; disabled: boolean; onChoose: () => void }) {
  const used = d.volumes.reduce((s, v) => s + (v.totalBytes - v.freeBytes), 0);
  return (
    <li className={`media-row${d.eligible ? "" : " is-blocked"}${checked ? " is-checked" : ""}`}>
      <label className="media-row__head">
        <input
          type="radio"
          name="a2-device"
          className="media-row__radio"
          checked={checked}
          disabled={disabled}
          onChange={onChoose}
          aria-label={`Disco ${d.number}`}
        />
        <Icon name={d.bus === "USB" ? "usb" : "disk"} size={16} />
        <span className="media-row__title">
          <strong>Disco {d.number}</strong> — {d.model ?? "modelo desconhecido"}
        </span>
        {d.eligible ? <Badge kind="warn">Candidato</Badge> : <Badge kind="error">Bloqueado</Badge>}
        {d.isSystemDisk && <Badge kind="neutral">Sistema</Badge>}
        {d.holdsIso && <Badge kind="neutral">Contém a ISO</Badge>}
      </label>
      <dl className="media-row__facts">
        <dt>Capacidade</dt>
        <dd>
          <CapacityValue bytes={d.sizeBytes} />
        </dd>
        <dt>Barramento</dt>
        <dd>{d.bus ?? "—"}</dd>
        <dt>Mídia removível</dt>
        <dd>{d.removable === null ? "—" : d.removable ? "Sim" : "Não"}</dd>
        <dt>Volumes</dt>
        <dd>
          {d.volumes.length
            ? d.volumes.map((v) => `${v.letter} ${v.label ? `"${v.label}" ` : ""}${v.fileSystem ?? ""}`.trim()).join(" · ")
            : "—"}
          {used > 0 && ` (${formatGiB(used)} em uso)`}
        </dd>
      </dl>
      <dl className="media-row__facts is-ids mono">
        <dt>Nº de série</dt>
        <dd>
          <IdValue value={d.serialNumber} />
        </dd>
        <dt>ID PnP</dt>
        <dd>
          <IdValue value={d.pnpId} />
        </dd>
      </dl>
      {d.reasons.length > 0 && (
        <ul className="media-row__notes is-reason">
          {d.reasons.map((r) => (
            <li key={r}>
              <Icon name="xCircle" size={13} />
              {r}
            </li>
          ))}
        </ul>
      )}
      {d.warnings.length > 0 && (
        <ul className="media-row__notes is-warning">
          {d.warnings.map((w) => (
            <li key={w}>
              <Icon name="alertCircle" size={13} />
              {w}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
