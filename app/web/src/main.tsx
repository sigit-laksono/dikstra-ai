import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Theme } from "@astryxdesign/core/theme";
import App from "./App.tsx";
import { defaultThemeSlug, themes } from "./astryx-themes.ts";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Theme theme={themes[defaultThemeSlug]} mode="system">
      <App />
    </Theme>
  </StrictMode>,
);
