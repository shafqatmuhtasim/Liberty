import { LibertyProvider, createStore } from "@liberty/client";
import { LibertyApp } from "@liberty/surfaces";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");

// An empty origin keeps every call same-origin: /api/v1/... goes through Vite's proxy in dev and the server in production.
const store = createStore({ origin: "" });

createRoot(container).render(
  <StrictMode>
    <LibertyProvider store={store}>
      <LibertyApp />
    </LibertyProvider>
  </StrictMode>,
);
