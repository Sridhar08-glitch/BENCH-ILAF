// Verified profiles: small pure helpers shared by the public card and Discover.

/** The "Verified person" badge shows only when the API says so AND the card is not a company card (those have the company badge). */
export function showPersonBadge(card: { owner_verified?: boolean | null; brand?: unknown }): boolean {
  return card.owner_verified === true && !card.brand;
}

export type VerifyOutcome = "verified" | "missing" | "invalid";

/** What the e-mail link page should say. `error` is the API error code (or "" when the call worked). */
export function verifyOutcome(token: string, failed: boolean): VerifyOutcome {
  if (!token.trim()) return "missing";
  return failed ? "invalid" : "verified";
}
