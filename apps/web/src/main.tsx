import { LibertyProvider, browserDevice, createStore } from "@liberty/client";
import { web as agentsWeb } from "@liberty/module-agents/web";
import { web as releasesWeb } from "@liberty/module-releases/web";
import { LibertyApp } from "@liberty/surfaces";
import type { ModuleBlockRegistry } from "@liberty/surfaces";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");

// An empty origin keeps every call same-origin: /api/v1/... goes through Vite's proxy in dev and the server in production.
const store = createStore({ origin: "", deviceId: browserDevice() });

/** Every module this build ships, drawn live wherever its blocks appear. */
const modules: ModuleBlockRegistry = { agents: agentsWeb.blocks, releases: releasesWeb.blocks };

// The installable app shell. Only in a production build: in dev it would serve yesterday's modules.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

createRoot(container).render(
  <StrictMode>
    <LibertyProvider store={store}>
      <LibertyApp modules={modules} />
    </LibertyProvider>
  </StrictMode>,
);
