import { describe, expect, it } from "vitest";
import { orderProposals, partnershipNotices, proposalActions, reasonKeys } from "./helpers";
import type { Proposal } from "./types";

const prop = (id: string, status: Proposal["status"], created_at: string, direction: Proposal["direction"] = "received"): Proposal => ({
  id, kind: "partnership", status, title: id, message: "", direction, created_at, responded_at: null,
  other: { user_id: "u", card_id: null, slug: null, public_url: null, name: "A", title: "", company: "", photo_url: null },
});

describe("suggestion reasons", () => {
  it("gives short chip texts, strongest first, each once", () => {
    expect(reasonKeys(["trending", "same_city", "same_industry", "same_city"])).toEqual(["network.sgIndustry", "network.sgCity", "network.sgTrending"]);
    expect(reasonKeys(["same_country"])).toEqual(["network.sgCountry"]);
  });
  it("ignores reasons it does not know and a missing list", () => {
    expect(reasonKeys(["same_hobby"])).toEqual([]);
    expect(reasonKeys(undefined)).toEqual([]);
    expect(reasonKeys(null)).toEqual([]);
  });
});

describe("proposal buttons", () => {
  it("lets the recipient accept or decline a waiting proposal and the sender withdraw it", () => {
    expect(proposalActions({ direction: "received", status: "pending" })).toEqual(["accept", "decline"]);
    expect(proposalActions({ direction: "sent", status: "pending" })).toEqual(["withdraw"]);
  });
  it("has no button once it was answered", () => {
    for (const status of ["accepted", "declined", "withdrawn"] as const) {
      expect(proposalActions({ direction: "received", status })).toEqual([]);
      expect(proposalActions({ direction: "sent", status })).toEqual([]);
    }
  });
  it("shows waiting proposals first, newest first inside each group", () => {
    const list = [prop("a", "accepted", "2026-12-05T00:00:00Z"), prop("b", "pending", "2026-12-01T00:00:00Z"), prop("c", "pending", "2026-12-03T00:00:00Z"), prop("d", "declined", "2026-12-09T00:00:00Z")];
    expect(orderProposals(list).map((p) => p.id)).toEqual(["c", "b", "d", "a"]);
  });
});

describe("partnership notices of the bell", () => {
  const notice = (id: number, kind: string, event: string, read = false, created_at = "2026-12-20T10:00:00Z") => ({ id, kind, data: { event }, created_at, read });
  it("words a received and an accepted proposal", () => {
    const out = partnershipNotices([notice(1, "partnership", "proposal_received"), notice(2, "partnership", "proposal_accepted", false, "2026-12-20T11:00:00Z")]);
    expect(out.map((n) => [n.id, n.key])).toEqual([[2, "network.ptBellAccepted"], [1, "network.ptBellReceived"]]);
  });
  it("leaves out read notices, other kinds and unknown events", () => {
    expect(partnershipNotices([notice(1, "partnership", "proposal_received", true), notice(2, "network_request", "x"), notice(3, "partnership", "other")])).toEqual([]);
    expect(partnershipNotices(undefined)).toEqual([]);
  });
});
