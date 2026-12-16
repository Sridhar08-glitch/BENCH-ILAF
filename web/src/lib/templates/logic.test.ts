import { describe, expect, it } from "vitest";
import type { DesignTemplate } from "@/lib/types";
import { applyCount, audienceText, audiencesOffered, bodyOf, designOf, formOf, formProblems, lockedByTemplate, sortTemplates, templateDesign } from "./logic";

const design = { face: 5, custom_face: null, colour: 2, below: 3, intro: 4, top: 338, font: "playfair", size: 110, brand_colors: true, foot: false };
const tpl = (o: Partial<DesignTemplate> = {}): DesignTemplate => ({
  id: "t1", name: "Look", design, audience: "none", department: null, locked: false, members: null, created_at: "", updated_at: "", ...o,
});

describe("template form", () => {
  it("starts empty and reads a template", () => {
    expect(formOf(null)).toEqual({ name: "", audience: "none", department_id: "", locked: false });
    expect(formOf(tpl({ audience: "department", department: { id: "d1", name: "Sales" }, locked: true }))).toEqual({ name: "Look", audience: "department", department_id: "d1", locked: true });
  });
  it("names the problems", () => {
    expect(formProblems({ name: " ", audience: "none", department_id: "", locked: false }).name).toBe("brand.tplNeedName");
    expect(formProblems({ name: "A", audience: "department", department_id: "", locked: false }).department).toBe("brand.tplNeedDept");
    expect(formProblems({ name: "A", audience: "none", department_id: "", locked: true }).locked).toBe("brand.tplLockNeedsAudience");
    expect(formProblems({ name: "A", audience: "company", department_id: "", locked: true })).toEqual({});
  });
  it("sends a clean body", () => {
    expect(bodyOf({ name: " A ", audience: "company", department_id: "d1", locked: true }, null)).toEqual({ name: "A", audience: "company", department_id: null, locked: true });
    expect(bodyOf({ name: "A", audience: "none", department_id: "", locked: true }, null).locked).toBe(false);
    expect(bodyOf({ name: "A", audience: "department", department_id: "d1", locked: false }, null).department_id).toBe("d1");
    expect(bodyOf({ name: "A", audience: "none", department_id: "", locked: false }, templateDesign(design), "c1")).toMatchObject({ from_card_id: "c1" });
    expect(bodyOf({ name: "A", audience: "none", department_id: "", locked: false }, templateDesign(design), "c1").design).toBeUndefined();
  });
});

describe("template helpers", () => {
  it("keeps only the template keys", () => {
    expect(templateDesign({ ...design, photo: false, extra: 1 })).toEqual(design);
  });
  it("makes an editor design with the page style and the photo switch", () => {
    const d = designOf(tpl());
    expect(d.top).toBe(338);
    expect(d.photo).toBe(true);
    expect(designOf(tpl(), false).photo).toBe(false);
  });
  it("reads the audience", () => {
    expect(audienceText(tpl()).key).toBe("brand.tplForNone");
    expect(audienceText(tpl({ audience: "company" })).key).toBe("brand.tplForCompany");
    expect(audienceText(tpl({ audience: "department", department: { id: "d", name: "Sales" } }))).toEqual({ key: "brand.tplForDept", values: { name: "Sales" } });
  });
  it("lists locked templates first", () => {
    const list = sortTemplates([tpl({ id: "a", name: "B" }), tpl({ id: "b", name: "A", locked: true }), tpl({ id: "c", name: "C", locked: true })]);
    expect(list.map((t) => t.id)).toEqual(["b", "c", "a"]);
  });
  it("counts who an apply reaches", () => {
    expect(applyCount(tpl(), 12)).toBe(12);
    expect(applyCount(tpl({ audience: "department", members: 3 }), 12)).toBe(3);
  });
  it("knows a card is locked by a template", () => {
    expect(lockedByTemplate({ design_lock: { template_id: "t", template_name: "N" } })).toBe(true);
    expect(lockedByTemplate({ design_lock: null })).toBe(false);
    expect(lockedByTemplate(undefined)).toBe(false);
  });
  it("offers departments only with the feature", () => {
    expect(audiencesOffered(false)).toEqual(["none", "company"]);
    expect(audiencesOffered(true)).toContain("department");
  });
});
