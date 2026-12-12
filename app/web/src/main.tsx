import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { Theme } from "@astryxdesign/core/theme";
import App from "./App.tsx";
import { defaultThemeSlug, themes } from "./astryx-themes.ts";

export type ThemeMode = "light" | "dark";

const LS_THEME_MODE = "dikstra.theme-mode";

// Pilihan tema terakhir dari localStorage; kalau belum pernah memilih,
// ikut preferensi OS. Dibaca sinkron di render pertama supaya tidak ada
// kilatan tema yang salah sebelum interaksi pertama.
function initialThemeMode(): ThemeMode {
  const saved = localStorage.getItem(LS_THEME_MODE);
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function Root() {
  const [mode, setMode] = useState<ThemeMode>(initialThemeMode);

  const toggleThemeMode = () => {
    const next: ThemeMode = mode === "light" ? "dark" : "light";
    setMode(next);
    localStorage.setItem(LS_THEME_MODE, next);
  };

  return (
    <Theme theme={themes[defaultThemeSlug]} mode={mode}>
      <App themeMode={mode} onToggleThemeMode={toggleThemeMode} />
    </Theme>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
