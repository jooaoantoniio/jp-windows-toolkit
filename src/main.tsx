import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./core/App";
import { applyTheme, readTheme } from "./core/lib/theme";
import { LogProvider } from "./core/logging/LogProvider";
import "./core/styles/theme.css";
import "./core/styles/global.css";

applyTheme(readTheme());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LogProvider>
      <App />
    </LogProvider>
  </StrictMode>,
);
