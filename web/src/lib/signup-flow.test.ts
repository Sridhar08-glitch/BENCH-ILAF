import { describe, expect, it } from "vitest";
import { needsCompany } from "@/components/app/CreateCompanyCard";
import { recommendedPlanCode } from "@/components/billing/PlanChooser";
import { needsCompanyName } from "./account-types";
import { WORKSPACE_STORE, rememberWorkspace } from "./workspace-pick";

describe("sign-up asks for a company name only for Company and Enterprise", () => {
  it("says which types", () => {
    expect(needsCompanyName("company")).toBe(true);
    expect(needsCompanyName("enterprise")).toBe(true);
    expect(needsCompanyName("individual")).toBe(false);
    expect(needsCompanyName("home_business")).toBe(false);
  });
});

describe("the workspace opened after sign-up", () => {
  it("is remembered under the app's key", () => {
    const saved: Record<string, string> = {};
    rememberWorkspace("ws-1", { setItem: (k, v) => { saved[k] = v; } });
    expect(saved[WORKSPACE_STORE]).toBe("ws-1");
  });
  it("does nothing without an id and survives a storage that throws", () => {
    const saved: Record<string, string> = {};
    rememberWorkspace(undefined, { setItem: (k, v) => { saved[k] = v; } });
    expect(saved).toEqual({});
    expect(() => rememberWorkspace("ws-2", { setItem: () => { throw new Error("blocked"); } })).not.toThrow();
  });
});

describe("the plan shown first", () => {
  it("follows the account type", () => {
    expect(recommendedPlanCode("individual", "personal")).toBe("professional");
    expect(recommendedPlanCode(undefined, "personal")).toBe("professional");
    expect(recommendedPlanCode("home_business", "personal")).toBe("starter");
    expect(recommendedPlanCode("company", "company")).toBe("team");
    expect(recommendedPlanCode("enterprise", "company")).toBe("team");
  });
  it("has no single answer for a Company or Enterprise account that has no company yet", () => {
    expect(recommendedPlanCode("company", "personal")).toBeNull();
    expect(recommendedPlanCode("enterprise", "personal")).toBeNull();
  });
});

describe("the create-your-company card", () => {
  it("shows for a Company or Enterprise account with no company", () => {
    expect(needsCompany("company", ["personal"])).toBe(true);
    expect(needsCompany("enterprise", ["personal"])).toBe(true);
  });
  it("stays away once a company exists or for the other types", () => {
    expect(needsCompany("company", ["personal", "company"])).toBe(false);
    expect(needsCompany("individual", ["personal"])).toBe(false);
    expect(needsCompany("home_business", ["personal"])).toBe(false);
    expect(needsCompany(undefined, ["personal"])).toBe(false);
  });
});
