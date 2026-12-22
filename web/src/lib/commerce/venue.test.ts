import { describe, expect, it } from "vitest";
import type { Order } from "../api-commerce";
import {
  MAX_TAGS, PRODUCT_TAGS, TAG_ICON, TAG_LABEL, advanceStatus, cancelNote, hoursNow, kitchenColumns, menuGroups, minutesSince, newTickets, orderPlace,
  pickupSlots, specialsOf, tableFromSearch, tableLink, tagsOf, ticketLabel, toggleTag, type HoursDay,
} from "./venue";

const order = (id: string, status: Order["status"], created_at: string, extra: Partial<Order> = {}): Order => ({
  id, number: `B-${id}`, card_id: "c", card_name: "Cafe", customer_name: "", customer_phone: "", customer_email: "", note: "", address: "", items: [],
  subtotal: "10.00", total: "10.00", currency: "QAR", payment_method: "cod", payment_status: "unpaid", pay_url: null, status, consented_at: null,
  created_at, updated_at: created_at, ...extra,
});

describe("tags", () => {
  it("every tag has a label and an icon", () => {
    expect(PRODUCT_TAGS).toHaveLength(10);
    for (const tag of PRODUCT_TAGS) {
      expect(TAG_LABEL[tag]).toMatch(/^commerce\.tag/);
      expect(TAG_ICON[tag].length).toBeGreaterThan(10);
    }
  });
  it("keeps only known tags, once each, at most six", () => {
    expect(tagsOf({ tags: ["vegan", "bogus", "vegan", "spicy"] })).toEqual(["vegan", "spicy"]);
    expect(tagsOf({})).toEqual([]);
    expect(tagsOf({ tags: [...PRODUCT_TAGS] })).toHaveLength(MAX_TAGS);
  });
  it("toggles a tag and stops at six", () => {
    expect(toggleTag(["vegan"], "spicy")).toEqual(["vegan", "spicy"]);
    expect(toggleTag(["vegan", "spicy"], "vegan")).toEqual(["spicy"]);
    const six = PRODUCT_TAGS.slice(0, 6);
    expect(toggleTag(six, "chef_special")).toEqual(six);
  });
});

describe("tickets and table links", () => {
  it("writes a ticket as #n", () => {
    expect(ticketLabel(17)).toBe("#17");
    expect(ticketLabel(null)).toBe("");
    expect(ticketLabel(0)).toBe("");
    expect(ticketLabel(undefined)).toBe("");
  });
  it("builds the QR address of a table", () => {
    expect(tableLink("https://bench.app/c/abc123", "k4m9x2pq")).toBe("https://bench.app/c/abc123?table=k4m9x2pq");
    expect(tableLink("https://bench.app/c/abc123?s=qr#top", "k4m9x2pq")).toBe("https://bench.app/c/abc123?s=qr&table=k4m9x2pq");
    expect(tableLink("/c/abc", "ab12")).toBe("/c/abc?table=ab12");
  });
  it("reads a clean table code from an address", () => {
    expect(tableFromSearch("?table=k4m9x2pq")).toBe("k4m9x2pq");
    expect(tableFromSearch("?s=qr&table=ab12")).toBe("ab12");
    for (const bad of ["", "?table=", "?table=ABC", "?table=a b", "?table=<script>", "?table=" + "a".repeat(13)]) expect(tableFromSearch(bad)).toBe("");
  });
  it("tells where an order is served", () => {
    expect(orderPlace({ order_type: "dine_in", table_name: "T5" })).toEqual({ kind: "dine_in", table: "T5" });
    expect(orderPlace({ order_type: "pickup", table_name: "" })).toEqual({ kind: "pickup", table: "" });
    expect(orderPlace({})).toEqual({ kind: "delivery", table: "" });
  });
  it("counts minutes since an order", () => {
    const now = Date.parse("2026-12-21T10:30:00Z");
    expect(minutesSince("2026-12-21T10:12:30Z", now)).toBe(17);
    expect(minutesSince("2026-12-21T10:40:00Z", now)).toBe(0);
    expect(minutesSince("nonsense", now)).toBe(0);
  });
});

const week = (open: string, close: string, closedDays: number[] = []): HoursDay[] =>
  [0, 1, 2, 3, 4, 5, 6].map((d) => ({ d, open, close, closed: closedDays.includes(d) }));

describe("opening hours", () => {
  it("is open inside the window of the card's time zone", () => {
    const days = week("09:00", "17:00", [4]);
    expect(hoursNow(days, "Asia/Qatar", new Date("2026-12-21T07:00:00Z"))).toEqual({ open: true, until: "17:00" }); // Monday 10:00 in Doha
    expect(hoursNow(days, "Asia/Qatar", new Date("2026-12-21T04:00:00Z")).open).toBe(false); // 07:00
    expect(hoursNow(days, "Asia/Qatar", new Date("2026-12-21T14:00:00Z")).open).toBe(false); // closing time itself
    expect(hoursNow(days, "Asia/Qatar", new Date("2026-12-25T07:00:00Z")).open).toBe(false); // Friday closed
  });
  it("says unknown without hours", () => {
    expect(hoursNow(null, "UTC", new Date())).toEqual({ open: null, until: null });
    expect(hoursNow([], "UTC", new Date())).toEqual({ open: null, until: null });
  });
  it("a window past midnight covers the next morning", () => {
    const days = week("18:00", "02:00");
    expect(hoursNow(days, "UTC", new Date("2026-12-21T23:00:00Z"))).toEqual({ open: true, until: "02:00" });
    expect(hoursNow(days, "UTC", new Date("2026-12-22T01:30:00Z")).open).toBe(true);
    expect(hoursNow(days, "UTC", new Date("2026-12-22T02:00:00Z")).open).toBe(false);
    expect(hoursNow(week("18:00", "02:00", [0]), "UTC", new Date("2026-12-22T01:00:00Z")).open).toBe(false); // Monday's evening is closed
  });
  it("the same open and close time means all day", () => {
    expect(hoursNow(week("00:00", "00:00"), "UTC", new Date("2026-12-21T13:00:00Z")).open).toBe(true);
  });
  it("lists pickup times from now until closing", () => {
    const days = week("09:00", "12:00");
    const at = new Date("2026-12-21T10:05:00Z");
    expect(pickupSlots(days, "UTC", at, 20)).toEqual(["10:30", "10:45", "11:00", "11:15", "11:30", "11:45"]);
    expect(pickupSlots(days, "UTC", new Date("2026-12-21T06:00:00Z"))).toEqual(["09:00", "09:15", "09:30", "09:45", "10:00", "10:15", "10:30", "10:45", "11:00", "11:15", "11:30", "11:45"]);
    expect(pickupSlots(days, "UTC", new Date("2026-12-21T13:00:00Z"))).toEqual([]);
    expect(pickupSlots(null, "UTC", at)).toEqual([]);
    expect(pickupSlots(week("09:00", "12:00", [0]), "UTC", at)).toEqual([]); // closed that day
  });
});

describe("the menu", () => {
  const items = [
    { id: "a", category: "Drinks", tags: ["chef_special"] },
    { id: "b", category: "Food" },
    { id: "c", category: "Drinks" },
    { id: "d", category: "", meta: { category: "Sides" } },
    { id: "e" },
  ];
  it("groups by category in the order they first appear, without a category last", () => {
    const groups = menuGroups(items);
    expect(groups.map((g) => [g.name, g.items.map((i) => i.id)])).toEqual([["Drinks", ["a", "c"]], ["Food", ["b"]], ["Sides", ["d"]], [null, ["e"]]]);
  });
  it("finds today's specials", () => {
    expect(specialsOf(items).map((i) => i.id)).toEqual(["a"]);
    expect(specialsOf([{ id: "x" }])).toEqual([]);
  });
});

describe("the kitchen board", () => {
  it("puts orders in their column, the oldest waiting ticket first and the newest served first", () => {
    const rows = [
      order("1", "new", "2026-12-21T10:10:00Z"), order("2", "new", "2026-12-21T10:05:00Z"), order("3", "confirmed", "2026-12-21T10:00:00Z"),
      order("4", "ready", "2026-12-21T09:50:00Z"), order("5", "delivered", "2026-12-21T09:00:00Z"), order("6", "delivered", "2026-12-21T09:30:00Z"),
      order("7", "cancelled", "2026-12-21T09:40:00Z"),
    ];
    const cols = kitchenColumns(rows);
    expect(cols.new.map((o) => o.id)).toEqual(["2", "1"]);
    expect(cols.confirmed.map((o) => o.id)).toEqual(["3"]);
    expect(cols.ready.map((o) => o.id)).toEqual(["4"]);
    expect(cols.delivered.map((o) => o.id)).toEqual(["6", "5"]);
    expect(Object.values(cols).flat().some((o) => o.id === "7")).toBe(false);
  });
  it("advances one step at a time", () => {
    expect(advanceStatus("new")).toBe("confirmed");
    expect(advanceStatus("confirmed")).toBe("ready");
    expect(advanceStatus("ready")).toBe("delivered");
    expect(advanceStatus("delivered")).toBeNull();
    expect(advanceStatus("cancelled")).toBeNull();
  });
  it("spots tickets that were not there before", () => {
    const rows = [order("1", "new", "2026-12-21T10:00:00Z"), order("2", "new", "2026-12-21T10:01:00Z"), order("3", "ready", "2026-12-21T10:02:00Z")];
    expect(newTickets(new Set(["1"]), rows).map((o) => o.id)).toEqual(["2"]);
    expect(newTickets(new Set(), [])).toEqual([]);
  });
  it("adds the cancel reason to the note and keeps it under 500 letters", () => {
    expect(cancelNote("", " Out of stock ", "Cancelled")).toBe("[Cancelled: Out of stock]");
    expect(cancelNote("No nuts", "Closed", "Cancelled")).toBe("No nuts\n[Cancelled: Closed]");
    const long = cancelNote("x".repeat(600), "y".repeat(100), "Cancelled");
    expect(long.length).toBeLessThanOrEqual(500);
    expect(long.endsWith(`[Cancelled: ${"y".repeat(60)}]`)).toBe(true);
  });
});
