import { validateHttpsUrl } from "../lib/validation/officialSource";
import type { ValidationResult } from "../lib/validation/types";

/** Programa de terceiros. O JP Windows Toolkit só aponta para a página oficial; não hospeda nem baixa nada. */
export interface ThirdPartyApp {
  id: string;
  name: string;
  publisher: string;
  /** Página oficial do programa. */
  officialUrl: string;
  /** Domínios aceitos para o link (comparação exata). */
  allowedHosts: string[];
  /** Resumo da licença. Confirme sempre os termos na página oficial. */
  license: string;
}

export const APP_CATALOG: Record<string, ThirdPartyApp> = {
  chrome: {
    id: "chrome",
    name: "Google Chrome",
    publisher: "Google",
    officialUrl: "https://www.google.com/chrome/",
    allowedHosts: ["www.google.com"],
    license: "Gratuito",
  },
  firefox: {
    id: "firefox",
    name: "Mozilla Firefox",
    publisher: "Mozilla",
    // A Mozilla passou a publicar o Firefox em firefox.com (mozilla.org redireciona para lá).
    officialUrl: "https://www.firefox.com/pt-BR/",
    allowedHosts: ["www.firefox.com", "www.mozilla.org"],
    license: "Gratuito (código aberto)",
  },
  foxit: {
    id: "foxit",
    name: "Foxit PDF Reader",
    publisher: "Foxit Software",
    officialUrl: "https://www.foxit.com/pdf-reader/",
    allowedHosts: ["www.foxit.com"],
    license: "Gratuito (leitor)",
  },
  ccleaner: {
    id: "ccleaner",
    name: "CCleaner",
    publisher: "Piriform / Gen Digital",
    officialUrl: "https://www.ccleaner.com/ccleaner",
    allowedHosts: ["www.ccleaner.com"],
    license: "Versão gratuita para uso doméstico; uso comercial exige licença paga",
  },
  rufus: {
    id: "rufus",
    name: "Rufus",
    publisher: "Pete Batard / Akeo",
    officialUrl: "https://rufus.ie/pt_BR/",
    allowedHosts: ["rufus.ie"],
    license: "Gratuito (código aberto, GPLv3)",
  },
  cpuz: {
    id: "cpuz",
    name: "CPU-Z",
    publisher: "CPUID",
    officialUrl: "https://www.cpuid.com/softwares/cpu-z.html",
    allowedHosts: ["www.cpuid.com"],
    license: "Gratuito",
  },
  hwmonitor: {
    id: "hwmonitor",
    name: "HWMonitor",
    publisher: "CPUID",
    officialUrl: "https://www.cpuid.com/softwares/hwmonitor.html",
    allowedHosts: ["www.cpuid.com"],
    license: "Gratuito (versão Pro paga)",
  },
  easybcd: {
    id: "easybcd",
    name: "EasyBCD",
    publisher: "NeoSmart Technologies",
    officialUrl: "https://neosmart.net/EasyBCD/",
    allowedHosts: ["neosmart.net"],
    license: "Gratuito apenas para uso não comercial; uso por técnicos em atendimento pago exige licença comercial",
  },
};

/** Valida um link contra os domínios do próprio programa. */
export function validateAppLink(app: ThirdPartyApp, url: string): ValidationResult {
  return validateHttpsUrl(url, app.allowedHosts, `Domínio oficial (${app.publisher})`);
}
