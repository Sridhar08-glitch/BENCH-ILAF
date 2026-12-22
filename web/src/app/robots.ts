import type { MetadataRoute } from "next";
import { WEB_URL } from "@/lib/config";

// Search engines may read the public pages (including /directory and /marketplace); the dashboard, the staff area and the API stay closed.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ["/", "/directory", "/marketplace"], disallow: ["/app", "/staff", "/api/"] }],
    sitemap: `${WEB_URL}/sitemap.xml`,
  };
}
