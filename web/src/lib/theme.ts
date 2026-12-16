// The colour theme of the signed-in app: "system" (follow the device), "light" or "dark". The choice is kept per device in a cookie (so the
// server draws the right colours on the first paint, without a flash) and in local storage (a fallback when cookies were cleared).
// Only the app frame (.app in globals.css) reads it; public card pages and the card preview draw their own designs.

export const THEMES = ["system", "light", "dark"] as const;
export type ThemePref = (typeof THEMES)[number];

export const THEME_COOKIE = "bench_theme";
export const THEME_STORAGE = "bench_theme";
const YEAR = 60 * 60 * 24 * 365;

/** Anything that is not "light" or "dark" means "system". */
export function normalizeTheme(value: unknown): ThemePref {
  return value === "light" || value === "dark" ? value : "system";
}

/** The saved choice in a Cookie header (or document.cookie); null when there is none, so the caller can look further. */
export function themeFromCookie(header: string | null | undefined): ThemePref | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === THEME_COOKIE) {
      const v = part.slice(i + 1).trim();
      return (THEMES as readonly string[]).includes(v) ? (v as ThemePref) : null;
    }
  }
  return null;
}

/** The cookie text that stores a choice for a year. */
export function themeCookie(pref: ThemePref): string {
  return `${THEME_COOKIE}=${pref}; path=/; max-age=${YEAR}; samesite=lax`;
}

/** The choice that comes after this one when a single button cycles (system, light, dark). */
export function nextTheme(pref: ThemePref): ThemePref {
  return THEMES[(THEMES.indexOf(pref) + 1) % THEMES.length];
}

/** The choice saved in local storage, or null (also when storage is blocked). */
export function readStoredTheme(): ThemePref | null {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE);
    return v && (THEMES as readonly string[]).includes(v) ? (v as ThemePref) : null;
  } catch {
    return null;
  }
}

/** Remember a choice on this device. */
export function saveTheme(pref: ThemePref): void {
  try {
    document.cookie = themeCookie(pref);
  } catch {
    // cookies blocked: the choice still applies until the page is closed
  }
  try {
    window.localStorage.setItem(THEME_STORAGE, pref);
  } catch {
    // storage blocked: same
  }
}
