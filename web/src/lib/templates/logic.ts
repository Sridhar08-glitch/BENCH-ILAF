// Design templates of the Brand center: the form, what to send, how an audience is named and what the employee side may do.
// Plain functions (no React) so they are tested; the screens only draw what they return.
import { tk, type MessageKey } from "@/lib/i18n";
import type { Card, DesignTemplate, TemplateAudience, TemplateBody, TemplateDesign } from "@/lib/types";
import { normalizeDesign } from "@/lib/library";

/** The keys of a design a template holds and locks (the photo switch stays with the card). */
export const TEMPLATE_KEYS = ["face", "custom_face", "colour", "below", "intro", "top", "font", "size", "brand_colors", "foot"] as const;

export interface TemplateForm {
  name: string;
  audience: TemplateAudience;
  department_id: string;
  locked: boolean;
}

export const EMPTY_FORM: TemplateForm = { name: "", audience: "none", department_id: "", locked: false };

export function formOf(t: DesignTemplate | null): TemplateForm {
  if (!t) return { ...EMPTY_FORM };
  return { name: t.name, audience: t.audience, department_id: t.department?.id ?? "", locked: t.locked };
}

/** The design of a template as the editor's design object (the photo switch is the editor's own). */
export function designOf(t: Pick<DesignTemplate, "design">, photo = true) {
  return normalizeDesign({ ...t.design, photo });
}

/** Only the template keys of a design. */
export function templateDesign(design: Record<string, unknown>): TemplateDesign {
  const out: Record<string, unknown> = {};
  for (const k of TEMPLATE_KEYS) if (k in design) out[k] = design[k];
  return out as unknown as TemplateDesign;
}

/** What is wrong with the form, as message keys by field (the server checks the same). */
export function formProblems(f: TemplateForm): Partial<Record<"name" | "department" | "locked", MessageKey>> {
  const out: Partial<Record<"name" | "department" | "locked", MessageKey>> = {};
  if (!f.name.trim()) out.name = tk("brand.tplNeedName");
  if (f.audience === "department" && !f.department_id) out.department = tk("brand.tplNeedDept");
  if (f.locked && f.audience === "none") out.locked = tk("brand.tplLockNeedsAudience");
  return out;
}

/** The body to send. A lock without an audience is dropped, and a department id only goes with the department audience. */
export function bodyOf(f: TemplateForm, design: TemplateDesign | null, fromCard?: string): TemplateBody {
  const body: TemplateBody = {
    name: f.name.trim(),
    audience: f.audience,
    department_id: f.audience === "department" ? f.department_id : null,
    locked: f.audience === "none" ? false : f.locked,
  };
  if (fromCard) body.from_card_id = fromCard;
  else if (design) body.design = design;
  return body;
}

/** How the audience reads in the list: a message key with its values. */
export function audienceText(t: Pick<DesignTemplate, "audience" | "department">): { key: MessageKey; values: Record<string, string> } {
  if (t.audience === "company") return { key: tk("brand.tplForCompany"), values: {} };
  if (t.audience === "department" && t.department) return { key: tk("brand.tplForDept"), values: { name: t.department.name } };
  return { key: tk("brand.tplForNone"), values: {} };
}

/** Locked ones first, then by name: the list shows what controls cards at the top. */
export function sortTemplates(list: readonly DesignTemplate[]): DesignTemplate[] {
  return [...list].sort((a, b) => Number(b.locked) - Number(a.locked) || a.name.localeCompare(b.name));
}

/** How many cards an apply reaches: a template with no audience goes to the whole company. */
export function applyCount(t: DesignTemplate, companyCards: number): number {
  return t.audience === "none" ? companyCards : (t.members ?? 0);
}

/** True when a locked company template controls this card, so the Design tab only shows it. */
export function lockedByTemplate(card: Pick<Card, "design_lock"> | null | undefined): boolean {
  return !!card?.design_lock;
}

/** A department audience needs the Enterprise departments feature. */
export function audiencesOffered(hasDepartments: boolean): TemplateAudience[] {
  return hasDepartments ? ["none", "company", "department"] : ["none", "company"];
}
