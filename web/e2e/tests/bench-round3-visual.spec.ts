import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext } from "@playwright/test";
import { WEB_URL, api, signInContext } from "../fixtures";
import { buyCard, registerTyped, watchPage } from "../fixtures/bench";
import { makePdf } from "../fixtures/round3";

/** Phone 390x844 in English, and desktop 1280 in Arabic: the new screens, one screenshot each, plus an overflow check. */
test.describe("bench round 3: visual checks", () => {
  test("phone and Arabic screens", async ({ browser }) => {
    test.setTimeout(560_000);
    const u = await registerTyped("home_business");
    const card = await buyCard(u, { extras: ["products", "event"], whatsapp: "+97455512345" });
    const token = u.access;

    // ---- data through the API
    const { data: sec } = await api<{ id: string }>("POST", `cards/${card.id}/sections`, { token, body: { kind: "products", data: { title: "", layout: "grid" } } });
    const mk = async (body: Record<string, unknown>, order: number) => (await api<{ id: string }>("POST", `cards/${card.id}/products`, { token, body: { section_id: sec.id, order, ...body } })).data.id;
    const cake = await mk({ title: "Date cake", price: "45", description: "Fresh dates and cardamom" }, 0);
    const guide = await mk({ title: "Bread guide", price: "20", kind: "digital" }, 1);
    const free = await mk({ title: "Free recipes", price: "0", kind: "free_download" }, 2);
    const club = await mk({ title: "Baker club", price: "30", kind: "membership", duration_days: 30 }, 3);
    for (const id of [guide, free]) {
      const f = new FormData();
      f.append("file", new Blob([readFileSync(makePdf())], { type: "application/pdf" }), "guide.pdf");
      await api("POST", `cards/${card.id}/products/${id}/file`, { token, form: f });
    }
    await api("PUT", `cards/${card.id}/shop-automation`, { token, body: { loyalty_enabled: true, points_per_unit: "1", reward_points: 50, reward_value: "10", basket_reminders_enabled: true, followup_enabled: false, followup_text: "", followup_discount_code: "" } });
    const phone = "+97455500111";
    const order = async (product: string, p: string, name: string) => (await api<{ number: string }>("POST", `public/cards/${card.public_code}/orders`, {
      body: { items: [{ product_id: product, qty: 1 }], payment_method: "cod", consent: true, marketing_ok: true, opened_at: Date.now() - 20_000, website_url: "", address: "West Bay, Doha", name, phone: p, email: `${name.split(" ")[0].toLowerCase()}@example.com` },
    })).data.number;
    const n1 = await order(cake, phone, "Rana Review");
    const n2 = await order(club, "+97455500222", "Omar Member");
    const { data: orders } = await api<{ results: { id: string; number: string }[] }>("GET", `workspaces/${u.ws}/orders`, { token });
    const idOf = (n: string) => orders.results.find((o) => o.number === n)!.id;
    for (const st of ["confirmed", "ready", "delivered"]) await api("PATCH", `workspaces/${u.ws}/orders/${idOf(n1)}`, { token, body: { status: st } });
    await api("PATCH", `workspaces/${u.ws}/orders/${idOf(n2)}`, { token, body: { status: "confirmed" } });
    await api("POST", `public/orders/${n1}/review`, { body: { phone, rating: 5, title: "Lovely", text: "Best date cake in Doha, still warm at delivery.", product_ratings: { [cake]: 5 }, opened_at: Date.now() - 20_000, website_url: "" } });
    await api("POST", `cards/${card.id}/member-posts`, { token, body: { title: "Welcome, bakers", body: "Secret starter recipe: flour and water.", pinned: true } });
    await api("POST", `workspaces/${u.ws}/customers/${encodeURIComponent("97455500111")}/labels`, { token, body: { label: "VIP" }, expect: [200, 201, 400, 404] });

    // an event that is on now, with a poll and a question
    const iso = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
    const { data: ev } = await api<{ id: string }>("POST", `workspaces/${u.ws}/events`, {
      token, body: { title: "Doha Live Night", starts_at: iso(-20), ends_at: iso(240), timezone: "UTC", description: "", location: "Msheireb", city: "Doha", country: "QA", public: true, capacity: null, directory_enabled: false, reminders_enabled: false },
    });
    await api("POST", `workspaces/${u.ws}/events/${ev.id}/polls`, { token, body: { question: "Which topic next?", options: ["Design", "Sales", "Operations"], status: "open" } });
    await api("POST", `public/events/${ev.id}/register`, { body: { name: "Noor Attendee", email: "noor@example.com", consent: true, website_url: "", opened_at: Date.now() - 20_000 } });
    const { data: regs } = await api<{ results: { checkin_code: string }[] }>("GET", `workspaces/${u.ws}/events/${ev.id}/registrations`, { token });
    const code = regs.results[0].checkin_code;
    await api("POST", `public/events/${ev.id}/live/questions`, { body: { code, text: "Will the slides be shared after the talk?", website_url: "", opened_at: Date.now() - 20_000 } });

    const overflow: string[] = [];
    async function shoot(ctx: BrowserContext, tag: string, path: string, signed: boolean, act?: (p: import("@playwright/test").Page) => Promise<void>) {
      const p = await ctx.newPage();
      const problems = watchPage(p, [/^429 /]);
      await p.goto(path, { waitUntil: "domcontentloaded", timeout: 90_000 });
      await p.locator("main, [role=main], body").first().waitFor();
      await p.waitForLoadState("networkidle").catch(() => {});
      if (act) await act(p);
      await p.waitForTimeout(800);
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (wide > 1) overflow.push(`${tag}: ${wide}px wider than the screen`);
      const raw = await p.evaluate(() => /\b(commerce|network|content|tools|settings)\.[a-zA-Z]{3,}\b/.test(document.body.innerText));
      if (raw) overflow.push(`${tag}: raw translation key on screen`);
      await p.screenshot({ path: `e2e/artifacts/r3v-${tag}.png`, fullPage: true });
      if (problems.length) overflow.push(`${tag}: ${problems.join(" | ")}`);
      void signed;
      await p.close();
    }

    for (const mode of (process.env.R3_MODES ?? "phone,ar").split(",") as ("phone" | "ar")[]) {
      const ctx = await browser.newContext({
        baseURL: WEB_URL,
        viewport: mode === "phone" ? { width: 390, height: 844 } : { width: 1280, height: 900 },
        isMobile: mode === "phone", hasTouch: mode === "phone",
      });
      if (mode === "ar") await ctx.addCookies([{ name: "bench_lang", value: "ar", url: WEB_URL }]);
      await signInContext(ctx, u);
      const t = (n: string) => `${mode}-${n}`;
      await shoot(ctx, t("products"), "/app/products", true, async (p) => { await p.locator("main").getByRole("button").filter({ hasText: /Bread guide|دليل/ }).first().click().catch(() => {}); });
      await shoot(ctx, t("customers"), "/app/customers", true, async (p) => { await p.locator("main button.linkbtn").first().click().catch(() => {}); });
      await shoot(ctx, t("reviews"), "/app/reviews", true);
      await shoot(ctx, t("members"), "/app/members", true);
      await shoot(ctx, t("orders"), "/app/orders", true);
      await shoot(ctx, t("events-live-owner"), `/app/events/${ev.id}/live`, true);
      await shoot(ctx, t("network"), "/app/network", true);
      await shoot(ctx, t("card-store"), `/c/${card.public_code}`, false);
      await shoot(ctx, t("events-live-attendee"), `/e/${ev.id}/live`, false, async (p) => {
        await p.locator("input").first().fill(code);
        await p.locator("form button[type=submit], form button").first().click();
        await p.locator("h2, h3").first().waitFor();
      });
      await ctx.close();
    }
    console.log("VISUAL FINDINGS:\n" + (overflow.join("\n") || "none"));
    expect(overflow.filter((x) => /wider|raw translation/.test(x)), overflow.join("\n")).toEqual([]);
  });
});
