import { Badge, type BadgeKind } from "../../components/feature/Badge";
import { EmptyState } from "../../components/feature/EmptyState";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import "./formatacao.css";

const LEGEND: { kind: BadgeKind; label: string; detail: string }[] = [
  { kind: "ok", label: "Em uso", detail: "Entrada do sistema que está em execução." },
  { kind: "neutral", label: "Padrão", detail: "Entrada iniciada automaticamente pelo Gerenciador de Inicialização." },
  { kind: "warn", label: "Possivelmente órfã", detail: "Aponta para um disco, partição ou VHD que não foi encontrado." },
  { kind: "pending", label: "Não verificada", detail: "Estado inicial; nenhuma conclusão sem leitura real." },
];

export function RemoverBootPage() {
  return (
    <div className="stack">
      <Notice variant="safe" title="Tela somente leitura.">
        Esta tela não remove entradas, não edita o BCD e não modifica o carregador de inicialização.
      </Notice>

      <div className="grid-2">
        <Panel title="Entradas de inicialização" icon="info">
          <div className="prose">
            <p>
              O <strong>Gerenciador de Inicialização do Windows</strong> lê a lista de sistemas disponíveis no{" "}
              <strong>BCD</strong> (Boot Configuration Data). Cada sistema instalado, ou disco virtual configurado para
              boot, aparece como uma entrada no menu de inicialização.
            </p>
            <p>
              Entradas <strong>órfãs</strong> costumam sobrar após reinstalações, dual-boot removido, boot por VHD ou
              ferramentas de mídia virtual. Elas apontam para locais que já não existem.
            </p>
            <p>
              Em computadores UEFI, o firmware também mantém suas próprias entradas (NVRAM), separadas do BCD.
            </p>
          </div>
        </Panel>

        <Panel title="Legenda do diagnóstico" icon="list">
          <ul className="legend-list">
            {LEGEND.map((item) => (
              <li key={item.label}>
                <Badge kind={item.kind}>{item.label}</Badge>
                <span>{item.detail}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel
        title="Diagnóstico (somente leitura)"
        icon="search"
        badge={<Badge kind="pending">Integração pendente</Badge>}
        actions={
          <PendingAction
            size="sm"
            icon="search"
            label="Executar diagnóstico"
            reason="leitura do BCD ainda não implementada (será somente leitura e exigirá permissão de administrador)."
          />
        }
      >
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Identificador</th>
                <th>Descrição</th>
                <th>Dispositivo</th>
                <th>Tipo</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              <tr className="data-table__empty">
                <td colSpan={5}>
                  <EmptyState icon="boot" title="Nenhuma entrada lida">
                    O diagnóstico ainda não foi implementado. Nenhuma informação do BCD foi consultada.
                  </EmptyState>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>

      <Notice variant="info" title="Remoção de entradas não faz parte desta etapa.">
        Quando implementada, exigirá cópia de segurança do BCD, revisão da entrada selecionada e confirmação explícita.
      </Notice>
    </div>
  );
}
