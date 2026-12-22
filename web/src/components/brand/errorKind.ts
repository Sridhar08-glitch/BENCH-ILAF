// Which branded screen a failed load deserves: "offline" when the service cannot be reached, "error" when the server itself failed,
// null for anything else (a refusal with a message of its own, which the page keeps showing as text).
import { ApiError } from "@/lib/api";

export function screenFor(error: unknown): "offline" | "error" | null {
  if (!(error instanceof ApiError)) return error ? "error" : null;
  if (error.code === "network_error" || error.status === 0) return "offline";
  if (error.status >= 500) return "error";
  return null;
}
