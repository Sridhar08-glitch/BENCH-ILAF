import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { signIn } from "../fixtures";
import { watchPage } from "../fixtures/bench";

// Uses the seeded development account staff@bench.demo (password Demo1234!) and its authenticator secret through the backend helper.
const backend = path.resolve(__dirname, "..", "..", "..", "backend");
function staffCode(): string {
  const py = path.join(backend, ".venv", "Scripts", "python.exe");
  const out = execFileSync(py, ["manage.py", "shell", "-c", "exec(open('dev_staff_code.py', encoding='utf-8').read())"], { cwd: backend }).toString();
  return out.match(/(\d{6})/)![1];
}

test.describe("bench: staff area", () => {
  test("sign in with the code, plans editor and people filter", async ({ page }) => {
    test.setTimeout(240_000);
    test.skip(!process.env.E2E_STAFF, "set E2E_STAFF=1 (needs the seeded staff@bench.demo account and the backend folder)");
    const problems = watchPage(page, [/\/staff\/(me|auth|support-view)/]);
    await signIn(page, { email: "staff@bench.demo", password: "Demo1234!" });
    await page.goto("/staff");
    const code = page.locator("input[autocomplete=one-time-code]");
    if (await code.isVisible({ timeout: 8000 }).catch(() => false)) {
      await code.fill(staffCode());
      await page.locator("form button.btn, form button[type=submit]").first().click();
    }
    await expect(page.getByRole("complementary", { name: "Staff sidebar" })).toBeVisible();
    await page.goto("/staff/billing");
    await page.waitForTimeout(3000);
    await page.locator("main").getByText("Plans", { exact: true }).last().click();
    await page.waitForTimeout(2500);
    // the editor opens with its feature checkboxes
    await page.getByRole("row", { name: /^starter/ }).getByRole("button", { name: "Edit" }).click();
    const dlg = page.getByRole("dialog");
    await expect(dlg.getByRole("checkbox", { name: /^store / })).toBeChecked();
    await expect(dlg.getByRole("checkbox", { name: /^network / })).not.toBeChecked();
    await dlg.getByRole("button", { name: "Cancel" }).click();

    // switch Starter, Professional and Growth on sale (they were off in the development database)
    for (const code of ["starter", "professional", "growth"]) {
      await page.getByRole("row", { name: new RegExp(`^${code}`) }).getByRole("button", { name: "Edit" }).click();
      const sale = page.getByRole("dialog").getByRole("checkbox", { name: /^On sale/ });
      if (!(await sale.isChecked())) await sale.check();
      await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("row", { name: new RegExp(`^${code}`) })).toContainText(/YesNoYes/);
    }

    await page.goto("/staff/people");
    await page.waitForTimeout(2500);
    const filter = page.getByLabel("Account type");
    await filter.selectOption({ label: "Home business" });
    await page.waitForTimeout(2500);
    const rows = page.getByRole("button", { name: /e2e-.*@example\.com/ });
    expect(await rows.count()).toBeGreaterThan(0);
    await page.screenshot({ path: "e2e/artifacts/staff-people.png", fullPage: true });
    for (const t of await rows.allInnerTexts()) expect(t).not.toMatch(/e2e-(company|enterprise)-/);
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
