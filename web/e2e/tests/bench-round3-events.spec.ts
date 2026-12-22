import { expect, test } from "@playwright/test";
import { WEB_URL, signIn } from "../fixtures";
import { buyCard, registerTyped, skipWelcome, watchPage } from "../fixtures/bench";

/** "2026-12-20T17:05" in UTC, moved by some minutes. */
const utc = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString().slice(0, 16);

test.describe("bench round 3: events", () => {
  test("agenda, calendar file, live polls and questions, projector", async ({ page, browser }) => {
    test.setTimeout(420_000);
    const problems = watchPage(page);
    const u = await registerTyped("enterprise");
    await buyCard(u, { extras: ["event"], purpose: "individual" });
    await signIn(page, u);
    await page.goto("/app/events");
    await skipWelcome(page);

    // an event that is on right now, in UTC, so the live pages are open
    await page.getByRole("button", { name: "New event" }).first().click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Title").fill("Doha Live Night");
    await dlg.getByLabel("Starts").fill(utc(-20));
    await dlg.getByLabel("Ends").fill(utc(240));
    await dlg.locator("select.ltr").selectOption("UTC");
    await dlg.getByLabel(/^Place/).fill("Msheireb, Doha");
    const pub = dlg.getByRole("checkbox", { name: /public page/ });
    if (!(await pub.isChecked())) await pub.check();
    await dlg.getByRole("button", { name: "Create event" }).click();
    await expect(page.getByText("Doha Live Night").first()).toBeVisible();
    const href = (await page.getByRole("link", { name: /Open (the )?page/i }).first().getAttribute("href"))!;
    expect(href).toMatch(/^\/e\//);
    const id = href.split("/").pop()!;

    // agenda: two sessions on two days
    await page.getByRole("button", { name: /^Agenda \(0\)/ }).click();
    const ag = page.getByRole("dialog");
    await expect(ag.getByText("Times are in the event time zone: UTC.")).toBeVisible();
    async function session(title: string, starts: string, ends: string, speaker: string) {
      await ag.getByRole("button", { name: "Add a session" }).click();
      await ag.getByLabel("Title", { exact: true }).fill(title);
      await ag.getByLabel("Starts", { exact: true }).fill(starts);
      await ag.getByLabel("Ends", { exact: true }).fill(ends);
      await ag.getByLabel("Speaker").fill(speaker);
      await ag.getByRole("button", { name: "Save session" }).click();
      await expect(ag.getByText(title).first()).toBeVisible();
    }
    await session("Opening talk", utc(-10), utc(30), "Lina Speaker");
    await session("Late workshop", utc(60), utc(120), "Sami Coach");
    await page.screenshot({ path: "e2e/artifacts/r3-agenda-dialog.png" });
    await ag.getByRole("button", { name: "Close" }).first().click();
    await expect(page.getByRole("button", { name: /^Agenda \(2\)/ })).toBeVisible();

    // ---- visitor
    const visitor = await browser.newContext({ baseURL: WEB_URL, viewport: { width: 1280, height: 900 } });
    const v = await visitor.newPage();
    const vProblems = watchPage(v, [/^400 .*\/(register|questions)$/]);
    await v.goto(href);
    await expect(v.getByRole("heading", { name: "Doha Live Night" })).toBeVisible();
    await expect(v.getByRole("heading", { name: "Agenda" })).toBeVisible();
    await expect(v.getByText("Opening talk")).toBeVisible();
    await expect(v.getByText("Late workshop")).toBeVisible();
    const cal = v.getByRole("link", { name: "Add to calendar" });
    await expect(cal).toBeVisible();
    const calRes = await v.request.get((await cal.getAttribute("href"))!);
    expect(calRes.status()).toBe(200);
    expect(calRes.headers()["content-type"]).toContain("text/calendar");
    expect(await calRes.text()).toContain("BEGIN:VCALENDAR");
    await v.screenshot({ path: "e2e/artifacts/r3-event-public.png", fullPage: true });

    await v.getByLabel(/^Your name/).first().fill("Noor Attendee");
    await v.getByLabel(/^Email/).first().fill("noor.attendee@example.com");
    await v.getByRole("checkbox", { name: /I agree|agree/i }).last().check();
    await expect(async () => {
      await v.getByRole("button", { name: "Sign up" }).click();
      await expect(v.getByText("You are signed up")).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 30_000 });
    const code = (await v.locator("[class*=code], code, b").filter({ hasText: /^[A-Z0-9-]{5,}$/ }).first().innerText()).trim();

    // ---- owner: create an open poll
    await page.goto(`/app/events/${id}/live`);
    await expect(page.getByText("The event is live now.")).toBeVisible();
    await expect(page.getByText("1 person registered")).toBeVisible();
    await page.getByRole("button", { name: "New poll" }).click();
    await page.getByLabel("Question", { exact: true }).fill("Which topic next?");
    await page.getByLabel("Answer 1").fill("Design");
    await page.getByLabel("Answer 2").fill("Sales");
    await page.getByRole("button", { name: "Open now" }).click();
    await expect(page.getByText("Which topic next?").first()).toBeVisible();

    // ---- attendee: live page with the code
    await v.goto(`/e/${id}/live`);
    await v.getByLabel("Check-in code").fill(code);
    await v.getByRole("button", { name: "Join" }).click();
    await expect(v.getByText("Which topic next?")).toBeVisible();
    await v.getByRole("button", { name: /Design/ }).click();
    await expect(v.getByText("your vote")).toBeVisible();
    await expect(v.getByText(/1 vote/).first()).toBeVisible();
    await v.getByLabel("Your question for the speakers").fill("Will the slides be shared?");
    await expect(async () => {
      await v.getByRole("button", { name: "Send question" }).click();
      await expect(v.getByText("Question sent")).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 30_000 });
    await v.screenshot({ path: "e2e/artifacts/r3-live-attendee.png", fullPage: true });

    // ---- owner: the question arrives, mark answered, projector
    await expect(async () => {
      await page.reload();
      await expect(page.getByText("Will the slides be shared?")).toBeVisible({ timeout: 5000 });
    }).toPass({ timeout: 60_000 });
    await page.getByRole("button", { name: "Mark answered" }).click();
    await expect(page.locator("main").getByText("Answered").first()).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-live-owner.png", fullPage: true });
    await page.getByRole("button", { name: "Show on screen" }).first().click();
    await expect(page.getByRole("dialog", { name: "Screen for the room" })).toContainText("Which topic next?");
    await page.screenshot({ path: "e2e/artifacts/r3-live-projector.png" });
    await expect(v.getByText("Answered").first()).toBeVisible({ timeout: 60_000 });

    await visitor.close();
    expect(vProblems, vProblems.join(" | ")).toEqual([]);
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
