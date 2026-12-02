import { useEffect, useState } from "react";

/** Aparência da área logada, escolhida por cada pessoa (guardada neste navegador) e aplicada no <html>, para valer também nos portais do Radix.
 *   glass  — escuro com vidro e azul HP (padrão);  dark — escuro sólido, como era antes;  light — claro, como era antes.
 *  `data-theme` continua sendo "light" | "dark" (os estilos existentes dependem dele); `data-skin` diz qual das três está ativa. */
export const THEME_KEY = "hp-theme-v2";
export type ThemeChoice = "glass" | "dark" | "light";
export type ThemeMode = ThemeChoice;
export const THEMES: { key: ThemeChoice; label: string; hint: string }[] = [
  { key: "glass", label: "Glass azul", hint: "Escuro com vidro e azul HP (padrão)" },
  { key: "dark", label: "Escuro clássico", hint: "Escuro sólido, como era antes" },
  { key: "light", label: "Claro", hint: "Fundo claro, como era antes" },
];
export const readTheme = (): ThemeChoice => { try { const v = localStorage.getItem(THEME_KEY); return v === "light" || v === "dark" || v === "glass" ? v : "glass"; } catch { return "glass"; } };
export const applyTheme = (t: ThemeChoice) => { const d = document.documentElement; d.dataset.theme = t === "light" ? "light" : "dark"; d.dataset.skin = t; };

/** Escolha de aparência (guarda, aplica e avisa as outras partes da tela que usam o mesmo seletor). */
export const useThemeChoice = () => {
  const [theme, setLocal] = useState<ThemeChoice>(readTheme);
  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => { const f = () => setLocal(readTheme()); window.addEventListener("hp-theme-change", f); return () => window.removeEventListener("hp-theme-change", f); }, []);
  const set = (t: ThemeChoice) => { try { localStorage.setItem(THEME_KEY, t); } catch { /* sem storage */ } applyTheme(t); setLocal(t); window.dispatchEvent(new Event("hp-theme-change")); };
  return [theme, set] as const;
};

/** Aplica o escopo visual da área logada no <html> (portais do Radix renderizam fora do container) e a aparência escolhida. */
export const useAppTheme = () => {
  useEffect(() => {
    document.documentElement.classList.add("hp-app"); applyTheme(readTheme());
    return () => { document.documentElement.classList.remove("hp-app"); delete document.documentElement.dataset.theme; delete document.documentElement.dataset.skin; };
  }, []);
};
