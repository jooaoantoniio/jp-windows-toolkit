/**
 * Camada de acesso ao sistema. A interface só conhece `SystemInfoProvider`;
 * de onde os dados vêm (nada, demonstração ou backend Rust) fica isolado aqui.
 *
 * - `real`: comando Tauri `get_system_snapshot` (somente leitura), só no desktop;
 * - `none`: sem integração (navegador) — tudo indisponível;
 * - `demo`: dados fictícios, sempre marcados.
 */
import { detectRuntime } from "../../lib/runtime";
import type { Reading, SystemSnapshot } from "./types";
import { parseSystemSnapshot } from "./validate";

export type ProviderId = "none" | "demo" | "real";

export interface SystemInfoProvider {
  readonly id: ProviderId;
  readonly label: string;
  collect(): Promise<SystemSnapshot>;
}

const unavailable = (reason: string): Reading<never> => ({ status: "unavailable", reason });
const available = <T>(value: T): Reading<T> => ({ status: "available", value });

const NOT_INTEGRATED = "Integração com o Windows ainda não implementada.";

/** Não lê nada: todas as categorias ficam indisponíveis, com o motivo. */
export const unavailableProvider: SystemInfoProvider = {
  id: "none",
  label: "Sem integração",
  async collect() {
    const r = unavailable(NOT_INTEGRATED);
    return {
      source: "none",
      collectedAt: new Date().toISOString(),
      windows: r,
      cpu: r,
      memory: r,
      motherboard: r,
      disks: r,
      volumes: r,
      network: r,
      computerName: r,
      privileges: r,
      gpu: r,
      uptime: r,
      battery: r,
    };
  },
};

const GB = 1024 ** 3;

/**
 * Dados FICTÍCIOS para visualizar a interface. Os nomes deixam claro que são
 * exemplos e a fonte é marcada como `demo`. Inclui uma categoria indisponível
 * para demonstrar esse estado.
 */
export const demoProvider: SystemInfoProvider = {
  id: "demo",
  label: "Demonstração",
  async collect() {
    return {
      source: "demo",
      collectedAt: new Date().toISOString(),
      windows: available({
        productName: "Windows 11 Pro (exemplo)",
        edition: "Professional",
        displayVersion: "24H2",
        build: "26100.0000",
        architecture: "x64",
        installDate: new Date(2024, 2, 15).toISOString(),
      }),
      cpu: available({
        name: "Processador de exemplo 8 núcleos",
        physicalCores: 8,
        logicalCores: 16,
        baseClockMhz: 3200,
      }),
      memory: available({ totalBytes: 16 * GB, availableBytes: 9.5 * GB }),
      motherboard: unavailable("Exemplo de categoria indisponível: o fabricante não expõe esta informação."),
      disks: available([
        { id: "0", model: "SSD de exemplo", mediaType: "SSD", busType: "NVMe", sizeBytes: 512 * GB },
        { id: "1", model: "HD de exemplo", mediaType: "HDD", busType: "SATA", sizeBytes: 1000 * GB },
      ]),
      volumes: available([
        { mountPoint: "C:\\", label: "Sistema", fileSystem: "NTFS", totalBytes: 476 * GB, freeBytes: 182 * GB, isSystem: true },
        { mountPoint: "D:\\", label: "Dados", fileSystem: "NTFS", totalBytes: 931 * GB, freeBytes: 74 * GB, isSystem: false },
      ]),
      network: available([
        { name: "Ethernet (exemplo)", kind: "ethernet", connected: true, ipv4: ["192.168.0.10"] },
        { name: "Wi-Fi (exemplo)", kind: "wifi", connected: false, ipv4: [] },
      ]),
      computerName: available("PC-EXEMPLO"),
      privileges: available({ isElevated: false }),
      gpu: available([{ name: "Placa de vídeo de exemplo", driverVersion: "31.0.0.0000", vramBytes: 8 * GB }]),
      uptime: available({ seconds: 93_600, bootedAt: new Date(Date.now() - 93_600_000).toISOString() }),
      battery: unavailable("Exemplo de categoria indisponível: este computador de exemplo não tem bateria."),
    };
  },
};

/** Leitura real pelo backend. A resposta é validada antes de chegar à interface. */
export const realProvider: SystemInfoProvider = {
  id: "real",
  label: "Leitura do sistema",
  async collect() {
    const { invoke } = await import("@tauri-apps/api/core");
    return parseSystemSnapshot(await invoke<unknown>("get_system_snapshot"));
  },
};

export const PROVIDERS: Record<ProviderId, SystemInfoProvider> = {
  none: unavailableProvider,
  demo: demoProvider,
  real: realProvider,
};

/** Provedor padrão: leitura real no desktop; sem integração no navegador. */
export function defaultProviderId(): ProviderId {
  return detectRuntime() === "tauri" ? "real" : "none";
}
