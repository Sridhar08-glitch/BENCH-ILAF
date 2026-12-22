// "Do we already have this person?": the keys used to look a contact up, and the same check on a list already in memory.

const digits = (s: string) => s.replace(/\D/g, "");

/** The last 8 digits of a phone number, or "" when it has fewer than 7 digits (so +974 5555 1234 and 0097455551234 match). */
export function phoneKey(phone: string): string {
  const d = digits(phone ?? "");
  return d.length >= 7 ? d.slice(-8) : "";
}

export const emailKey = (email: string): string => (email ?? "").trim().toLowerCase();

/** What to ask the server, or null when there is nothing to look up (no valid-looking e-mail and no usable phone). */
export function duplicateQuery(f: { emails: string[]; phones: string[] }): { email?: string; phone?: string } | null {
  const email = f.emails.map(emailKey).find((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));
  const phone = f.phones.find((p) => phoneKey(p));
  if (!email && !phone) return null;
  return { ...(email ? { email } : {}), ...(phone ? { phone } : {}) };
}

/** The contacts in `list` that share the e-mail or the phone key with `probe`. */
export function findDuplicates<T extends { email: string; phone: string }>(list: T[], probe: { email?: string; phone?: string }): T[] {
  const e = emailKey(probe.email ?? "");
  const p = phoneKey(probe.phone ?? "");
  return list.filter((c) => (!!e && emailKey(c.email) === e) || (!!p && phoneKey(c.phone) === p));
}
