import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { groupNetwork, isApipa } from "../../../core/services/system/report";
import type { NetworkInterface, NetworkKind, Reading } from "../../../core/services/system/types";
import { CategoryCard } from "./CategoryCard";

const NETWORK_KIND: Record<NetworkKind, string> = {
  ethernet: "Ethernet",
  wifi: "Wi-Fi",
  virtual: "Virtual",
  outro: "Outro",
};

interface NetworkCategoryProps {
  reading: Reading<NetworkInterface[]> | undefined;
  demo: boolean;
  wide?: boolean;
}

function NicRow({ n }: { n: NetworkInterface }) {
  return (
    <li>
      <Icon name={n.kind === "wifi" ? "wifi" : "network"} size={15} />
      <span className="sys-rows__main">{n.name}</span>
      <Badge kind="neutral">{NETWORK_KIND[n.kind]}</Badge>
      {n.connected === null ? (
        <Badge kind="pending">Estado desconhecido</Badge>
      ) : n.connected ? (
        <Badge kind="ok">Conectado</Badge>
      ) : (
        <Badge kind="neutral">Desconectado</Badge>
      )}
      {n.ipv4.length > 0 && n.ipv4.every(isApipa) && (
        <span title="Endereço 169.254.x.x: o adaptador não recebeu IP de um servidor DHCP.">
          <Badge kind="warn">Sem DHCP</Badge>
        </span>
      )}
      <span className="sys-rows__value mono">{n.ipv4.length ? n.ipv4.join(", ") : "—"}</span>
    </li>
  );
}

/**
 * Cartão de interfaces de rede (usado em B1 e D5). Ethernet e Wi-Fi aparecem primeiro, com os
 * conectados no topo; adaptadores virtuais e outros ficam recolhidos.
 */
export function NetworkCategory({ reading, demo, wide = true }: NetworkCategoryProps) {
  return (
    <CategoryCard title="Interfaces de rede" icon="network" reading={reading} demo={demo} wide={wide}>
      {(nics) => {
        if (nics.length === 0) return <span className="sys-card__muted">Nenhuma interface informada.</span>;
        const { main, other } = groupNetwork(nics);
        return (
          <div className="stack">
            {main.length > 0 ? (
              <ul className="sys-rows">
                {main.map((n) => (
                  <NicRow key={n.name} n={n} />
                ))}
              </ul>
            ) : (
              <span className="sys-card__muted">Nenhum adaptador Ethernet ou Wi-Fi encontrado.</span>
            )}
            {other.length > 0 && (
              <details className="sys-more">
                <summary>
                  Virtuais e outros ({other.length})
                </summary>
                <ul className="sys-rows">
                  {other.map((n) => (
                    <NicRow key={n.name} n={n} />
                  ))}
                </ul>
              </details>
            )}
          </div>
        );
      }}
    </CategoryCard>
  );
}
