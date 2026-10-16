import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import type { NetworkInterface, NetworkKind, Reading } from "../../system/types";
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

/** Cartão de interfaces de rede (usado em B1 e D5). */
export function NetworkCategory({ reading, demo, wide = true }: NetworkCategoryProps) {
  return (
    <CategoryCard title="Interfaces de rede" icon="network" reading={reading} demo={demo} wide={wide}>
      {(nics) =>
        nics.length === 0 ? (
          <span className="sys-card__muted">Nenhuma interface informada.</span>
        ) : (
          <ul className="sys-rows">
            {nics.map((n) => (
              <li key={n.name}>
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
                <span className="sys-rows__value mono">{n.ipv4.length ? n.ipv4.join(", ") : "—"}</span>
              </li>
            ))}
          </ul>
        )
      }
    </CategoryCard>
  );
}
