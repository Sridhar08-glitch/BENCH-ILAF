import { expect, test } from "@playwright/test";
import { watchPage } from "../fixtures/bench";

const pages: { path: string; heading: RegExp }[] = [
  { path: "/", heading: /./ },
  { path: "/pricing", heading: /./ },
  { path: "/status", heading: /./ },
  { path: "/directory", heading: /./ },
  { path: "/register", heading: /./ },
  { path: "/login", heading: /./ },
];

test.describe("bench: public pages", () => {
  for (const p of pages) {
    test(`${p.path} loads clean`, async ({ page }) => {
      const problems = watchPage(page);
      const res = await page.goto(p.path, { waitUntil: "networkidle" });
      expect(res?.status()).toBeLessThan(400);
      await expect(page.getByRole("heading").first()).toBeVisible();
      expect(problems, problems.join("\n")).toEqual([]);
    });
  }

  test("/pricing shows the free trial and the corporate card", async ({ page }) => {
    await page.goto("/pricing");
    await expect(page.getByText(/free trial/i).first()).toBeVisible();
    await expect(page.getByText(/corporate/i).first()).toBeVisible();
  });
});
