// Who may change the plan: only an owner or an admin. A member who has just the `view_billing` flag reads the plan, invoices and billing profile.
import type { Role } from "@/lib/types";

export function canChangeBilling(role: Role): boolean {
  return role === "owner" || role === "admin";
}
