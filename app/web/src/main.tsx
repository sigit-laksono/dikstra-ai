import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Theme } from "@astryxdesign/core/theme";
import App from "./App.tsx";
import { defaultThemeSlug, themes } from "./astryx-themes.ts";

export type ThemeMode = "light" | "dark";
/** Preferensi tema pengguna (milestone 16): "system" mengikuti OS secara live. */
export type ThemePref = ThemeMode | "system";

const LS_THEME_MODE = "dikstra.theme-mode";

// Pilihan tema terakhir dari localStorage; kalau belum pernah memilih,
// ikut preferensi OS ("system" dieksplisitkan sejak milestone 16 — sama
// dengan perilaku fallback lama). Dibaca sinkron di render pertama supaya
// tidak ada kilatan tema yang salah sebelum interaksi pertama.
function initialThemePref(): ThemePref {
  const saved = localStorage.getItem(LS_THEME_MODE);
  if (saved === "light" || saved === "dark" || saved === "system") return saved;
  return "system";
}

function systemThemeMode(): ThemeMode {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function Root() {
  const [pref, setPref] = useState<ThemePref>(initialThemePref);
  const [systemMode, setSystemMode] = useState<ThemeMode>(systemThemeMode);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemMode(mq.matches ? "dark" : "light");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const mode: ThemeMode = pref === "system" ? systemMode : pref;

  const persistPref = (next: ThemePref) => {
    setPref(next);
    localStorage.setItem(LS_THEME_MODE, next);
  };

  const toggleThemeMode = () => {
    persistPref(mode === "light" ? "dark" : "light");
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
