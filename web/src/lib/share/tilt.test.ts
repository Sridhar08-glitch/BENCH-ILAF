import { describe, expect, it } from "vitest";
import { FLAT, MAX_TILT, clamp, tiltFromOrientation, tiltFromPoint } from "./tilt";

const box = { left: 100, top: 50, width: 200, height: 100 };

describe("tilt from the pointer", () => {
  it("is flat in the middle", () => {
    expect(tiltFromPoint(200, 100, box)).toEqual(FLAT);
  });
  it("leans toward the pointer", () => {
    const right = tiltFromPoint(300, 100, box);
    expect(right.ry).toBe(MAX_TILT);
    expect(right.x).toBe(1);
    const top = tiltFromPoint(200, 50, box);
    expect(top.rx).toBe(MAX_TILT);
    expect(top.y).toBe(-1);
  });
  it("stays inside the limit when the pointer is outside the box", () => {
    expect(tiltFromPoint(5000, -5000, box, 10)).toMatchObject({ ry: 10, rx: 10, x: 1, y: -1 });
  });
  it("copes with an empty box", () => {
    expect(tiltFromPoint(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual(FLAT);
  });
});

describe("tilt from the phone", () => {
  it("is flat when held at rest and when there is no reading", () => {
    expect(tiltFromOrientation(45, 0)).toEqual(FLAT);
    expect(tiltFromOrientation(null, 3)).toEqual(FLAT);
  });
  it("follows the swing and caps at a full tilt", () => {
    expect(tiltFromOrientation(45, 15).ry).toBeCloseTo(MAX_TILT / 2, 1);
    expect(tiltFromOrientation(120, -80)).toMatchObject({ ry: -MAX_TILT, rx: -MAX_TILT });
  });
  it("clamps odd numbers", () => {
    expect(clamp(NaN, -1, 1)).toBe(0);
    expect(clamp(9, -1, 1)).toBe(1);
  });
});
