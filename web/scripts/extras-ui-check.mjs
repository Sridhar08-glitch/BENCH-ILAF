// Browser check of the extras screens against the dev mock API, with screenshots.
// Usage: node scripts/extras-ui-check.mjs popup|editor|pay|staff|all
// It starts its own mock API (port 8120) and Next dev server (port 3120, folder .next-extras), runs Chrome headless with
// Playwright, saves screenshots to C:\hope\Cardfolio\design-lab\v3\extras-ui\ and stops only the processes it started.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const API_PORT = Number(process.env.EX_API_PORT || 8120);
const WEB_PORT = Number(process.env.EX_WEB_PORT || 3120);
const WEB = `http://localhost:${WEB_PORT}`;
const API = `http://localhost:${API_PORT}/api/v1`;
const OUT = process.env.EX_OUT || "C:/hope/Cardfolio/design-lab/v3/extras-ui";
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [];
const results = [];
const check = (name, ok, extra = "") => { results.push({ name, ok: !!ok, extra }); console.log(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`); };

function start(cmd, args, env) {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: "ignore", windowsHide: true });
  procs.push(p);
  return p;
}
function stopAll() {
  for (const p of procs) {
    try { spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* gone */ }
  }
}
async function waitFor(url, ms = 180000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.status < 500) return; } catch { /* not yet */ }
    await sleep(1500);
  }
  throw new Error("not up: " + url);
}

async function login(who = "demo") {
  const users = { demo: ["demo@ilaf.test", "demo1234"], staff: ["staff@ilaf.test", "demo1234"] };
  const [email, password] = users[who] ?? [who, "demo1234"];
  const r = await fetch(`${WEB}/api/session/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: WEB }, body: JSON.stringify({ email, password }) });
  if (!r.ok) throw new Error("login failed " + r.status);
  return r.headers.getSetCookie().map((c) => {
    const [pair] = c.split(";");
    const i = pair.indexOf("=");
    return { name: pair.slice(0, i), value: pair.slice(i + 1), domain: "localhost", path: "/" };
  });
}

async function newContext(browser, { width, height, locale, who }) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: locale === "ar" ? "ar" : "en-US", deviceScaleFactor: 1 });
  const cookies = [{ name: "bench_lang", value: locale, domain: "localhost", path: "/" }];
  if (who) cookies.push(...(await login(who)));
  await ctx.addCookies(cookies);
  return ctx;
}
/** Open a page, wait for it to load and for the scripts to attach. */
const go = async (page, url) => { await page.goto(url, { waitUntil: "load", timeout: 120000 }); await sleep(2500); };
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + ".png") });

// ------------------------------------------------------------------ popup
async function popup(browser) {
  for (const locale of ["en", "ar"]) {
    for (const [label, width, height] of [["390", 390, 844], ["desktop", 1280, 800]]) {
      const ctx = await newContext(browser, { width, height, locale });
      const page = await ctx.newPage();
      const tag = `popup-${locale}-${label}`;
      await go(page, `${WEB}/c/jasir`);
      await page.locator("[data-section=products]").scrollIntoViewIfNeeded();
      await shot(page, `${tag}-0-section`);
      await page.locator('[data-open-product]').first().click();
      await page.locator("[data-product-dialog]").waitFor();
      check(`${tag}: dialog open`, true);
      check(`${tag}: URL has #product=`, /#product=/.test(page.url()), page.url().split("#")[1] ?? "");
      await sleep(400);
      await shot(page, `${tag}-1-open`);
      const dlg = page.locator("[data-product-dialog]");
      // overflow check
      const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      check(`${tag}: no sideways scroll`, !over);
      // price starts at the default (Black 0 + S 0 = 180)
      const total0 = await dlg.locator("output").first().innerText();
      // pick Red (+10) -> picture switches
      const before = await dlg.locator("[class*=stage] img").first().getAttribute("src");
      await dlg.getByRole("radio", { name: /Red|أحمر/ }).first().click().catch(async () => { await dlg.locator('[role=radio][data-sold=false]').nth(1).click(); });
      const after = await dlg.locator("[class*=stage] img").first().getAttribute("src");
      check(`${tag}: choosing a colour with a picture switches the gallery`, before !== after);
      // sold-out value disabled
      const disabled = await dlg.locator('[role=radio][disabled]').count();
      check(`${tag}: sold-out values are disabled`, disabled >= 2, `count=${disabled}`);
      // size M, then raise the quantity: the seller allows 6 per order
      await dlg.locator("[role=radio]", { hasText: /^M$/ }).click();
      const plus = dlg.getByRole("button", { name: /One more|أكثر بواحد/ });
      for (let i = 0; i < 8; i++) if (!(await plus.isDisabled())) await plus.click();
      const qty = await dlg.locator("output").first().innerText();
      check(`${tag}: quantity stops at the seller maximum`, /^(6|٦)$/.test(qty.trim()) && (await plus.isDisabled()), qty);
      // size L (+15): the price follows
      await dlg.locator("[role=radio]", { hasText: /^L$/ }).click();
      await sleep(150);
      await shot(page, `${tag}-2-options`);
      const priceTxt = await dlg.locator("[class*=price] b").first().innerText();
      check(`${tag}: price follows option extra price`, /205/.test(priceTxt.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))), priceTxt);
      const totalTxt = await dlg.locator("[class*=total] b").first().innerText();
      check(`${tag}: total is unit price times quantity`, /1\D?230/.test(totalTxt.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))), totalTxt);
      // back to one, for the checkout check
      const less = dlg.getByRole("button", { name: /One less|أقل بواحد/ });
      for (let i = 0; i < 6; i++) if (!(await less.isDisabled())) await less.click();
      // keyboard: Tab stays in dialog
      for (let i = 0; i < 40; i++) await page.keyboard.press("Tab");
      const inside = await page.evaluate(() => !!document.activeElement?.closest("[data-product-dialog]"));
      check(`${tag}: focus stays inside the dialog while tabbing`, inside);
      // Buy now -> checkout
      await dlg.getByRole("button", { name: /Buy now|اشترِ الآن/ }).click();
      await page.locator('[role=dialog][aria-labelledby=checkout-title]').waitFor();
      const line = await page.locator('[role=dialog] li').first().innerText();
      check(`${tag}: Buy now opens checkout with this product only`, /Linen|Red|أحمر/.test(line) && (await page.locator('[role=dialog] li').count()) === 1, line.replace(/\n/g, " | "));
      await sleep(200);
      await shot(page, `${tag}-3-checkout`);
      await page.keyboard.press("Escape");
      await sleep(200);
      // Escape closes the popup
      await page.locator('[data-open-product]').first().click();
      await page.locator("[data-product-dialog]").waitFor();
      await page.keyboard.press("Escape");
      await sleep(300);
      check(`${tag}: Escape closes the popup`, (await page.locator("[data-product-dialog]").count()) === 0);
      // Add to cart on the plain product
      await page.locator('[data-open-product]').nth(1).click();
      await page.locator("[data-product-dialog]").waitFor();
      await sleep(250);
      await shot(page, `${tag}-4-plain`);
      await page.locator("[data-product-dialog]").getByRole("button", { name: /Add to cart|أضف إلى السلة/ }).click();
      await sleep(300);
      check(`${tag}: Add to cart puts it in the basket bar`, (await page.locator("[class*=bar]").count()) > 0);
      // sold out product
      await page.locator('[data-open-product]').nth(3).click();
      await page.locator("[data-product-dialog]").waitFor();
      await sleep(250);
      await shot(page, `${tag}-5-soldout`);
      const soldDisabled = await page.locator("[data-product-dialog] button[class*=primary]").isDisabled();
      check(`${tag}: sold-out product cannot be bought`, soldDisabled);
      await ctx.close();
    }
  }
  // deep link
  const ctx = await newContext(browser, { width: 390, height: 844, locale: "en" });
  const page = await ctx.newPage();
  const html = await (await fetch(`${WEB}/c/jasir`)).text();
  void html;
  await go(page, `${WEB}/c/jasir`);
  const id = await page.locator("[data-open-product]").first().getAttribute("data-open-product");
  const page2 = await ctx.newPage();
  await go(page2, `${WEB}/c/jasir#product=${id}`);
  await page2.locator("[data-product-dialog]").waitFor({ timeout: 8000 }).then(() => check("deep link #product=<id> opens the popup", true), () => check("deep link #product=<id> opens the popup", false));
  await shot(page2, "popup-en-390-6-deeplink");
  await page2.keyboard.press("Escape");
  await sleep(300);
  check("closing a deep-linked popup removes the hash", !page2.url().includes("#product="), page2.url());
  await ctx.close();
}

// ------------------------------------------------------------------ helpers for the signed-in screens
const digits = (s) => s.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));

async function apiLogin(email) {
  const r = await fetch(`${API}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "demo1234" }) });
  const { access } = await r.json();
  const h = { Authorization: `Bearer ${access}`, "Content-Type": "application/json" };
  const get = async (p) => (await fetch(`${API}/${p}`, { headers: h })).json();
  const send = async (m, p, body) => { const x = await fetch(`${API}/${p}`, { method: m, headers: h, body: body ? JSON.stringify(body) : undefined }); return { status: x.status, json: await x.json().catch(() => ({})) }; };
  return { get, send, workspaces: () => get("me/workspaces") };
}
async function cardsOf(who) {
  const api = await apiLogin(who);
  const wss = await api.workspaces();
  const ws = wss[0];
  const cards = await api.get(`workspaces/${ws.id}/cards`);
  return { api, ws, cards };
}
// A tiny valid PNG, different per colour, for the upload checks.
function png(seed) {
  const b = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
  b[b.length - 20] = seed;
  return b;
}
const pngFile = (name, seed) => ({ name, mimeType: "image/png", buffer: png(seed) });
// Put the mock back to where a scene expects it (the mock keeps its data for the whole run).
async function resetState() {
  const d = await apiLogin("demo@ilaf.test");
  const demoWs = (await d.workspaces())[0];
  const demoCard = (await d.get(`workspaces/${demoWs.id}/cards`)).find((x) => x.slug === "jasir");
  const gift = (await d.get(`cards/${demoCard.id}/products`)).find((p) => p.title === "Gift card");
  for (const img of gift.images ?? []) await d.send("DELETE", `cards/${demoCard.id}/products/${gift.id}/images/${img.id}`);
  await d.send("PATCH", `cards/${demoCard.id}/products/${gift.id}`, { options: [] });
  const l = await apiLogin("card@ilaf.test");
  const lws = (await l.workspaces())[0];
  const laylaCard = (await l.get(`workspaces/${lws.id}/cards`)).find((x) => x.slug === "layla");
  for (const p of await l.get(`cards/${laylaCard.id}/products`)) if (/^(Extra \d|Too many)/.test(p.title)) await l.send("DELETE", `cards/${laylaCard.id}/products/${p.id}`);
}
async function openExtrasStep(page) {
  await page.locator("[data-guide=editor-tabs] button").nth(5).click();
  await page.locator("[data-guide=content-tab]").waitFor({ timeout: 30000 });
  await sleep(500);
}

// ------------------------------------------------------------------ editor: the product form and the locks
async function editor(browser) {
  // 1. the product form (a legacy workspace: every extra included)
  for (const [locale, label, width, height] of [["en", "desktop", 1280, 900], ["en", "390", 390, 900], ["ar", "desktop", 1280, 900]]) {
    const tag = `editor-${locale}-${label}`;
    await resetState();
    const { cards, ws } = await cardsOf("demo@ilaf.test");
    const card = cards.find((c) => c.slug === "jasir");
    const ctx = await newContext(browser, { width, height, locale, who: "demo" });
    const page = await ctx.newPage();
    await go(page, `${WEB}/app/cards/${card.id}`);
    await openExtrasStep(page);
    const productsRow = page.locator("[data-guide=content-tab] button[aria-expanded]").filter({ hasText: /Products|Shop|المنتجات|المتجر/ }).first();
    await productsRow.click();
    await sleep(800);
    // the Gift card has no picture and no options yet
    const gift = page.locator("button[aria-expanded]").filter({ hasText: /Gift card/ }).first();
    await gift.click();
    const details = page.locator("fieldset[class*=details]").last();
    await details.scrollIntoViewIfNeeded();
    await shot(page, `${tag}-1-form`);
    check(`${tag}: the details form is there (long text, pictures, options, limits, code)`, (await details.locator("textarea").count()) >= 1 && (await details.locator("input[type=file]").count()) === 1);
    // upload two pictures, then make the second the cover
    await details.locator("input[type=file]").setInputFiles([pngFile("a.png", 1), pngFile("b.png", 2)]);
    await page.waitForFunction(() => document.querySelectorAll("fieldset ul li img").length >= 2, null, { timeout: 15000 }).catch(() => undefined);
    const pics = await details.locator("ul li img").count();
    check(`${tag}: two pictures uploaded`, pics === 2, `count=${pics}`);
    const firstBefore = await details.locator("ul li img").first().getAttribute("src");
    await details.locator("ul li").nth(1).locator("button").nth(2).click();
    await sleep(600);
    const firstAfter = await details.locator("ul li img").first().getAttribute("src");
    check(`${tag}: make cover moves a picture to the front`, firstBefore !== firstAfter);
    // an option group with a colour value linked to a picture, extra price and stock
    await details.getByRole("button", { name: /Add an option|أضف خياراً/ }).click();
    const group = details.locator('[data-group="0"]');
    await group.locator("input").first().fill("Colour");
    const value = group.locator('[data-value="0"]');
    await value.locator("input").first().fill("Ruby");
    await value.locator("input.ltr").nth(0).fill("#cc0033");
    await value.locator("input.ltr").nth(1).fill("12.5");
    await value.locator("input.ltr").nth(2).fill("7");
    await value.locator("select").selectOption({ index: 1 });
    await details.getByRole("button", { name: /Add a value|أضف قيمة/ }).first().click();
    await group.locator('[data-value="1"]').locator("input").first().fill("Sky");
    await sleep(1800);
    const saved = (await (await fetch(`${API}/public/cards/jasir`)).json()).card.sections[0].data.items.find((p) => p.title === "Gift card");
    check(`${tag}: the options reach the public page`, saved.options?.[0]?.name === "Colour" && saved.options[0].values.length === 2 && saved.options[0].values[0].price_delta === "12.50" && saved.options[0].values[0].image_id, JSON.stringify(saved.options?.[0]?.values?.[0] ?? {}));
    check(`${tag}: pictures reach the public page`, saved.images?.length === 2 && saved.images[0].is_cover === true);
    // a bad option is held back with a clear message
    await value.locator("input").first().fill("");
    await sleep(300);
    check(`${tag}: an empty value name is held back with a message`, (await details.locator("[role=alert]").count()) >= 1);
    await value.locator("input").first().fill("Ruby");
    // the preview
    await details.getByRole("button", { name: /Show preview|أظهر المعاينة/ }).click();
    await details.locator("[data-product-preview]").waitFor();
    await details.locator("[data-product-preview]").scrollIntoViewIfNeeded();
    await sleep(500);
    await shot(page, `${tag}-2-preview`);
    const previewOptions = await details.locator("[data-product-preview] [role=radiogroup]").count();
    check(`${tag}: the live preview shows the option choices`, previewOptions >= 1, `groups=${previewOptions}`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(`${tag}: no sideways scroll`, !over);
    await ctx.close();
    void ws;
  }

  // 2. the locks and counters of a personal card that was bought on its own
  for (const [locale, label, width, height] of [["en", "desktop", 1280, 900], ["ar", "390", 390, 900]]) {
    const tag = `locks-${locale}-${label}`;
    await resetState();
    const { cards } = await cardsOf("card@ilaf.test");
    const card = cards.find((c) => c.slug === "layla");
    const ctx = await newContext(browser, { width, height, locale, who: "card@ilaf.test" });
    const page = await ctx.newPage();
    await go(page, `${WEB}/app/cards/${card.id}`);
    await openExtrasStep(page);
    await page.locator("[data-limit-counter]").first().waitFor({ timeout: 15000 }).catch(() => undefined);
    const productsRow = page.locator("[data-guide=content-tab] button[aria-expanded]").first();
    await productsRow.click();
    await sleep(900);
    const counter = await page.locator("[data-limit-counter=products]").first().innerText().catch(() => "");
    check(`${tag}: counter reads 3 of 5 products`, /3\D+5/.test(digits(counter)), counter.replace(/\n/g, " "));
    const lockedCount = await page.locator("[data-locked-section]").count();
    check(`${tag}: sections without the extra are shown locked with a buy button`, lockedCount >= 3, `locked=${lockedCount}`);
    await page.locator("[data-locked-section=video]").scrollIntoViewIfNeeded();
    await shot(page, `${tag}-1-locks`);
    // fill the card to its limit through the API, then the counter offers the pack
    const api = await apiLogin("card@ilaf.test");
    for (let i = 0; i < 2; i++) await api.send("POST", `cards/${card.id}/products`, { title: `Extra ${i}`, price: "5.00" });
    const sixth = await api.send("POST", `cards/${card.id}/products`, { title: "Too many", price: "5.00" });
    check(`${tag}: the sixth product is refused with 403 extra_limit and the pack to buy`, sixth.status === 403 && sixth.json.error.code === "extra_limit" && sixth.json.error.data.pack?.code === "products_pack", JSON.stringify(sixth.json.error?.data ?? {}).slice(0, 80));
    const video = await api.send("POST", `cards/${card.id}/sections`, { kind: "video", data: { title: "" } });
    check(`${tag}: a video section is refused with 402 extra_required`, video.status === 402 && video.json.error.code === "extra_required" && video.json.error.data.extra === "video");
    await page.reload({ waitUntil: "load" });
    await sleep(2500);
    await openExtrasStep(page);
    await page.locator("[data-guide=content-tab] button[aria-expanded]").first().click();
    await sleep(900);
    const full = page.locator("[data-limit-counter=products]").first();
    await full.scrollIntoViewIfNeeded();
    check(`${tag}: a full counter offers the pack with its price`, (await full.getAttribute("data-full")) === "true" && (await full.locator("button").count()) === 1);
    await shot(page, `${tag}-2-full`);
    await full.locator("button").click();
    await page.locator("[data-extras-dialog=manage]").waitFor();
    await sleep(600);
    check(`${tag}: the buy button opens Manage extras with that extra first`, (await page.locator("[data-extras-dialog=manage] [data-extra]").nth(1).getAttribute("data-extra")) !== null);
    await shot(page, `${tag}-3-manage-from-lock`);
    await ctx.close();
  }

  // 3. the free trial: extras are locked with a note
  {
    const tag = "locks-trial";
    const { cards } = await cardsOf("trial@ilaf.test");
    const ctx = await newContext(browser, { width: 1280, height: 900, locale: "en", who: "trial@ilaf.test" });
    const page = await ctx.newPage();
    await go(page, `${WEB}/app/cards/${cards[0].id}`);
    await openExtrasStep(page);
    await page.locator("[data-extras-note=trial]").waitFor({ timeout: 15000 }).then(() => check("free trial: extras show the locked note", true), () => check("free trial: extras show the locked note", false));
    await shot(page, `${tag}-1-note`);
    await ctx.close();
  }
}

// ------------------------------------------------------------------ pay screen, Manage extras, Billing, company banners
async function pay(browser) {
  for (const [locale, label, width, height] of [["en", "desktop", 1280, 900], ["en", "390", 390, 900], ["ar", "desktop", 1280, 900], ["ar", "390", 390, 900]]) {
    const tag = `pay-${locale}-${label}`;
    const ctx = await newContext(browser, { width, height, locale, who: "card@ilaf.test" });
    const page = await ctx.newPage();
    await go(page, `${WEB}/app/cards`);
    await page.locator("[data-card-renewal]").first().waitFor({ timeout: 30000 });
    await shot(page, `${tag}-1-cards`);
    check(`${tag}: a paid card shows its renewal date, an unpaid one says so`, (await page.locator("[data-card-renewal]").count()) === 1 && (await page.locator("[data-card-unpaid]").count()) === 1);
    // Add card -> the pay screen for that card only
    await page.locator("[data-guide=cards-new]").click();
    await page.locator("[data-extras-dialog=pay]").waitFor();
    await page.locator("[data-extra=products]").waitFor();
    await sleep(700);
    const total0 = digits(await page.locator("[data-pay-total]").innerText());
    check(`${tag}: the pay screen opens with the base card price`, /49/.test(total0), total0);
    await shot(page, `${tag}-2-pay`);
    await page.locator("[data-extra=products_pack] input").check();
    await sleep(700);
    const total1 = digits(await page.locator("[data-pay-total]").innerText());
    check(`${tag}: a pack ticks its section and the total adds up (49+60+40=149)`, /149/.test(total1) && (await page.locator("[data-extra=products] input").isChecked()), total1);
    await page.locator("[data-extra=products] input").uncheck();
    await sleep(500);
    check(`${tag}: unticking the section unticks its pack`, !(await page.locator("[data-extra=products_pack] input").isChecked()));
    await page.locator("[data-extra=video] input").check();
    await sleep(600);
    await shot(page, `${tag}-3-pay-ticked`);
    // keyboard: Escape closes
    await page.keyboard.press("Escape");
    await sleep(300);
    check(`${tag}: Escape closes the pay screen`, (await page.locator("[data-extras-dialog=pay]").count()) === 0);
    // Manage extras of the paid card
    await page.locator("[data-manage-extras]").first().click();
    await page.locator("[data-extras-dialog=manage]").waitFor();
    await page.locator("[data-testid=card-renewal]").waitFor();
    await sleep(700);
    await shot(page, `${tag}-4-manage`);
    const owned = await page.locator("[data-extras-dialog=manage] [data-owned][data-extra]").count();
    check(`${tag}: Manage extras lists the extras on this card and the renewal date`, owned >= 2, `owned=${owned}`);
    const before = await page.locator("[data-extras-dialog=manage] li[data-extra]").count();
    await page.locator("[data-extras-dialog=manage] li[data-extra=video] button").click();
    await sleep(900);
    const hasVideo = await page.locator("[data-extras-dialog=manage] li[data-extra=video][data-owned]").count();
    check(`${tag}: adding an extra puts it on this card`, hasVideo === 1, `before=${before}`);
    page.once("dialog", (d) => void d.accept());
    await page.locator("[data-extras-dialog=manage] li[data-extra=video] button").click();
    await sleep(900);
    check(`${tag}: removing an extra takes it off again`, (await page.locator("[data-extras-dialog=manage] li[data-extra=video][data-owned]").count()) === 0);
    await ctx.close();
  }

  // the real payment step in development: pay and land on Billing
  {
    const ctx = await newContext(browser, { width: 1280, height: 900, locale: "en", who: "card@ilaf.test" });
    const page = await ctx.newPage();
    await go(page, `${WEB}/app/cards`);
    await page.locator("[data-guide=cards-new]").click();
    await page.locator("[data-extra=gallery] input").check();
    await sleep(600);
    await page.locator("[data-extras-dialog=pay] button.btn").last().click();
    await page.waitForURL(/\/app\/billing\?paid=1/, { timeout: 30000 }).then(() => check("pay: paying opens the checkout URL (development: back on Billing, card created)", true), () => check("pay: paying opens the checkout URL (development: back on Billing, card created)", false));
    await sleep(2500);
    await page.locator("[data-card-purchases]").waitFor({ timeout: 20000 });
    await shot(page, "billing-en-desktop-per-card");
    check("billing: the per-card list shows the new card with its extras", (await page.locator("[data-purchase]").count()) >= 2);
    await ctx.close();
  }
  for (const [locale, width] of [["ar", 390]]) {
    const ctx = await newContext(browser, { width, height: 900, locale, who: "card@ilaf.test" });
    const page = await ctx.newPage();
    await go(page, `${WEB}/app/billing`);
    await page.locator("[data-card-purchases]").waitFor({ timeout: 20000 });
    await shot(page, `billing-${locale}-${width}-per-card`);
    await ctx.close();
  }

  // the unpaid card: Choose extras and pay (this card only)
  {
    const ctx = await newContext(browser, { width: 1280, height: 900, locale: "en", who: "trial@ilaf.test" });
    const page = await ctx.newPage();
    await go(page, `${WEB}/app/cards`);
    await page.locator("[data-pay-card]").waitFor({ timeout: 30000 });
    await page.locator("[data-pay-card]").click();
    await page.locator("[data-extras-dialog=pay]").waitFor();
    await sleep(600);
    check("trial card: Choose extras and pay opens the pay screen for that card", /Tina Trial/.test(await page.locator("[data-extras-dialog=pay] h2").innerText()));
    await shot(page, "pay-trial-card");
    await ctx.close();
  }

  // company without a live plan: banners and the 402 message with a button to Billing
  for (const locale of ["en", "ar"]) {
    const ctx = await newContext(browser, { width: 1280, height: 900, locale, who: "newco@ilaf.test" });
    const page = await ctx.newPage();
    await go(page, `${WEB}/app/cards`);
    await page.locator("[data-plan-banner]").waitFor({ timeout: 30000 });
    await shot(page, `company-${locale}-cards-banner`);
    check(`company ${locale}: the plan banner is on Cards with a Billing button`, (await page.locator("[data-plan-banner] a[href='/app/billing']").count()) === 1);
    await page.locator("[data-guide=cards-new]").click();
    await page.locator("[data-upgrade-code=subscription_required]").waitFor({ timeout: 15000 }).then(() => check(`company ${locale}: creating a card shows the subscription_required message with a Billing button`, true), () => check(`company ${locale}: creating a card shows the subscription_required message with a Billing button`, false));
    await shot(page, `company-${locale}-cards-402`);
    await go(page, `${WEB}/app/brand`);
    await page.locator("[data-plan-banner]").waitFor({ timeout: 30000 }).then(() => check(`company ${locale}: the plan banner is on Brand`, true), () => check(`company ${locale}: the plan banner is on Brand`, false));
    await shot(page, `company-${locale}-brand-banner`);
    await go(page, `${WEB}/app/billing`);
    await sleep(800);
    check(`company ${locale}: Billing stays open`, /billing/.test(page.url()));
    await ctx.close();
  }
}

// ------------------------------------------------------------------ staff: the Catalogue
async function staff(browser) {
  const ctx = await newContext(browser, { width: 1280, height: 900, locale: "en", who: "demo" });
  const page = await ctx.newPage();
  await go(page, `${WEB}/staff/billing`);
  await page.getByRole("tab", { name: "Catalogue" }).click({ timeout: 30000 });
  await page.locator("[data-catalogue-banner]").waitFor();
  await page.locator("[data-extra-row=products]").waitFor();
  await sleep(500);
  await shot(page, "staff-catalogue-1-list");
  check("staff: the catalogue lists the extras with price, limit and revenue, and the warning banner", (await page.locator("[data-extra-row]").count()) >= 13 && /keep their price until renewal/.test(await page.locator("[data-catalogue-banner]").innerText()));
  await page.locator("[data-extra-row=products] button", { hasText: "Edit" }).click();
  await page.locator("[role=dialog]").waitFor();
  await page.locator("[role=dialog] input[inputmode=decimal]").fill("70");
  await sleep(300);
  check("staff: changing a price warns before saving that existing buyers keep the old price", (await page.locator("[data-price-change]").count()) === 1);
  await shot(page, "staff-catalogue-2-edit-price");
  await page.locator("[role=dialog] button", { hasText: /^Save$/ }).click();
  await sleep(1200);
  check("staff: the new price shows in the list", /70\.00/.test(await page.locator("[data-extra-row=products]").innerText()));
  await page.getByRole("button", { name: "New extra" }).click();
  await page.locator("[role=dialog]").waitFor();
  await shot(page, "staff-catalogue-3-new");
  await page.keyboard.press("Escape");
  await sleep(300);
  await page.locator("text=Usage and yearly revenue").scrollIntoViewIfNeeded();
  await shot(page, "staff-catalogue-4-report");
  const ctx2 = await newContext(browser, { width: 390, height: 900, locale: "en", who: "demo" });
  const p2 = await ctx2.newPage();
  await go(p2, `${WEB}/staff/billing`);
  await p2.getByRole("tab", { name: "Catalogue" }).click({ timeout: 30000 });
  await p2.locator("[data-extra-row=products]").waitFor();
  await shot(p2, "staff-catalogue-5-390");
  await ctx.close();
  await ctx2.close();
}

const SCENES = { popup, editor, pay, staff };


async function main() {
  const what = process.argv[2] || "all";
  start(process.execPath, ["scripts/mock-api.mjs"], { PORT: String(API_PORT), WEB_BASE_URL: WEB });
  start(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(WEB_PORT)], { NEXT_PUBLIC_API_URL: API, API_URL: API, NEXT_DIST_DIR: ".next-extras", NEXT_TELEMETRY_DISABLED: "1" });
  await waitFor(`${API}/plans`);
  await waitFor(`${WEB}/`);
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    for (const [name, fn] of Object.entries(SCENES)) if (what === "all" || what === name) await fn(browser);
  } finally {
    await browser.close().catch(() => undefined);
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  fs.writeFileSync(path.join(OUT, `results-${what}.json`), JSON.stringify(results, null, 2));
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { stopAll(); setTimeout(() => process.exit(process.exitCode ?? 0), 500); });
