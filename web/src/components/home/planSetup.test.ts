import { describe, expect, it } from "vitest";
import { EMPTY_FACTS, companySteps, enterpriseSteps, nextStep, planSteps, stepsDone, type PlanFacts } from "./planSetup";

const facts = (over: Partial<PlanFacts> = {}): PlanFacts => ({ ...EMPTY_FACTS, ...over });
const doneIds = (steps: { id: string; done: boolean }[]) => steps.filter((s) => s.done).map((s) => s.id);

describe("company checklist", () => {
  it("lists brand, invite and first lead, all open for a new company", () => {
    const steps = companySteps(EMPTY_FACTS);
    expect(steps.map((s) => s.id)).toEqual(["company-brand", "invite", "first-lead"]);
    expect(doneIds(steps)).toEqual([]);
    expect(nextStep(steps)?.id).toBe("company-brand");
  });

  it("counts the brand as done with a logo or with colours", () => {
    expect(doneIds(companySteps(facts({ brandLogo: true })))).toEqual(["company-brand"]);
    expect(doneIds(companySteps(facts({ brandColours: true })))).toEqual(["company-brand"]);
  });

  it("counts an invite as done once anyone else is on the team, and a lead once one arrived", () => {
    expect(doneIds(companySteps(facts({ teamSize: 1, leads: 3 })))).toEqual(["invite", "first-lead"]);
    expect(nextStep(companySteps(facts({ teamSize: 1, leads: 3 })))?.id).toBe("company-brand");
  });

  it("has no next step when everything is done", () => {
    const steps = companySteps(facts({ brandLogo: true, teamSize: 2, leads: 1 }));
    expect(nextStep(steps)).toBeNull();
    expect(stepsDone(steps)).toBe(3);
  });
});

describe("enterprise checklist", () => {
  it("lists departments, directory, integrations, domain and activity log", () => {
    expect(enterpriseSteps(EMPTY_FACTS).map((s) => s.id)).toEqual(["departments", "directory", "integrations", "domain", "activity"]);
  });

  it("reads each rule from its own fact", () => {
    expect(doneIds(enterpriseSteps(facts({ departments: 2 })))).toEqual(["departments"]);
    expect(doneIds(enterpriseSteps(facts({ directoryEnabled: true })))).toEqual(["directory"]);
    expect(doneIds(enterpriseSteps(facts({ webhooks: 1 })))).toEqual(["integrations"]);
    expect(doneIds(enterpriseSteps(facts({ customDomain: "cards.northgate.com" })))).toEqual(["domain"]);
    expect(doneIds(enterpriseSteps(facts({ auditEvents: 4 })))).toEqual(["activity"]);
  });

  it("does not count a domain that is not verified yet (null) or an empty one", () => {
    expect(doneIds(enterpriseSteps(facts({ customDomain: null })))).toEqual([]);
    expect(doneIds(enterpriseSteps(facts({ customDomain: "" })))).toEqual([]);
  });

  it("every step points inside the dashboard", () => {
    for (const s of [...companySteps(EMPTY_FACTS), ...enterpriseSteps(EMPTY_FACTS)]) expect(s.href).toMatch(/^\/app\//);
  });
});

describe("planSteps", () => {
  it("picks the list by plan kind", () => {
    expect(planSteps("company", EMPTY_FACTS)).toHaveLength(3);
    expect(planSteps("enterprise", EMPTY_FACTS)).toHaveLength(5);
  });
});

describe("planSteps with the plan's features", () => {
  it("lists only the steps whose screens the plan has", () => {
    expect(planSteps("company", EMPTY_FACTS, []).map((s) => s.id)).toEqual(["first-lead"]);
    expect(planSteps("company", EMPTY_FACTS, ["brand"]).map((s) => s.id)).toEqual(["company-brand", "first-lead"]);
    expect(planSteps("enterprise", EMPTY_FACTS, ["integrations_basic"]).map((s) => s.id)).toEqual(["directory", "integrations", "domain", "activity"]);
    expect(planSteps("company", EMPTY_FACTS, undefined)).toHaveLength(3);
  });
});
