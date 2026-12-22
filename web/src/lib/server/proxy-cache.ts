// The Cache-Control the proxy answers with. Everything is "no-store" (the proxy carries a signed-in session), with one exception:
// a GET that was sent without any session, and that the backend itself marked "public" (the public directory, public packs), keeps the
// backend's header, so a browser or CDN may keep that shared answer for the time the backend chose.
export function proxyCacheControl(o: { method: string; status: number; upstream: string | null; hadSession: boolean }): string {
  const asked = (o.upstream ?? "").trim().toLowerCase();
  const shared = o.method === "GET" && o.status === 200 && !o.hadSession && /^public\s*,/.test(asked) && !/no-store|private|set-cookie/.test(asked);
  return shared ? (o.upstream ?? "").trim() : "no-store";
}
