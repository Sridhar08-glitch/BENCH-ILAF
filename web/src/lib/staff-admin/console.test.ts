import { describe, expect, it } from "vitest";
import { countryCounts, initials, seatPercent, seatTone, tileColour } from "./console";

describe("staff console helpers", () => {
  it("makes company initials", () => {
    expect(initials("Pearl Studio")).toBe("PS");
    expect(initials("acme")).toBe("AC");
    expect(initials("  ")).toBe("?");
    expect(initials("Al Mansoori Group")).toBe("AM");
  });
  it("measures how full the seats are", () => {
    expect(seatPercent(3, 5)).toBe(60);
    expect(seatPercent(0, 0)).toBe(0);
    expect(seatPercent(9, 5)).toBe(100);
  });
  it("gives a company the same tile colour every time", () => {
    expect(tileColour("Pearl Studio")).toBe(tileColour("Pearl Studio"));
    expect(tileColour("Pearl Studio")).toMatch(/^linear-gradient/);
  });
  it("counts companies per country", () => {
    expect(countryCounts([{ country: "QA" }, { country: "AE" }, { country: "QA" }, { country: null }, {}])).toEqual([{ country: "QA", count: 2 }, { country: "AE", count: 1 }]);
  });
  it("tones the seat meter", () => {
    expect(seatTone(1, 5)).toBe("ok");
    expect(seatTone(9, 10)).toBe("warn");
    expect(seatTone(10, 10)).toBe("bad");
  });
});
