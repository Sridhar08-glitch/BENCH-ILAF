// The staff side of Network: reports, listings, bans and numbers. Every call carries the staff token (English screens only).
import { ApiError } from "@/lib/api";
import { call } from "@/lib/designs/api";
import { sa } from "@/lib/staff-admin/api";
import type { StaffListing, StaffReport, StaffStats } from "./types";

type Q = Record<string, string | undefined>;
const get = <T,>(path: string, query?: Q) => call<T>(path, { staff: true, query });
const send = <T,>(method: string, path: string, body?: unknown) => call<T>(path, { staff: true, method, body: body ?? {} });

/** A person is given as an e-mail or as an id: an e-mail is looked up in the staff people search first. */
export async function resolveUser(input: string): Promise<string> {
  const v = input.trim();
  if (!v.includes("@")) return v;
  const found = await sa.people({ q: v.toLowerCase(), limit: "5" });
  const hit = found.results.find((p) => p.email.toLowerCase() === v.toLowerCase());
  if (!hit) throw new ApiError(404, "not_found", "No account has that e-mail.");
  return hit.id;
}

export const networkStaff = {
  stats: () => get<StaffStats>("staff/network/stats"),
  reports: (status: string) => get<{ results: StaffReport[] }>("staff/network/reports", { status }),
  dismiss: (id: string, note: string) => send<unknown>("POST", `staff/network/reports/${id}/dismiss`, { note }),
  action: (id: string, action: "hide_listing" | "ban_user" | "none", note: string) => send<unknown>("POST", `staff/network/reports/${id}/action`, { action, note }),
  listings: (state: string, q: string) => get<{ results: StaffListing[] }>("staff/network/listings", { state: state || undefined, q: q || undefined }),
  setListing: (cardId: string, state: "ok" | "hidden", note?: string) => send<unknown>("PATCH", `staff/network/listings/${cardId}`, { state, note }),
  ban: async (who: string, note: string) => send<unknown>("POST", `staff/network/users/${encodeURIComponent(await resolveUser(who))}/ban`, { note }),
  unban: async (who: string, note: string) => send<unknown>("POST", `staff/network/users/${encodeURIComponent(await resolveUser(who))}/unban`, { note }),
};
