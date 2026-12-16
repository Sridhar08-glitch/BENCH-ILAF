import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The child side of the bridge (public/company-packs/_runtime/bench-card.js), run against a tiny fake window and document.
const SRC = fs.readFileSync(path.join(__dirname, "..", "..", "..", "public", "company-packs", "_runtime", "bench-card.js"), "utf8");

interface FakeEl { tag: string; attrs: Record<string, string>; textContent: string; handlers: Record<string, (e: unknown) => void>; setAttribute(k: string, v: string): void; addEventListener(t: string, f: (e: unknown) => void): void }
function el(tag: string): FakeEl {
  return { tag, attrs: {}, textContent: "", handlers: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, f) { this.handlers[t] = f; } };
}

function boot(embedded: boolean) {
  const posted: unknown[] = [];
  const listeners: Record<string, (e: unknown) => void> = {};
  const timers: (() => void)[] = [];
  const props: Record<string, string> = {};
  const doc = { readyState: "complete", documentElement: { lang: "", dir: "", style: { setProperty: (k: string, v: string) => { props[k] = v; } } }, createElement: el, addEventListener: () => undefined };
  const parent = { postMessage: (m: unknown) => posted.push(m) };
  const win: Record<string, unknown> = {
    addEventListener: (t: string, f: (e: unknown) => void) => { listeners[t] = f; },
    setTimeout: (f: () => void) => timers.push(f),
    setInterval: () => 1,
    clearInterval: () => undefined,
    open: () => undefined,
  };
  win.parent = embedded ? parent : win;
  new Function("window", "document", SRC)(win, doc);
  const bc = win.BenchCard as Record<string, (...a: unknown[]) => unknown> & { data: Record<string, unknown> | null };
  return { win, doc, bc, posted, listeners, timers, props, parent };
}

const DATA = {
  v: 1, locale: "ar", dir: "rtl", name: "N", contacts: [{ id: "c0", kind: "call", label: "<b>Call</b>", value: "1", href: "tel:+1" }],
  brand: { primary: "#111111", secondary: "#222222", accent: "#333333", ink: "#444444" }, primaryCta: null, save: { label: "S", href: "https://x.test/v" },
};

describe("bench-card.js", () => {
  it("is small", () => {
    expect(Buffer.byteLength(SRC)).toBeLessThan(6000);
  });

  it("uses the sample data when opened on its own", () => {
    const { bc, doc } = boot(false);
    const seen: unknown[] = [];
    bc.ready((d: unknown) => seen.push(d));
    expect(seen).toHaveLength(1);
    expect((bc.contacts() as unknown[]).length).toBe(6);
    expect(doc.documentElement.lang).toBe("en");
  });

  it("says it is ready and applies the data the parent sends", () => {
    const { bc, doc, posted, listeners, props, parent } = boot(true);
    expect(posted[0]).toEqual({ type: "bench:ready" });
    const seen: { name: string }[] = [];
    bc.ready((d: unknown) => seen.push(d as { name: string }));
    expect(seen).toHaveLength(0);
    listeners.message({ source: parent, data: { type: "bench:data", data: DATA } });
    expect(seen).toHaveLength(1);
    expect(doc.documentElement.lang).toBe("ar");
    expect(doc.documentElement.dir).toBe("rtl");
    expect(props["--brand-primary"]).toBe("#111111");
    expect(props["--brand-ink"]).toBe("#444444");
    expect(bc.t("Hello", "مرحبا")).toBe("مرحبا");
  });

  it("ignores messages from anywhere but the parent", () => {
    const { bc, listeners } = boot(true);
    listeners.message({ source: {}, data: { type: "bench:data", data: DATA } });
    expect(bc.data).toBeNull();
  });

  it("falls back to the sample when the parent never answers", () => {
    const { bc, timers } = boot(true);
    timers.forEach((f) => f());
    expect((bc.contacts() as unknown[]).length).toBe(6);
  });

  it("builds elements with text only and drops inline handlers", () => {
    const { bc } = boot(false);
    const e = bc.el("p", { class: "x", onclick: "alert(1)" }, "<img src=x onerror=alert(1)>") as unknown as FakeEl;
    expect(e.textContent).toBe("<img src=x onerror=alert(1)>");
    expect(e.attrs.onclick).toBeUndefined();
    expect(e.attrs.class).toBe("x");
  });

  it("makes a real link whose click asks the parent to open it", () => {
    const { bc, listeners, parent, posted } = boot(true);
    listeners.message({ source: parent, data: { type: "bench:data", data: DATA } });
    const a = bc.link(DATA.contacts[0]) as unknown as FakeEl;
    expect(a.attrs.href).toBe("tel:+1");
    expect(a.textContent).toBe("<b>Call</b>");
    let stopped = false;
    a.handlers.click({ preventDefault: () => { stopped = true; } });
    expect(stopped).toBe(true);
    expect(posted).toContainEqual({ type: "bench:open", id: "c0" });
    bc.save();
    expect(posted).toContainEqual({ type: "bench:save" });
  });

  it("never sets a link with a script address", () => {
    const { bc } = boot(false);
    const a = bc.link({ id: "c9", kind: "other", label: "x", value: "x", href: "javascript:alert(1)" }) as unknown as FakeEl;
    expect(a.attrs.href).toBeUndefined();
  });
});
