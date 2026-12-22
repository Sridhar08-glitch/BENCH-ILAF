import { describe, expect, it } from "vitest";
import { proxyCacheControl } from "./proxy-cache";

const base = { method: "GET", status: 200, upstream: "public, max-age=300", hadSession: false };

describe("proxyCacheControl", () => {
  it("keeps the backend's public header for a session-less GET", () => {
    expect(proxyCacheControl(base)).toBe("public, max-age=300");
  });
  it("never caches anything signed in, written, failed or private", () => {
    expect(proxyCacheControl({ ...base, hadSession: true })).toBe("no-store");
    expect(proxyCacheControl({ ...base, method: "POST" })).toBe("no-store");
    expect(proxyCacheControl({ ...base, status: 404 })).toBe("no-store");
    expect(proxyCacheControl({ ...base, upstream: "private, max-age=60" })).toBe("no-store");
    expect(proxyCacheControl({ ...base, upstream: null })).toBe("no-store");
  });
});
