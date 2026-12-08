import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "light" | "dark";
export const EDITOR_HEIGHT = { min: 28, max: 64, default: 38 } as const;
const THEME_KEY = "rs-theme";
const HEIGHT_KEY = "rs-editor-height";

interface Settings {
  theme: Theme;
  setTheme: (t: Theme) => void;
  editorHeight: number;
  setEditorHeight: (h: number) => void;
}

const Ctx = createContext<Settings | null>(null);

export function clampHeight(h: number): number {
  if (!Number.isFinite(h)) return EDITOR_HEIGHT.default;
  return Math.min(EDITOR_HEIGHT.max, Math.max(EDITOR_HEIGHT.min, Math.round(h)));
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("light");
  const [editorHeight, setHeightState] = useState<number>(EDITOR_HEIGHT.default);

  // Saved choices are read after the first render so server and browser output match.
  useEffect(() => {
    try {
      if (localStorage.getItem(THEME_KEY) === "dark") setThemeState("dark");
      const h = localStorage.getItem(HEIGHT_KEY);
      if (h) setHeightState(clampHeight(Number(h)));
    } catch {
      // Storage can be unavailable; defaults stay.
    }
  }, []);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    document.documentElement.classList.toggle("dark", t === "dark");
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      // ignore
    }
  }, []);

  const setEditorHeight = useCallback((h: number) => {
    const v = clampHeight(h);
    setHeightState(v);
    try {
      localStorage.setItem(HEIGHT_KEY, String(v));
    } catch {
      // ignore
    }
  }, []);

  return <Ctx.Provider value={{ theme, setTheme, editorHeight, setEditorHeight }}>{children}</Ctx.Provider>;
}

export function useSettings(): Settings {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSettings must be used inside SettingsProvider");
  return v;
}

/** Runs before paint so a saved dark theme does not flash light. */
export const THEME_BOOT_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;
