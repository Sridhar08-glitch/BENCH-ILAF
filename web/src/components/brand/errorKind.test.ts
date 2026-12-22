import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { screenFor } from "./errorKind";

describe("screenFor", () => {
  it("shows the offline screen when the service cannot be reached", () => {
    expect(screenFor(new ApiError(0, "network_error", "x"))).toBe("offline");
  });
  it("shows the plain error screen for a server failure", () => {
    expect(screenFor(new ApiError(500, "server_error", "x"))).toBe("error");
    expect(screenFor(new ApiError(503, "unavailable", "x"))).toBe("error");
  });
  it("keeps messages of refusals (4xx) as text", () => {
    expect(screenFor(new ApiError(403, "account_suspended", "x"))).toBeNull();
    expect(screenFor(new ApiError(401, "unauthorized", "x"))).toBeNull();
  });
  it("treats a non-API failure as an error and no failure as nothing", () => {
    expect(screenFor(new Error("boom"))).toBe("error");
    expect(screenFor(null)).toBeNull();
  });
});
