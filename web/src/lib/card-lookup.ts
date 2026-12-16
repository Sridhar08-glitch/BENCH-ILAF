// What the public card page shows when the public API says "not found": the generic screen for everyone, or a private note for
// the person who may edit that card (a draft they just made a link for). Pure decisions, so they are tested without a server.

/** The answer of GET cards/lookup (only ever sent to a person who may edit the card). */
export interface CardLookup {
  id: string;
  workspace_id: string;
  name: string;
  status: "draft" | "published" | "suspended";
  state: "hidden" | "live" | "paused" | "suspended";
  can_publish: boolean;
  publish_blocker: string | null;
  public_url: string;
  workspace_kind: "personal" | "company";
  role: "owner" | "admin" | "employee";
}

/** Why a draft cannot be published right now, in the words of one text each. */
export type OwnerBlock = "none" | "plan" | "company" | "admin" | "name" | "other";

export type NotFoundScreen =
  | { kind: "missing" }
  | { kind: "ownerDraft"; id: string; name: string; block: OwnerBlock };

export function ownerBlock(l: Pick<CardLookup, "can_publish" | "publish_blocker" | "workspace_kind" | "role">): OwnerBlock {
  if (l.can_publish || !l.publish_blocker) return "none";
  if (l.publish_blocker === "subscription_required") return l.workspace_kind === "company" && l.role !== "owner" ? "company" : "plan";
  if (l.publish_blocker === "validation_error") return "name";
  if (l.publish_blocker === "forbidden") return "admin";
  return "other";
}

/** Which screen follows an unknown card: the note for the owner of a draft, else the plain "not available". */
export function screenFor(lookup: CardLookup | null): NotFoundScreen {
  if (!lookup || lookup.status !== "draft") return { kind: "missing" };
  return { kind: "ownerDraft", id: lookup.id, name: lookup.name, block: ownerBlock(lookup) };
}

/** True when a person may need a warning before sharing the link of this card. */
export function isUnpublished(card: { status: string }): boolean {
  return card.status === "draft";
}
