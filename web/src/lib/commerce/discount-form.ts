// The owner's discount-code form as pure functions: turning what was typed into the request body, or the first field that is wrong.
import type { DiscountInput } from "../api-commerce";

export interface DiscountForm {
  code: string;
  kind: "percent" | "fixed";
  value: string;
  min_order: string;
  expires_on: string;
  max_uses: string;
}

export const emptyDiscountForm: DiscountForm = { code: "", kind: "percent", value: "", min_order: "", expires_on: "", max_uses: "" };

export type DiscountField = "code" | "value" | "min_order" | "expires_on" | "max_uses";

const AMOUNT = /^\d{1,7}([.,]\d{1,2})?$/;

/** Upper case letters and digits only, at most 20: what a code may contain while it is being typed. */
export const typedCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);

const num = (raw: string) => Number(raw.trim().replace(",", "."));

export function discountBody(f: DiscountForm): { ok: true; body: DiscountInput } | { ok: false; field: DiscountField } {
  const code = typedCode(f.code);
  if (code.length < 3) return { ok: false, field: "code" };
  const value = f.value.trim();
  if (!AMOUNT.test(value) || !(num(value) > 0)) return { ok: false, field: "value" };
  if (f.kind === "percent" && (num(value) < 1 || num(value) > 90)) return { ok: false, field: "value" };
  const min = f.min_order.trim();
  if (min !== "" && !AMOUNT.test(min)) return { ok: false, field: "min_order" };
  if (f.expires_on !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(f.expires_on)) return { ok: false, field: "expires_on" };
  const uses = f.max_uses.trim();
  if (uses !== "" && !(/^\d{1,7}$/.test(uses) && Number(uses) >= 1)) return { ok: false, field: "max_uses" };
  return {
    ok: true,
    body: {
      code, kind: f.kind, value: value.replace(",", "."), min_order: min === "" ? "0" : min.replace(",", "."),
      expires_on: f.expires_on === "" ? null : f.expires_on, max_uses: uses === "" ? null : Number(uses),
    },
  };
}

/** A code is usable now when it is on, not past its last day and not used up. `today` is "YYYY-MM-DD". */
export function codeState(c: { on: boolean; expires_on: string | null; max_uses: number | null; used: number }, today: string): "on" | "off" | "expired" | "used_up" {
  if (!c.on) return "off";
  if (c.expires_on && c.expires_on < today) return "expired";
  if (c.max_uses !== null && c.used >= c.max_uses) return "used_up";
  return "on";
}
