import { describe, expect, it } from "vitest";
import { THEMES, THEME_COOKIE, nextTheme, normalizeTheme, themeCookie, themeFromCookie } from "./theme";

describe("theme choice", () => {
  it("keeps light and dark and turns everything else into system", () => {
    expect(normalizeTheme("light")).toBe("light");
    expect(normalizeTheme("dark")).toBe("dark");
    for (const v of ["system", "", "DARK", "blue", undefined, null, 3, {}]) expect(normalizeTheme(v), String(v)).toBe("system");
  });

  it("steps system, light, dark and round again", () => {
    expect(THEMES).toEqual(["system", "light", "dark"]);
    expect(nextTheme("system")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
  });
});

describe("theme cookie", () => {
  it("reads the choice from a Cookie header among other cookies", () => {
    expect(themeFromCookie(`a=1; ${THEME_COOKIE}=dark; bench_lang=ar`)).toBe("dark");
    expect(themeFromCookie(`${THEME_COOKIE}=light`)).toBe("light");
    expect(themeFromCookie(`${THEME_COOKIE}=system`)).toBe("system");
  });

  it("returns null when there is no usable value", () => {
    expect(themeFromCookie(null)).toBeNull();
    expect(themeFromCookie("")).toBeNull();
    expect(themeFromCookie("a=1; b=2")).toBeNull();
    expect(themeFromCookie(`${THEME_COOKIE}=purple`)).toBeNull();
    expect(themeFromCookie(`x${THEME_COOKIE}=dark`)).toBeNull();
  });

  it("writes a one-year cookie for the whole site", () => {
    const text = themeCookie("dark");
    expect(text.startsWith(`${THEME_COOKIE}=dark;`)).toBe(true);
    expect(text).toContain("path=/");
    expect(text).toContain("max-age=31536000");
    expect(text).toContain("samesite=lax");
  });

  it("round-trips through the header reader", () => {
    for (const v of THEMES) expect(themeFromCookie(themeCookie(v).split(";")[0])).toBe(v);
  });
});
