import { validateHttpsUrl } from "../../../core/lib/validation/officialSource";
import type { ValidationResult } from "../../../core/lib/validation/types";

/**
 * Páginas OFICIAIS de download de drivers (C5). O JP Windows Toolkit só abre a página no navegador:
 * não baixa nem instala nada. O `id` é o identificador da lista fixa do backend
 * (`src-tauri/src/official_links.rs`, conferida por `tests/links-desktop.test.ts`).
 */
export interface DriverVendor {
  id: string;
  name: string;
  /** "chip": fabricante do componente; "pc": fabricante do computador. */
  kind: "chip" | "pc";
  url: string;
  host: string;
  /** Código PCI do fabricante (VEN_xxxx), para reconhecer o chip pelo ID de hardware. */
  pciVendor?: string;
}

export const DRIVER_VENDORS: DriverVendor[] = [
  { id: "drv-intel", name: "Intel", kind: "chip", url: "https://www.intel.com.br/content/www/br/pt/download-center/home.html", host: "www.intel.com.br", pciVendor: "8086" },
  { id: "drv-amd", name: "AMD", kind: "chip", url: "https://www.amd.com/pt/support/download/drivers.html", host: "www.amd.com", pciVendor: "1002" },
  { id: "drv-nvidia", name: "NVIDIA", kind: "chip", url: "https://www.nvidia.com/pt-br/drivers/", host: "www.nvidia.com", pciVendor: "10DE" },
  { id: "drv-realtek", name: "Realtek", kind: "chip", url: "https://www.realtek.com/Download", host: "www.realtek.com", pciVendor: "10EC" },
  { id: "drv-dell", name: "Dell", kind: "pc", url: "https://www.dell.com/support/home/pt-br", host: "www.dell.com" },
  { id: "drv-hp", name: "HP", kind: "pc", url: "https://support.hp.com/br-pt/drivers", host: "support.hp.com" },
  { id: "drv-lenovo", name: "Lenovo", kind: "pc", url: "https://support.lenovo.com/br/pt", host: "support.lenovo.com" },
  { id: "drv-asus", name: "ASUS", kind: "pc", url: "https://www.asus.com/br/support/download-center/", host: "www.asus.com" },
];

export function validateDriverLink(vendor: DriverVendor, url: string): ValidationResult {
  return validateHttpsUrl(url, [vendor.host], "Domínio oficial do fabricante");
}
