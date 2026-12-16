import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { API_SERVER_URL } from "@/lib/config";
import { LANG_COOKIE } from "@/lib/i18n/config";
import { visitorHeaders } from "@/lib/server/client-ip";

// The demo page posts its "Request a demo" form here (JSON). It forwards the request to the API with the visitor's address (so the
// API's limit per address counts the visitor, not this server) and answers {ok} or {ok: false, problem}. Never cached, never indexed.
export const dynamic = "force-dynamic";

const NO_INDEX = { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" };

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, problem: "invalid" }, { status: 400, headers: NO_INDEX });
  }
  const lang = (await cookies()).get(LANG_COOKIE)?.value ?? null;
  const h = await headers();
  try {
    const res = await fetch(`${API_SERVER_URL}/public/demo-requests`, {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", ...(lang ? { "X-Language": lang } : {}), ...visitorHeaders(h) },
      body: JSON.stringify(body),
    });
    if (res.ok) return NextResponse.json({ ok: true }, { headers: NO_INDEX });
    const problem = res.status === 429 ? "slow" : res.status === 400 ? "invalid" : "failed";
    return NextResponse.json({ ok: false, problem }, { status: res.status === 429 ? 429 : res.status === 400 ? 400 : 502, headers: NO_INDEX });
  } catch {
    return NextResponse.json({ ok: false, problem: "failed" }, { status: 502, headers: NO_INDEX });
  }
}
