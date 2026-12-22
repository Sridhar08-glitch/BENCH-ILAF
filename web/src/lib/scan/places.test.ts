import { describe, expect, it } from "vitest";
import { currentFix, formatPosition, groupByPlace, hasPlace, mapLink } from "./places";

const c = (id: string, met_place?: string, met_lat?: number | null, met_lng?: number | null) => ({ id, met_place, met_lat, met_lng });

describe("grouping by place", () => {
  it("groups the same words in any case and keeps the biggest group first", () => {
    const g = groupByPlace([c("1", "Doha Expo"), c("2", "  doha   expo "), c("3", "Souq Waqif"), c("4", "DOHA EXPO")]);
    expect(g.map((x) => [x.place, x.contacts.length])).toEqual([["Doha Expo", 3], ["Souq Waqif", 1]]);
  });
  it("leaves out contacts without a place or a position", () => {
    expect(groupByPlace([c("1"), c("2", ""), c("3", "  "), c("4", undefined, null, null)])).toEqual([]);
    expect(hasPlace(c("5", "", 1, 2))).toBe(true);
  });
  it("groups contacts that only have a position into cells of about a kilometre and gives the centre", () => {
    const g = groupByPlace([c("1", "", 25.2831, 51.5311), c("2", "", 25.2849, 51.5309), c("3", "", 24.7, 46.7)]);
    expect(g).toHaveLength(2);
    expect(g[0].contacts).toHaveLength(2);
    expect(g[0].lat).toBeCloseTo(25.284, 3);
    expect(g[0].place).toBe("");
  });
  it("works with Arabic place names", () => {
    const g = groupByPlace([c("1", "سوق واقف"), c("2", "سوق  واقف")]);
    expect(g).toHaveLength(1);
    expect(g[0].contacts).toHaveLength(2);
  });
});

describe("links and text", () => {
  it("builds a map link and a short position", () => {
    expect(mapLink(25.2854, 51.531)).toBe("https://www.openstreetmap.org/?mlat=25.28540&mlon=51.53100#map=15/25.28540/51.53100");
    expect(formatPosition(25.2854321, -51.5)).toBe("25.2854, -51.5000");
  });
});

describe("current position", () => {
  const geo = (ok: boolean, code = 1, lat = 25, lng = 51) => ({
    getCurrentPosition: (yes: PositionCallback, no?: PositionErrorCallback | null) =>
      ok ? yes({ coords: { latitude: lat, longitude: lng } } as GeolocationPosition) : no?.({ code } as GeolocationPositionError),
  });
  it("gives the position when the browser allows it", async () => {
    expect(await currentFix(geo(true))).toEqual({ ok: true, lat: 25, lng: 51 });
  });
  it("says why it could not", async () => {
    expect(await currentFix(geo(false, 1))).toEqual({ ok: false, reason: "denied" });
    expect(await currentFix(geo(false, 3))).toEqual({ ok: false, reason: "timeout" });
    expect(await currentFix(geo(false, 2))).toEqual({ ok: false, reason: "unavailable" });
    expect(await currentFix(undefined)).toEqual({ ok: false, reason: "unsupported" });
  });
  it("refuses a position outside the globe", async () => {
    expect(await currentFix(geo(true, 0, 95, 10))).toEqual({ ok: false, reason: "unavailable" });
  });
});
