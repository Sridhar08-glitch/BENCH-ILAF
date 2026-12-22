import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

/** A tiny valid one-page PDF in a temp folder. */
export function makePdf(name = "guide.pdf"): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "round3-"));
  const file = path.join(dir, name);
  const body = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF\n";
  writeFileSync(file, body);
  return file;
}

/** Opens a product row on the owner's Products page by its title. */
export async function openProduct(page: Page, title: string) {
  const btn = page.locator("main").getByRole("button", { name: new RegExp(`^${title}`) }).first();
  await expect(btn).toBeVisible();
  if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
}

/** Runs Python in the dev backend's Django shell (reads, and the few writes a test needs, in the dev database). */
export function shell(code: string): string {
  const backend = "C:/hope/Cardfolio/backend";
  return execFileSync(`${backend}/.venv/Scripts/python.exe`, ["manage.py", "shell", "-c", code], { cwd: backend, encoding: "utf8" }).trim();
}

import { api, type TestUser } from "./api";

/** Adds a products block and products to a card through the API; returns the product ids by title. */
export async function addProductsApi(user: TestUser, cardId: string, products: { title: string; price: string }[]): Promise<Record<string, string>> {
  const { data: sec } = await api<{ id: string }>("POST", `cards/${cardId}/sections`, { token: user.access, body: { kind: "products", data: { title: "", layout: "grid" } } });
  const ids: Record<string, string> = {};
  let order = 0;
  for (const p of products) {
    const { data } = await api<{ id: string }>("POST", `cards/${cardId}/products`, { token: user.access, body: { title: p.title, price: p.price, section_id: sec.id, order: order++ } });
    ids[p.title] = data.id;
  }
  return ids;
}

/** A buyer's order straight through the public API (the server wants the form to have been open for a few seconds). */
export async function placeOrderApi(code: string, productId: string, buyer: { name: string; phone: string; email?: string; marketing_ok?: boolean }): Promise<string> {
  const { data } = await api<{ number: string }>("POST", `public/cards/${code}/orders`, {
    body: { items: [{ product_id: productId, qty: 1 }], payment_method: "cod", consent: true, opened_at: Date.now() - 20_000, website_url: "", address: "West Bay, Doha", ...buyer },
  });
  return data.number;
}
