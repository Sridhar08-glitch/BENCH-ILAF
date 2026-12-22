// The partnership proposal and suggestion calls (all behind the "network" switch: the API answers 404 while it is off).
import { call } from "@/lib/designs/api";
import type { Proposal, ProposalBox, ProposalInput, ProposalStatus, Suggestion } from "./types";

export const partnershipsApi = {
  list: (box: ProposalBox, status?: ProposalStatus) => call<{ results: Proposal[] }>("partnerships", { query: { box, status } }),
  propose: (body: ProposalInput) => call<Proposal>("partnerships", { method: "POST", body }),
  respond: (id: string, action: "accept" | "decline") => call<Proposal>(`partnerships/${id}/respond`, { method: "POST", body: { action } }),
  withdraw: (id: string) => call<Proposal>(`partnerships/${id}/withdraw`, { method: "POST" }),
  suggestions: () => call<{ results: Suggestion[] }>("network/suggestions"),
};
