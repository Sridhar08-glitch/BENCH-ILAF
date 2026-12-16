import { describe, expect, it } from "vitest";
import { isUnpublished, ownerBlock, screenFor, type CardLookup } from "./card-lookup";

const base: CardLookup = {
  id: "c1", workspace_id: "w1", name: "Ann", status: "draft", state: "hidden", can_publish: true, publish_blocker: null,
  public_url: "https://x.test/c/abc", workspace_kind: "personal", role: "owner",
};

describe("screenFor", () => {
  it("shows the plain screen when there is no lookup answer", () => {
    expect(screenFor(null)).toEqual({ kind: "missing" });
  });
  it("shows the owner note for a draft that can be published", () => {
    expect(screenFor(base)).toEqual({ kind: "ownerDraft", id: "c1", name: "Ann", block: "none" });
  });
  it("keeps the plain screen for a card that is not a draft", () => {
    expect(screenFor({ ...base, status: "suspended", can_publish: false })).toEqual({ kind: "missing" });
    expect(screenFor({ ...base, status: "published", state: "live" })).toEqual({ kind: "missing" });
  });
});

describe("ownerBlock", () => {
  const blocked = (code: string, extra: Partial<CardLookup> = {}) => ownerBlock({ ...base, can_publish: false, publish_blocker: code, ...extra });
  it("says plan for a personal plan or a company owner", () => {
    expect(blocked("subscription_required")).toBe("plan");
    expect(blocked("subscription_required", { workspace_kind: "company", role: "owner" })).toBe("plan");
  });
  it("says company for a member of a company with no plan", () => {
    expect(blocked("subscription_required", { workspace_kind: "company", role: "admin" })).toBe("company");
    expect(blocked("subscription_required", { workspace_kind: "company", role: "employee" })).toBe("company");
  });
  it("maps the other codes", () => {
    expect(blocked("validation_error")).toBe("name");
    expect(blocked("forbidden")).toBe("admin");
    expect(blocked("something_else")).toBe("other");
    expect(ownerBlock(base)).toBe("none");
  });
});

describe("isUnpublished", () => {
  it("is true for drafts only", () => {
    expect(isUnpublished({ status: "draft" })).toBe(true);
    expect(isUnpublished({ status: "published" })).toBe(false);
    expect(isUnpublished({ status: "suspended" })).toBe(false);
  });
});
