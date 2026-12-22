// Single sign-on (OpenID Connect) helpers that need no browser or server: they are tested on their own.
// The flow itself is in the API (see API_CONTRACT.md, "Company single sign-on").

export const SSO_BINDING_KEY = "ilaf_sso_binding";
export const SSO_EMAIL_KEY = "ilaf_sso_email";

/** The address people must register at their identity provider as the redirect (callback) address. */
export function ssoRedirectUri(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/auth/sso/callback`;
}

/** A loose check that is good enough to show a message before asking the server. */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** A random value only this browser knows. It is sent when the sign-in starts and again when it ends, so a code sent to someone else cannot be used here. */
export function newBinding(random: (bytes: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  return Array.from(random(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface SsoCallback {
  code: string;
  state: string;
  /** The provider's own error code (for example access_denied), when it sent the person back without a code. */
  error: string;
}

export function parseCallback(search: string): SsoCallback {
  const p = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return { code: p.get("code") ?? "", state: p.get("state") ?? "", error: (p.get("error") ?? "").slice(0, 60) };
}

/** What to do with a callback address: finish the sign-in, show that the person said no, or show that the link is not complete. */
export function callbackKind(cb: SsoCallback): "finish" | "denied" | "broken" {
  if (cb.error) return cb.error === "access_denied" ? "denied" : "broken";
  return cb.code && cb.state ? "finish" : "broken";
}

export interface SsoSettings {
  configured: boolean;
  available: boolean;
  issuer: string;
  client_id: string;
  has_secret: boolean;
  domains: string[];
  enabled: boolean;
  jit_provisioning: boolean;
  enforce: boolean;
  allow_upn_fallback: boolean;
  redirect_uri: string;
  last_error: string;
  checked_at: string | null;
}

/** The domains the owner can pick: every verified domain, plus any already saved (so an old choice is never hidden). */
export function domainChoices(verified: string[], selected: string[]): { domain: string; verified: boolean }[] {
  const out = verified.map((d) => ({ domain: d, verified: true }));
  for (const d of selected) if (!verified.includes(d)) out.push({ domain: d, verified: false });
  return out;
}

export function toggleDomain(selected: string[], domain: string): string[] {
  return selected.includes(domain) ? selected.filter((d) => d !== domain) : [...selected, domain];
}

/** True when the form would lock people out in a way that is worth a second look: enforce is on and no one tested the connection. */
export function enforceNeedsWarning(enforce: boolean, wasEnforced: boolean): boolean {
  return enforce && !wasEnforced;
}

export interface SsoPerson {
  user_id: string;
  email: string;
  full_name: string;
  linked: boolean;
  first_seen_at: string | null;
  last_seen_at: string | null;
}

/** People who have signed in with SSO first, then the rest, each group by e-mail. */
export function sortPeople(people: SsoPerson[]): SsoPerson[] {
  return [...people].sort((a, b) => Number(b.linked) - Number(a.linked) || a.email.localeCompare(b.email));
}
