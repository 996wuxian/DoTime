export type ThemeMode = "dark" | "light";

export const THEME_STORAGE_KEY = "dotime-theme";
export const THEME_CHANGE_EVENT = "dotime-theme-changed";

const LEGACY_ACCENT_CSS_VARIABLES = [
  "--primary",
  "--primary-hover",
  "--primary-soft",
  "--primary-contrast",
  "--primary-rgb",
  "--primary-gradient-start",
  "--app-accent-start",
  "--app-accent-end",
] as const;

export function loadTheme(): ThemeMode {
  try {
    const storedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    if (storedTheme === "dark" || storedTheme === "light") return storedTheme;
  } catch {
    /* ignore storage errors */
  }
  return "light";
}

export function applyTheme(theme: ThemeMode) {
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.style.colorScheme = theme;
  const frameBg = theme === "light" ? "#eef0f2" : "#0b0c0f";
  root.style.background = frameBg;
  if (document.body) {
    document.body.style.background = frameBg;
  }
  for (const variable of LEGACY_ACCENT_CSS_VARIABLES) {
    root.style.removeProperty(variable);
  }
}

export function saveTheme(theme: ThemeMode) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* ignore storage errors */
  }
  applyTheme(theme);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<ThemeMode>(THEME_CHANGE_EVENT, { detail: theme }),
    );
  }
}

export function initializeThemeSettings() {
  applyTheme(loadTheme());
  window.addEventListener("storage", (event) => {
    if (event.key === THEME_STORAGE_KEY || event.key == null) {
      applyTheme(loadTheme());
    }
  });
}

export function toggleTheme(current: ThemeMode): ThemeMode {
  return current === "dark" ? "light" : "dark";
}
