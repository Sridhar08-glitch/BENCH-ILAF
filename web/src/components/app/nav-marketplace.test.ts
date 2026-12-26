import { describe, expect, it } from "vitest";
import { navItems } from "./nav";
import { destinations } from "./palette";

const base = { isCompany: false, directory: true };
// The Marketplace is a tab of the one Network entry: the entry leads there, or covers it, when the switch is on.
const has = (items: { href: string; alsoActive?: string[] }[]) => items.some((n) => n.href === "/app/marketplace" || (n.alsoActive ?? []).includes("/app/marketplace"));

describe("the Marketplace entry", () => {
  it("is in the menu of a manager and of an employee once the product team switches it on, on any plan", () => {
    expect(has(navItems({ ...base, isManager: true, marketplace: true }))).toBe(true);
    expect(has(navItems({ ...base, isManager: false, marketplace: true }))).toBe(true);
    // a plan with no features at all (the free trial) still gets it: browsing is open to everyone
    expect(has(navItems({ ...base, isManager: true, marketplace: true, features: [] }))).toBe(true);
    // a plan without any hub feature leads straight to the Marketplace
    expect(navItems({ ...base, isManager: true, marketplace: true, features: [] }).find((n) => n.label === "shell.navNetwork")?.href).toBe("/app/marketplace");
    expect(has(navItems({ ...base, isCompany: true, isManager: true, marketplace: true }))).toBe(true);
  });
  it("is hidden while the switch is off or unknown", () => {
    expect(has(navItems({ ...base, isManager: true }))).toBe(false);
    expect(has(navItems({ ...base, isManager: true, marketplace: false }))).toBe(false);
  });
  it("is in the command palette only when on", () => {
    const on = destinations({ ...base, isManager: true, customDesigns: false, marketplace: true });
    const off = destinations({ ...base, isManager: true, customDesigns: false });
    expect(on.some((d) => d.id === "marketplace")).toBe(true);
    expect(off.some((d) => d.id === "marketplace")).toBe(false);
  });
});
