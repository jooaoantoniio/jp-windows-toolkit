import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { LogProvider } from "./logging/LogProvider";
import "./styles/theme.css";
import "./styles/global.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LogProvider>
      <App />
    </LogProvider>
  </StrictMode>,
);
