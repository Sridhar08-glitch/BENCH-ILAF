import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { ARTIFACTS, WEB_URL, api, signInContext } from "../fixtures";
import { buyCard, registerTyped, skipWelcome, type AccountType } from "../fixtures/bench";

// Screenshots of the main screens on a phone (390x844) and in Arabic (desktop) into e2e/artifacts/visual/, with an overflow
// and "English text on an Arabic page" report in visual-report.json. Look at the PNGs; the test itself never fails on looks.
const OUT = path.join(ARTIFACTS, "visual");

interface Seed { email: string; password: string; code: string; ws: string; eventId: string; company: { email: string; password: string; ws: string } }
let seed: Seed;

async function seedAll(): Promise<Seed> {
  const u = await registerTyped("home_business");
  const card = await buyCard(u, { extras: ["products", "event"], whatsapp: "+97455512345" });
  const sec = await api<{ id: string }>("POST", `cards/${card.id}/sections`, { token: u.access, body: { kind: "products", data: { title: "", layout: "grid" } } });
  const items = [["Date cake", "45.00", "Cakes"], ["كيك التمر", "60.00", "Cakes"], ["Karak tea box", "25.00", "Drinks"]];
  for (const [i, [title, price, category]] of items.entries()) {
    await api("POST", `cards/${card.id}/products`, { token: u.access, body: { title, price, category, stock: 20, section_id: sec.data.id, order: i } });
  }
  const { data: ev } = await api<{ id: string }>("POST", `workspaces/${u.ws}/events`, {
    token: u.access,
    body: { title: "Doha Founders Night", starts_at: "2027-03-10T15:00:00Z", ends_at: "2027-03-10T18:00:00Z", timezone: "Asia/Qatar", description: "An evening for founders.", location: "Msheireb, Doha", city: "Doha", country: "QA", public: true, capacity: null, directory_enabled: true },
  });
  const { data: prods } = await api<{ results?: { id: string }[] } | { id: string }[]>("GET", `cards/${card.id}/products`, { token: u.access });
  const list = Array.isArray(prods) ? prods : prods.results ?? [];
  for (const n of [1, 2]) {
    await api("POST", `public/cards/${card.public_code}/orders`, {
      body: { items: [{ product_id: list[0].id, qty: n }], name: n === 1 ? "Buyer Basma" : "ريم العلي", phone: `+97455500${n}00`, payment_method: "cod", consent: true, opened_at: Date.now() - 20_000, website_url: "" },
    });
  }
  const c = await registerTyped("company");
  return { email: u.email, password: u.password, code: card.public_code, ws: u.ws, eventId: ev.id, company: { email: c.email, password: c.password, ws: c.ws } };
}

async function shoot(page: Page, name: string, report: Record<string, unknown>, arabic: boolean) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(2800);
  const info = await page.evaluate(() => {
    const over = document.documentElement.scrollWidth - window.innerWidth;
    const text = (document.querySelector("main") ?? document.body).innerText;
    const latin = (text.match(/[A-Za-z]{3,}(?: [A-Za-z]{2,})*/g) ?? []).filter((s) => !/^(BENCH|QAR|WhatsApp|Doha|Msheireb|Founders|Night|PDF|CSV|QR|NFC|iLAF|Tech|API|Karak|tea|box|Date|cake|Buyer|Basma|Sweet|Home|Bakery|SAVE)/i.test(s));
    return { over, dir: document.documentElement.dir, latin: latin.slice(0, 12), raw: /\b[a-z]+\.[a-zA-Z]+\.?[a-zA-Z]*\b/.test(text) && /\b(auth|common|dash|commerce|network|team|settings|card|cardx|brand)\.[a-zA-Z]{3,}/.test(text) };
  });
  report[name] = info;
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
}

async function run(browser: Browser, mode: "phone" | "ar") {
  const arabic = mode === "ar";
  const viewport = arabic ? { width: 1280, height: 900 } : { width: 390, height: 844 };
  const report: Record<string, unknown> = {};
  const mk = async (): Promise<BrowserContext> => {
    const ctx = await browser.newContext({ baseURL: WEB_URL, viewport, isMobile: !arabic, hasTouch: !arabic, deviceScaleFactor: 1 });
    if (arabic) await ctx.addCookies([{ name: "bench_lang", value: "ar", url: WEB_URL }]);
    return ctx;
  };
  const guest = await mk();
  const g = await guest.newPage();
  for (const [n, p] of [["landing", "/"], ["pricing", "/pricing"], ["register", "/register"], ["directory", "/directory"]] as const) {
    await g.goto(p);
    await shoot(g, `${mode}-${n}`, report, arabic);
  }
  // the public card with a basket, then the checkout dialog
  await g.goto(`/c/${seed.code}`);
  await shoot(g, `${mode}-card-store`, report, arabic);
  await g.locator("button", { hasText: /^(Buy|شراء|اشترِ|أضف)/ }).first().click().catch(async () => { await g.locator("main button, button").filter({ has: g.locator("svg") }).nth(0).click(); });
  await g.waitForTimeout(600);
  await shoot(g, `${mode}-card-basket`, report, arabic);
  await g.locator('button[aria-label]').filter({ hasText: /.+/ }).last().click().catch(() => undefined);
  await g.waitForTimeout(800);
  await shoot(g, `${mode}-checkout`, report, arabic);
  await g.goto(`/e/${seed.eventId}`);
  await shoot(g, `${mode}-event-public`, report, arabic);
  await guest.close();

  const owner = await mk();
  await signInContext(owner, seed);
  const o = await owner.newPage();
  await o.goto("/app");
  await skipWelcome(o);
  for (const [n, p] of [["home-business", "/app"], ["products", "/app/products"], ["orders", "/app/orders"], ["customers", "/app/customers"], ["events", "/app/events"], ["network-hub", "/app/ecosystem"]] as const) {
    await o.goto(p);
    await shoot(o, `${mode}-${n}`, report, arabic);
  }
  await owner.close();

  const co = await mk();
  await signInContext(co, seed.company);
  const c = await co.newPage();
  await c.goto("/app");
  await skipWelcome(c);
  await shoot(c, `${mode}-home-company`, report, arabic);
  await co.close();
  writeFileSync(path.join(OUT, `report-${mode}.json`), JSON.stringify(report, null, 1));
}

test.describe("bench: visual checks", () => {
  test("phone and Arabic screenshots", async ({ browser }) => {
    test.setTimeout(600_000);
    test.skip(!process.env.E2E_VISUAL, "set E2E_VISUAL=1 to take the screenshots");
    mkdirSync(OUT, { recursive: true });
    seed = await seedAll();
    if (process.env.E2E_VISUAL !== "ar") await run(browser, "phone");
    if (process.env.E2E_VISUAL !== "phone") await run(browser, "ar");
  });
});
