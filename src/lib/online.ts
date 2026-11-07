import { useEffect, useState } from "react";

/**
 * Estado de rede informado pelo Windows/WebView (eventos online/offline). Indica se há conexão de rede, não
 * garante que a internet responde; o teste real fica na ferramenta Rede.
 */
export function useOnline(): boolean {
  const read = () => (typeof navigator === "undefined" ? true : navigator.onLine);
  const [online, setOnline] = useState(read);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}
