export const themeStorageKey = "portfolio-theme";

export const themes = ["light", "dark"] as const;

export type Theme = (typeof themes)[number];

/**
 * What the toggle offers. "system" is stored as nothing at all: no value is
 * what makes the page follow the OS, so it persists across reloads (#96).
 */
export const themeChoices = [...themes, "system"] as const;

export type ThemeChoice = (typeof themeChoices)[number];

export const themeBootstrapScript = `try{var t=localStorage.getItem(${JSON.stringify(themeStorageKey)});if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t;}}catch(e){}`;

export function getStoredTheme(): Theme | null {
  if (globalThis.window === undefined) {
    return null;
  }

  const storedTheme = globalThis.localStorage.getItem(themeStorageKey);
  return storedTheme === "light" || storedTheme === "dark" ? storedTheme : null;
}

export function applyStoredTheme(): void {
  const storedTheme = getStoredTheme();
  if (storedTheme) {
    document.documentElement.dataset.theme = storedTheme;
  }
}
