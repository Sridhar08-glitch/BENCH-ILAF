// What the owner types into a product's detail form, as pure functions: cleaning the numbers, moving pictures, and
// building and checking the option groups. No React, so the form and its tests share one set of rules.
import { normaliseHex, type OptionGroup, type OptionType, type OptionValue, type ProductImage } from "./product-options";

export const MAX_IMAGES = 6;
export const MAX_GROUPS = 3;
export const MAX_VALUES = 12;
export const MAX_LONG = 2000;
export const MAX_QTY_FIELD = 99;

/** An extra price typed by hand: digits with an optional point or comma, two decimals at most, never negative. Returns "5.00" or null. */
export function cleanDelta(raw: string): string | null {
  const text = raw.trim().replace(",", ".");
  if (text === "") return "0.00";
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return null;
  return Number(text).toFixed(2);
}

/** A stock figure typed by hand: empty means not counted (null); anything but whole numbers up to 6 digits is undefined (rejected). */
export function cleanOptionStock(raw: string): number | null | undefined {
  const text = raw.trim();
  if (text === "") return null;
  if (!/^\d{1,6}$/.test(text)) return undefined;
  return Number(text);
}

/** A minimum or maximum quantity typed by hand: empty is null (no limit / one); 1..99 is the number; else undefined (rejected). */
export function cleanQtyField(raw: string): number | null | undefined {
  const text = raw.trim();
  if (text === "") return null;
  if (!/^\d{1,2}$/.test(text)) return undefined;
  const n = Number(text);
  return n >= 1 && n <= MAX_QTY_FIELD ? n : undefined;
}

/** The maximum cannot be below the minimum. */
export function qtyRangeBad(min: number | null, max: number | null): boolean {
  return max !== null && max < (min ?? 1);
}

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return list.slice();
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Make picture number `index` the cover: the first one. */
export function makeCover(list: readonly ProductImage[], index: number): ProductImage[] {
  return moveItem(list, index, 0);
}

export function newValue(type: OptionType): OptionValue {
  return type === "colour" ? { label: "", hex: "#222222", price_delta: "0.00", stock: null, image_id: null } : { label: "", price_delta: "0.00", stock: null, image_id: null };
}

export function newGroup(type: OptionType): OptionGroup {
  return { name: "", type, values: [newValue(type)] };
}

/** Change a group's type: colours need a hex, the other types do not carry one. */
export function retypeGroup(group: OptionGroup, type: OptionType): OptionGroup {
  return {
    ...group,
    type,
    values: group.values.map((v) => {
      const { hex: _hex, ...rest } = v;
      void _hex;
      return type === "colour" ? { ...rest, hex: normaliseHex(v.hex) ?? "#222222" } : rest;
    }),
  };
}

/** A picture was removed: the values that showed it fall back to the cover. */
export function unlinkImage(groups: readonly OptionGroup[], imageId: string): OptionGroup[] {
  return groups.map((g) => ({ ...g, values: g.values.map((v) => (v.image_id === imageId ? { ...v, image_id: null } : v)) }));
}

export type OptionIssue =
  | { kind: "groupName"; group: number }
  | { kind: "groupDuplicate"; group: number }
  | { kind: "valueLabel"; group: number; value: number }
  | { kind: "valueDuplicate"; group: number; value: number }
  | { kind: "hex"; group: number; value: number };

/** What is wrong with the option groups: blank or repeated names and labels, colours without a valid hex. */
export function optionIssues(groups: readonly OptionGroup[]): OptionIssue[] {
  const out: OptionIssue[] = [];
  const names = new Set<string>();
  groups.forEach((g, gi) => {
    const name = g.name.trim().toLowerCase();
    if (!name) out.push({ kind: "groupName", group: gi });
    else if (names.has(name)) out.push({ kind: "groupDuplicate", group: gi });
    names.add(name);
    const labels = new Set<string>();
    g.values.forEach((v, vi) => {
      const label = v.label.trim().toLowerCase();
      if (!label) out.push({ kind: "valueLabel", group: gi, value: vi });
      else if (labels.has(label)) out.push({ kind: "valueDuplicate", group: gi, value: vi });
      labels.add(label);
      if (g.type === "colour" && !normaliseHex(v.hex)) out.push({ kind: "hex", group: gi, value: vi });
    });
  });
  return out;
}

/** True when the groups can be saved as they are. */
export const optionsValid = (groups: readonly OptionGroup[]) => optionIssues(groups).length === 0;
