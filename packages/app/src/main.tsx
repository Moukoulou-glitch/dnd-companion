import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { UpdateBanner } from "./components/UpdateBanner";
import "./styles.css";
import { applyLightFx } from "./platform";
import { calmWhileBusy } from "./calm";

applyLightFx();
calmWhileBusy();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <UpdateBanner />
  </StrictMode>,
);
