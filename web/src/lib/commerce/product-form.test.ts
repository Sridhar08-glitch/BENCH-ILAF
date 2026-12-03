import { describe, expect, it } from "vitest";
import {
  cleanDelta, cleanOptionStock, cleanQtyField, makeCover, moveItem, newGroup, optionIssues, optionsValid, qtyRangeBad, retypeGroup, unlinkImage,
} from "./product-form";

describe("numbers typed into the form", () => {
  it("cleans an extra price", () => {
    expect(cleanDelta("5")).toBe("5.00");
    expect(cleanDelta("2,5")).toBe("2.50");
    expect(cleanDelta("-1")).toBeNull();
    expect(cleanDelta("")).toBe("0.00");
    expect(cleanDelta("1.234")).toBeNull();
    expect(cleanDelta("abc")).toBeNull();
  });
  it("cleans a stock figure: empty is not counted", () => {
    expect(cleanOptionStock("")).toBeNull();
    expect(cleanOptionStock("0")).toBe(0);
    expect(cleanOptionStock("12")).toBe(12);
    expect(cleanOptionStock("-3")).toBeUndefined();
    expect(cleanOptionStock("1.5")).toBeUndefined();
  });
  it("cleans minimum and maximum quantities", () => {
    expect(cleanQtyField("")).toBeNull();
    expect(cleanQtyField("3")).toBe(3);
    expect(cleanQtyField("0")).toBeUndefined();
    expect(cleanQtyField("100")).toBeUndefined();
    expect(qtyRangeBad(5, 3)).toBe(true);
    expect(qtyRangeBad(null, 1)).toBe(false);
    expect(qtyRangeBad(2, null)).toBe(false);
  });
});

describe("pictures", () => {
  const imgs = [{ id: "a", url: "a" }, { id: "b", url: "b" }, { id: "c", url: "c" }];
  it("moves a picture and makes one the cover", () => {
    expect(moveItem(imgs, 0, 2).map((i) => i.id)).toEqual(["b", "c", "a"]);
    expect(moveItem(imgs, 1, 5).map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(makeCover(imgs, 2).map((i) => i.id)).toEqual(["c", "a", "b"]);
  });
  it("unlinks the values that showed a removed picture", () => {
    const g = [{ name: "Colour", type: "colour" as const, values: [{ label: "Red", hex: "#f00", image_id: "b" }, { label: "Blue", hex: "#00f", image_id: "c" }] }];
    const next = unlinkImage(g, "b");
    expect(next[0].values.map((v) => v.image_id)).toEqual([null, "c"]);
  });
});

describe("option groups", () => {
  it("starts a colour group with a colour and the others without", () => {
    expect(newGroup("colour").values[0].hex).toBe("#222222");
    expect(newGroup("size").values[0].hex).toBeUndefined();
  });
  it("gives colours a hex when the type changes to colour and drops it otherwise", () => {
    const size = { name: "Size", type: "size" as const, values: [{ label: "S" }] };
    expect(retypeGroup(size, "colour").values[0].hex).toBe("#222222");
    expect(retypeGroup(retypeGroup(size, "colour"), "text").values[0].hex).toBeUndefined();
  });
  it("finds blank and repeated names and labels and bad colours", () => {
    const groups = [
      { name: "Size", type: "size" as const, values: [{ label: "S" }, { label: "s" }, { label: " " }] },
      { name: " size ", type: "text" as const, values: [{ label: "x" }] },
      { name: "", type: "text" as const, values: [{ label: "y" }] },
      { name: "Colour", type: "colour" as const, values: [{ label: "Red", hex: "nope" }] },
    ];
    const kinds = optionIssues(groups).map((i) => i.kind);
    expect(kinds).toEqual(expect.arrayContaining(["valueDuplicate", "valueLabel", "groupDuplicate", "groupName", "hex"]));
    expect(optionsValid(groups)).toBe(false);
    expect(optionsValid([{ name: "Size", type: "size", values: [{ label: "S" }, { label: "M" }] }])).toBe(true);
    expect(optionsValid([])).toBe(true);
  });
});
