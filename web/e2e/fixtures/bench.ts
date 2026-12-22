import type { Page } from "@playwright/test";
import { PASSWORD, api, remember, uniqueEmail, type TestUser } from "./api";
import { dismissWelcome } from "./api";

export type AccountType = "individual" | "home_business" | "company" | "enterprise";

/** Registers an account of a given type straight through the API (the plan stays on the free trial). */
export async function registerTyped(type: AccountType, tag = type): Promise<TestUser & { type: AccountType }> {
  const email = uniqueEmail(tag);
  const name = "Bench Tester";
  const { data } = await api<{ access: string; refresh: string }>("POST", "auth/register", {
    body: { email, password: PASSWORD, full_name: name, account_type: type },
  });
  remember(email);
  const { data: list } = await api<{ id: string; kind: string }[]>("GET", "me/workspaces", { token: data.access });
  const personal = list.find((w) => w.kind === "personal");
  if (!personal) throw new Error("no personal workspace");
  const user = { email, password: PASSWORD, name, access: data.access, refresh: data.refresh, ws: personal.id, type };
  await dismissWelcome(user);
  return user;
}

/** Collects console errors and failed requests of a page, so a test can assert there are none. */
export function watchPage(page: Page, extraIgnore: RegExp[] = []) {
  // staff/me answers 404 for everybody who is not staff (the shell asks once for the staff shortcut): expected.
  const ignore = [/api\/proxy\/staff\/me/, ...extraIgnore];
  const problems: string[] = [];
  const skip = (text: string) => ignore.some((r) => r.test(text));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/Failed to load resource/.test(t)) return; // reported with its URL by the response listener below
    if (!skip(t)) problems.push(`console: ${t}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = r.url();
    if (r.status() >= 400 && !/_next\/|favicon|\.map$/.test(u) && !skip(`${r.status()} ${u}`)) problems.push(`http ${r.status()} ${u}`);
  });
  page.on("requestfailed", (r) => {
    const u = r.url();
    if (/_next\/|favicon|\/_vercel|analytics|ERR_ABORTED/.test(`${u} ${r.failure()?.errorText}`)) return;
    if (!skip(u)) problems.push(`failed ${u} ${r.failure()?.errorText}`);
  });
  return problems;
}

/** Closes the first-run welcome dialog if it is showing. */
export async function skipWelcome(page: Page) {
  const skip = page.getByRole("button", { name: "Skip for now" });
  if (await skip.isVisible({ timeout: 4000 }).catch(() => false)) await skip.click();
}

/**
 * Pays for a new card with the given extras through the development path (personal plans are no longer sold; a card is bought
 * one by one with its extras). Returns the card, already paid and published.
 */
export async function buyCard(user: TestUser, opts: { name?: string; extras?: string[]; purpose?: "home_business" | "individual"; whatsapp?: string } = {}) {
  const { data } = await api<{ card_id: string }>("POST", `workspaces/${user.ws}/card-purchases`, {
    token: user.access,
    body: { name: opts.name ?? "Sweet Home Bakery", purpose: opts.purpose ?? "home_business", extras: opts.extras ?? [] },
  });
  const { data: card } = await api<{ id: string; public_code: string; slug: string }>("GET", `cards/${data.card_id}`, { token: user.access });
  if (opts.whatsapp) {
    await api("PATCH", `cards/${card.id}`, { token: user.access, body: { items: [{ kind: "WhatsApp", value: opts.whatsapp, label: "WhatsApp" }, { kind: "Email", value: user.email }] } });
  }
  await api("POST", `cards/${card.id}/publish`, { token: user.access, expect: [200, 201, 204, 400] });
  const { data: after } = await api<{ id: string; public_code: string; slug: string; status: string }>("GET", `cards/${card.id}`, { token: user.access });
  return after;
}
