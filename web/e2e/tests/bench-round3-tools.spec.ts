import { expect, test } from "@playwright/test";
import { WEB_URL, api, signIn } from "../fixtures";
import { buyCard, registerTyped, skipWelcome, watchPage } from "../fixtures/bench";

const SCANNED = "Sara Al Thani\nHead of Sales\nGulf Studio\n+974 5555 1234\nsara.althani@gulfstudio.example";

test.describe("bench round 3: scan, map, integrations, SSO, public pages", () => {
  test("scan form, location, duplicate warning, contacts map and Where we met", async ({ browser }) => {
    test.setTimeout(300_000);
    const ctx = await browser.newContext({ baseURL: WEB_URL, viewport: { width: 1280, height: 900 }, geolocation: { latitude: 25.2854, longitude: 51.531 }, permissions: ["geolocation"] });
    const page = await ctx.newPage();
    const problems = watchPage(page);
    const u = await registerTyped("enterprise");
    await buyCard(u, { extras: [], purpose: "individual" });
    await signIn(page, u);
    await page.goto("/app/contacts/scan");
    await skipWelcome(page);
    await expect(page.getByRole("heading", { name: /scan/i }).first()).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-scan-start.png", fullPage: true });

    async function paste() {
      await page.locator("textarea").first().fill(SCANNED);
      await page.getByRole("button", { name: "Read this text" }).click();
      await expect(page.getByRole("heading", { name: "Check the details" })).toBeVisible();
    }
    await paste();
    await expect(page.getByLabel("Where we met")).toBeVisible();
    await expect(page.getByRole("button", { name: "Use my location" })).toBeVisible();
    await expect(page.getByText("How warm is this contact?")).toBeVisible();
    await expect(page.getByText("You may already have this person")).toHaveCount(0);
    await page.getByLabel("Where we met").fill("Doha Expo, hall 3");
    await page.getByRole("button", { name: "Use my location" }).click();
    await expect(page.getByText(/Position saved/)).toBeVisible();
    await page.getByRole("radio", { name: "Hot" }).check().catch(async () => { await page.getByRole("button", { name: "Hot" }).click(); });
    await page.screenshot({ path: "e2e/artifacts/r3-scan-review.png", fullPage: true });
    await page.getByRole("button", { name: "Create a lead from it" }).click();
    await expect(page.getByText(/Saved to your contacts|Saved on this phone/).first()).toBeVisible();

    // the contact is sent from the waiting list: wait for it on the server, then scan the same person again
    await expect.poll(async () => {
      const { data } = await api<{ results: { name: string; met_place: string }[] }>("GET", `workspaces/${u.ws}/leads?page_size=50`, { token: u.access });
      return data.results.map((l) => `${l.name}|${l.met_place}`).join(",");
    }, { timeout: 60_000 }).toContain("Sara Al Thani|Doha Expo, hall 3");
    await page.goto("/app/contacts/scan");
    await paste();
    await expect(page.getByText("You may already have this person")).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-scan-duplicate.png", fullPage: true });

    // contacts: map view and the drawer
    await page.goto("/app/contacts");
    await page.getByRole("button", { name: "Map", exact: true }).click();
    await expect(page.getByText("Doha Expo, hall 3").first()).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-contacts-map.png", fullPage: true });
    await page.getByRole("button", { name: "Table" }).click();
    await page.getByText("Sara Al Thani").first().click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByText("Where we met")).toBeVisible();
    await expect(drawer.getByText(/Doha Expo, hall 3/)).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Open on a map" })).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-contact-drawer.png" });
    await ctx.close();
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("integrations: Zapier card, SSO panel, login SSO step, callback error", async ({ page }) => {
    test.setTimeout(240_000);
    const problems = watchPage(page);
    const email = "enterprise@bench.demo";
    const { data: tok } = await api<{ access: string }>("POST", "auth/login", { body: { email, password: "Demo1234!" } });
    const { data: list } = await api<{ id: string; kind: string; name: string }[]>("GET", "me/workspaces", { token: tok.access });
    const ws = list.find((w) => w.kind !== "personal") ?? list[0];
    await signIn(page, { email, password: "Demo1234!" }, ws.id);
    await page.goto("/app/settings/integrations");
    await skipWelcome(page);
    await expect(page.getByRole("heading", { name: "Zapier", exact: true })).toBeVisible();
    await expect(page.getByText("API address (BASE_URL)")).toBeVisible();
    const copy = page.getByRole("button", { name: /Copy/ }).first();
    await expect(copy).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-zapier.png", fullPage: true });

    await page.goto("/app/settings/sign-in");
    const sso = page.getByRole("heading", { name: "Single sign-on (SSO)" });
    await expect(sso).toBeVisible();
    for (const l of ["Redirect address", "Issuer address", "Client ID (application ID)", "Client secret", "Email domains"]) await expect(page.getByText(l).first()).toBeVisible();
    for (const l of ["Turn single sign-on on", "Create accounts on first sign-in", "Require single sign-on"]) await expect(page.getByRole("switch", { name: l }).or(page.getByRole("checkbox", { name: l })).first()).toBeVisible();
    await page.getByRole("switch", { name: "Require single sign-on" }).or(page.getByRole("checkbox", { name: "Require single sign-on" })).first().click();
    await expect(page.getByText(/Careful: test the connection/)).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-sso-panel.png", fullPage: true });
    await page.getByRole("switch", { name: "Require single sign-on" }).or(page.getByRole("checkbox", { name: "Require single sign-on" })).first().click();

    // the login page
    const anon = await page.context().browser()!.newContext({ baseURL: WEB_URL, viewport: { width: 1280, height: 900 } });
    const a = await anon.newPage();
    const aProblems = watchPage(a, [/^4\d\d .*sso/i]);
    await a.goto("/login");
    await a.getByRole("button", { name: "Sign in with SSO" }).or(a.getByRole("link", { name: "Sign in with SSO" })).first().click();
    await expect(a.getByLabel("Work email")).toBeVisible();
    await expect(a.getByRole("button", { name: "Continue" })).toBeVisible();
    await a.getByLabel("Work email").fill("nobody");
    await a.getByRole("button", { name: "Continue" }).click();
    await expect(a.getByText("Enter your work email address.")).toBeVisible();
    await a.screenshot({ path: "e2e/artifacts/r3-login-sso.png" });
    await a.getByLabel("Work email").fill("someone@nowhere-sso.example");
    await a.getByRole("button", { name: "Continue" }).click();
    await expect(a.getByText(/Single sign-on is not set up for this email address|not set up/i).first()).toBeVisible();
    await a.screenshot({ path: "e2e/artifacts/r3-login-sso-unknown.png" });

    await a.goto("/auth/sso/callback?code=bogus&state=bogus");
    await expect(a.getByRole("heading", { name: "Single sign-on" })).toBeVisible();
    await expect(a.getByText(/start again|cancelled|not complete|another browser/i).first()).toBeVisible();
    await expect(a.getByRole("link", { name: "Back to sign in" })).toBeVisible();
    await a.screenshot({ path: "e2e/artifacts/r3-sso-callback.png" });
    await anon.close();
    expect(aProblems, aProblems.join("\n")).toEqual([]);
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("public pages: security, status, landing footer, no wallet buttons", async ({ page, browser }) => {
    test.setTimeout(240_000);
    const problems = watchPage(page);
    for (const lang of ["en", "ar"]) {
      await page.context().addCookies([{ name: "bench_lang", value: lang, url: WEB_URL }]);
      await page.goto("/security");
      await expect(page.locator("h1").first()).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
      await page.screenshot({ path: `e2e/artifacts/r3-security-${lang}.png`, fullPage: true });
    }
    await page.context().clearCookies();
    await page.goto("/");
    const foot = page.locator("footer");
    for (const href of ["/privacy", "/terms", "/pricing", "/contact", "/security", "/status", "/directory"]) await expect(foot.locator(`a[href="${href}"]`)).toBeVisible();
    await foot.locator('a[href="/status"]').click();
    await expect(page).toHaveURL(/\/status$/);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-status.png", fullPage: true });

    // a published card with no wallet set up shows no wallet buttons
    const u = await registerTyped("individual");
    const card = await buyCard(u, { extras: [], purpose: "individual" });
    const v = await browser.newContext({ baseURL: WEB_URL, viewport: { width: 1280, height: 900 } });
    const p = await v.newPage();
    await p.goto(`/c/${card.public_code}`);
    await expect(p.getByText("Save contact", { exact: true }).first()).toBeVisible();
    await p.getByText("Save contact", { exact: true }).first().click();
    await expect(p.getByText(/Add to (Apple|Google) Wallet/)).toHaveCount(0);
    await p.screenshot({ path: "e2e/artifacts/r3-save-sheet.png" });
    await v.close();
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
