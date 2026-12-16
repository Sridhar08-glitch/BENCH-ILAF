import { describe, expect, it } from "vitest";
import type { EnterpriseFeature } from "@/lib/types";
import { ENTERPRISE_FEATURES, homeSections, missingFeatures, planKind } from "./plan";

const all = () => true;
const none = () => false;
const only = (...f: EnterpriseFeature[]) => (x: EnterpriseFeature) => f.includes(x);

describe("planKind", () => {
  it("gives an employee the employee dashboard on every plan", () => {
    expect(planKind({ isManager: false, isCompany: true, has: all })).toBe("employee");
    expect(planKind({ isManager: false, isCompany: true, has: none })).toBe("employee");
    expect(planKind({ isManager: false, isCompany: false, has: none })).toBe("employee");
  });
  it("calls a manager of a personal workspace Personal, whatever the feature list says", () => {
    expect(planKind({ isManager: true, isCompany: false, has: all })).toBe("personal");
    expect(planKind({ isManager: true, isCompany: false, has: none })).toBe("personal");
  });
  it("tells Company from Enterprise by the Enterprise features of the subscription", () => {
    expect(planKind({ isManager: true, isCompany: true, has: none })).toBe("company");
    expect(planKind({ isManager: true, isCompany: true, has: all })).toBe("enterprise");
    expect(planKind({ isManager: true, isCompany: true, has: only("custom_domain") })).toBe("enterprise");
  });
});

describe("missingFeatures", () => {
  it("lists every Enterprise feature a Company plan lacks, in display order", () => {
    expect(missingFeatures(none)).toEqual([...ENTERPRISE_FEATURES]);
  });
  it("lists only the missing ones, and nothing on Enterprise", () => {
    expect(missingFeatures(only("departments", "directory"))).toEqual(["field_rules", "activity_log", "custom_domain", "sign_in_rules", "integrations"]);
    expect(missingFeatures(all)).toEqual([]);
  });
  it("covers the seven features the product has", () => {
    expect(new Set(ENTERPRISE_FEATURES).size).toBe(7);
  });
});

describe("homeSections", () => {
  it("shows the team suggestion and the plan upsell to a personal owner only", () => {
    expect(homeSections("personal")).toMatchObject({ teamPrompt: true, personalUpsell: true, approvals: false, enterpriseTeaser: false, employeeHome: false });
  });
  it("shows approvals and the Enterprise teaser on the Company plan", () => {
    expect(homeSections("company")).toMatchObject({ teamPrompt: false, approvals: true, enterpriseTeaser: true, personalUpsell: false });
  });
  it("shows approvals but no teaser on Enterprise", () => {
    expect(homeSections("enterprise")).toMatchObject({ approvals: true, enterpriseTeaser: false, personalUpsell: false, teamPrompt: false });
  });
  it("gives an employee their own card home only", () => {
    expect(homeSections("employee")).toEqual({ teamPrompt: false, approvals: false, personalUpsell: false, enterpriseTeaser: false, employeeHome: true });
  });
});
