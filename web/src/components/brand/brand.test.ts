// The Bench loading and error screens: every variant, English and Arabic: roles, labels, no leaked message, same texts in every language.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BenchLoading, type BenchLoadingVariant } from "./BenchLoading";
import { BenchError } from "./BenchError";
import { BENCH_TEXTS, benchTexts, isRtlLang } from "./texts";

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const VARIANTS: BenchLoadingVariant[] = ["screen", "panel", "staff", "card"];

describe("texts", () => {
  it("English and Arabic have the same keys, all filled, and Arabic is not English", () => {
    expect(Object.keys(BENCH_TEXTS.ar).sort()).toEqual(Object.keys(BENCH_TEXTS.en).sort());
    for (const key of Object.keys(BENCH_TEXTS.en) as (keyof typeof BENCH_TEXTS.en)[]) {
      expect(BENCH_TEXTS.en[key].length).toBeGreaterThan(2);
      expect(BENCH_TEXTS.ar[key]).toMatch(/[؀-ۿ]/);
    }
  });
  it("picks a language from a browser code and falls back to English", () => {
    expect(benchTexts("ar-QA").retry).toBe(BENCH_TEXTS.ar.retry);
    expect(benchTexts("en-US").retry).toBe(BENCH_TEXTS.en.retry);
    expect(benchTexts("fr").retry).toBe(BENCH_TEXTS.en.retry);
    expect(benchTexts(null).retry).toBe(BENCH_TEXTS.en.retry);
    expect(isRtlLang("ar-EG")).toBe(true);
    expect(isRtlLang("en")).toBe(false);
  });
});

describe("BenchLoading", () => {
  for (const v of VARIANTS) {
    it(`${v}: a polite status with both languages' words and the animated logo`, () => {
      const out = html(createElement(BenchLoading, { variant: v }));
      expect(out).toContain('role="status"');
      expect(out).toContain('aria-live="polite"');
      expect(out).toContain(BENCH_TEXTS.en.loading);
      expect(out).toContain(BENCH_TEXTS.ar.loading);
      // the animated logo: three brand dots drawn over the word "bench."
      expect(out.match(/<circle /g)).toHaveLength(3);
      expect(out).toContain("bench.");
    });
  }
  it("every loading screen shows the animated logo, with the dots above the word", () => {
    for (const v of VARIANTS) {
      const out = html(createElement(BenchLoading, { variant: v }));
      expect(out).toContain("viewBox=\"0 0 215 62\"");
      expect(out.indexOf("<circle")).toBeLessThan(out.indexOf("<text"));
    }
  });
  it("a given label replaces the default words", () => {
    const out = html(createElement(BenchLoading, { variant: "staff", label: "Loading your workspace...", instant: true }));
    expect(out).toContain("Loading your workspace...");
    expect(out).not.toContain(BENCH_TEXTS.ar.loading);
  });
});

describe("BenchError", () => {
  for (const lang of ["en", "ar"] as const) {
    const tx = BENCH_TEXTS[lang];
    for (const variant of ["screen", "panel"] as const) {
      it(`${lang} ${variant}: an alert with the title, the sentence and the three actions`, () => {
        const out = html(createElement(BenchError, { kind: "error", variant, lang, onRetry: () => {}, digest: "abc123" }));
        expect(out).toContain('role="alert"');
        expect(out).toContain(`<h1`);
        expect(out).toContain(tx.errTitle);
        expect(out).toContain(tx.errBody);
        expect(out).toContain(tx.retry);
        expect(out).toContain(tx.home);
        expect(out).toContain(tx.support);
        expect(out).toContain('href="/contact"');
        expect(out).toContain(`${tx.refWord}: <bdi dir="ltr">abc123</bdi>`);
        // decorative pictures are hidden from screen readers
        expect(out).toContain('aria-hidden="true"');
        if (lang === "ar") expect(out).not.toContain(BENCH_TEXTS.en.errTitle);
      });
    }
    it(`${lang} not found: no retry button and no reference line`, () => {
      const out = html(createElement(BenchError, { kind: "notFound", lang, digest: undefined }));
      expect(out).toContain(tx.missingTitle);
      expect(out).toContain(tx.missingBody);
      expect(out).not.toContain(tx.retry);
      expect(out).not.toContain(`${tx.refWord}:`);
    });
  }
  it("never shows the error message or stack, only the reference code", () => {
    const secret = "TypeError: secret database password at /srv/app.js:10";
    const error = Object.assign(new Error(secret), { digest: "d1g3st" });
    const out = html(createElement(BenchError, { kind: "error", digest: error.digest, onRetry: () => {}, lang: "en" }));
    expect(out).not.toContain("secret");
    expect(out).not.toContain("TypeError");
    expect(out).toContain("d1g3st");
  });
  it("the home link follows homeHref", () => {
    const out = html(createElement(BenchError, { variant: "panel", homeHref: "/staff", onRetry: () => {} }));
    expect(out).toContain('href="/staff"');
  });
});
