import { redirect } from "next/navigation";
import { LEGACY_REQUESTS_HREF } from "@/lib/brand/center";

// The design requests list moved into the Brand center (Templates tab). The request pages under it (requests/[id], requests/follow) stay.
export default function RequestsPage() {
  redirect(LEGACY_REQUESTS_HREF);
}