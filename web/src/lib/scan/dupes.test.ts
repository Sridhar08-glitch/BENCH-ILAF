import { describe, expect, it } from "vitest";
import { duplicateQuery, emailKey, findDuplicates, phoneKey } from "./dupes";

const people = [
  { id: "1", email: "Mona@Example.com", phone: "" },
  { id: "2", email: "", phone: "+974 5555 1234" },
  { id: "3", email: "x@y.com", phone: "+44 20 7946 0958" },
];

describe("phone key", () => {
  it("is the last 8 digits whatever the writing", () => {
    expect(phoneKey("+974 5555 1234")).toBe("55551234");
    expect(phoneKey("00974-5555-1234")).toBe("55551234");
    expect(phoneKey("5555 1234")).toBe("55551234");
  });
  it("is empty for short or missing numbers", () => {
    expect(phoneKey("123")).toBe("");
    expect(phoneKey("")).toBe("");
    expect(phoneKey("ext. 12")).toBe("");
  });
});

describe("duplicate query", () => {
  it("takes the first good e-mail and the first usable phone", () => {
    expect(duplicateQuery({ emails: ["", " Mona@Example.com "], phones: ["12", "+974 5555 1234"] })).toEqual({ email: "mona@example.com", phone: "+974 5555 1234" });
  });
  it("is null when there is nothing to look up", () => {
    expect(duplicateQuery({ emails: ["not-an-email"], phones: ["99"] })).toBeNull();
    expect(duplicateQuery({ emails: [], phones: [] })).toBeNull();
  });
});

describe("finding duplicates in a list", () => {
  it("matches the e-mail without caring about case", () => {
    expect(findDuplicates(people, { email: "mona@example.COM" }).map((p) => p.id)).toEqual(["1"]);
    expect(emailKey("  A@B.co ")).toBe("a@b.co");
  });
  it("matches a phone by its last 8 digits", () => {
    expect(findDuplicates(people, { phone: "0097455551234" }).map((p) => p.id)).toEqual(["2"]);
  });
  it("matches either, never an empty value, and never a short number", () => {
    expect(findDuplicates(people, { email: "x@y.com", phone: "0097455551234" }).map((p) => p.id)).toEqual(["2", "3"]);
    expect(findDuplicates(people, { email: "", phone: "" })).toEqual([]);
    expect(findDuplicates(people, { phone: "1234" })).toEqual([]);
  });
});
