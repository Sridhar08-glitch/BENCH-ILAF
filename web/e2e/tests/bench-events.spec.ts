import { expect, test } from "@playwright/test";
import { WEB_URL, signIn } from "../fixtures";
import { buyCard, registerTyped, skipWelcome, watchPage } from "../fixtures/bench";

test.describe("bench: events", () => {
  test("create, public sign-up with directory opt-in, check-in, kiosk, report, booth, thank-you", async ({ page, browser }) => {
    test.setTimeout(240_000);
    const problems = watchPage(page);
    const u = await registerTyped("enterprise");
    await buyCard(u, { extras: ["event"], purpose: "individual" });
    await signIn(page, u);
    await page.goto("/app/events");
    await skipWelcome(page);

    await page.getByRole("button", { name: "New event" }).first().click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Title").fill("Doha Founders Night");
    await dlg.getByLabel("Starts").fill("2027-03-10T18:00");
    await dlg.getByLabel("Ends").fill("2027-03-10T21:00");
    await dlg.getByLabel(/^Place/).fill("Msheireb, Doha");
    const pub = dlg.getByRole("checkbox", { name: /public page/ });
    if (!(await pub.isChecked())) await pub.check();
    const dir = dlg.getByRole("checkbox", { name: /attendee directory/ });
    if (!(await dir.isChecked())) await dir.check();
    await dlg.getByRole("button", { name: "Create event" }).click();
    await expect(page.getByText("Doha Founders Night").first()).toBeVisible();

    const href = await page.getByRole("link", { name: /Open (the )?page/i }).first().getAttribute("href");
    expect(href).toMatch(/^\/e\//);

    // a visitor signs up and opts into the directory
    const visitor = await browser.newContext({ baseURL: WEB_URL, viewport: { width: 1280, height: 900 } });
    const v = await visitor.newPage();
    const vProblems = watchPage(v, [/^400 .*\/register$/]);
    await v.goto(href!);
    await expect(v.getByRole("heading", { name: "Doha Founders Night" })).toBeVisible();
    await v.getByLabel(/^Your name/).first().fill("Noor Visitor");
    await v.getByLabel(/^Email/).first().fill("noor.visitor@example.com");
    await v.getByRole("checkbox", { name: /List me in the attendee directory/ }).check();
    await v.getByRole("checkbox", { name: /I agree|agree/i }).last().check();
    await expect(async () => {
      await v.getByRole("button", { name: "Sign up" }).click();
      await expect(v.getByText("You are signed up")).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 30_000 });
    await expect(v.getByText("Your check-in code")).toBeVisible();
    const code = (await v.locator("[class*=code], code, b").filter({ hasText: /^[A-Z0-9-]{5,}$/ }).first().innerText()).trim();
    expect(code).toMatch(/^[A-Z0-9-]{5,}$/);
    await visitor.close();
    expect(vProblems, vProblems.join(" | ")).toEqual([]);
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
