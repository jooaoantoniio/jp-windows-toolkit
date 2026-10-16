import { useState } from "react";
import { Icon, type IconName } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { DestinationField } from "../../components/feature/DestinationField";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { validateDestinationPath } from "../../lib/validation/destinationPath";
import "./formatacao.css";

type FolderId = "desktop" | "documents" | "downloads" | "pictures" | "videos";

const FOLDERS: { id: FolderId; label: string; path: string; icon: IconName }[] = [
  { id: "desktop", label: "Área de Trabalho", path: "%USERPROFILE%\\Desktop", icon: "desktop" },
  { id: "documents", label: "Documentos", path: "%USERPROFILE%\\Documents", icon: "file" },
  { id: "downloads", label: "Downloads", path: "%USERPROFILE%\\Downloads", icon: "download" },
  { id: "pictures", label: "Imagens", path: "%USERPROFILE%\\Pictures", icon: "image" },
  { id: "videos", label: "Vídeos", path: "%USERPROFILE%\\Videos", icon: "video" },
];

export function BackupUsuarioPage() {
  const [selected, setSelected] = useState<Set<FolderId>>(() => new Set(FOLDERS.map((f) => f.id)));
  const [destination, setDestination] = useState("");

  const toggle = (id: FolderId) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allSelected = selected.size === FOLDERS.length;
  const destinationValid = destination.trim() !== "" && validateDestinationPath(destination).valid;

  return (
    <div className="stack">
      <Notice variant="safe" title="Nenhum arquivo é copiado, movido ou excluído nesta versão.">
        As seleções abaixo servem apenas para preparar o backup que será implementado futuramente.
      </Notice>

      <Panel
        title="Pastas do usuário"
        icon="user"
        actions={
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setSelected(allSelected ? new Set() : new Set(FOLDERS.map((f) => f.id)))}
          >
            {allSelected ? "Desmarcar todas" : "Marcar todas"}
          </button>
        }
      >
        <ul className="folder-list">
          {FOLDERS.map((folder) => {
            const checked = selected.has(folder.id);
            return (
              <li key={folder.id}>
                <label className={`folder-item${checked ? " is-checked" : ""}`}>
                  <input type="checkbox" className="checkbox" checked={checked} onChange={() => toggle(folder.id)} />
                  <span className="folder-item__icon">
                    <Icon name={folder.icon} size={17} />
                  </span>
                  <span className="folder-item__text">
                    <span className="folder-item__label">{folder.label}</span>
                    <span className="folder-item__path mono">{folder.path}</span>
                  </span>
                  <span className="folder-item__size" title="O tamanho das pastas ainda não é calculado">
                    não calculado
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </Panel>

      <div className="grid-2">
        <Panel title="Destino" icon="folder">
          <DestinationField value={destination} onChange={setDestination} />
        </Panel>

        <Panel title="Estimativa de espaço" icon="gauge" badge={<Badge kind="pending">Não calculada</Badge>}>
          <dl className="kv">
            <dt>Pastas</dt>
            <dd>
              {selected.size} de {FOLDERS.length} selecionadas
            </dd>
            <dt>Tamanho total</dt>
            <dd className="text-dim">Não calculado (leitura das pastas pendente)</dd>
            <dt>Livre no destino</dt>
            <dd className="text-dim">
              {destinationValid ? "Não verificado (leitura do disco pendente)" : "Defina um destino válido"}
            </dd>
            <dt>Modo</dt>
            <dd>Cópia: os arquivos originais não são alterados</dd>
            <dt>Mover</dt>
            <dd className="text-dim">Não disponível nesta versão</dd>
          </dl>
          <div className="toolbar panel-footer">
            <span className="toolbar__spacer" />
            <PendingAction label="Iniciar backup" icon="download" reason="cópia de arquivos ainda não implementada." />
          </div>
        </Panel>
      </div>
    </div>
  );
}
