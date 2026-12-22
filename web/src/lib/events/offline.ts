// The kiosk's offline queue: check-ins typed while the network is down wait in localStorage and are sent again later.
// The check-in endpoint is idempotent (a second send says "already checked in"), so a retry is always safe.
// All storage use is guarded: private windows and blocked storage just mean "no queue".

export interface Waiting { code: string; at: number }
/** Cached attendee list of one event: check-in code -> name. */
export type KnownCodes = Record<string, string>;

/** How often the kiosk tries the waiting check-ins again, besides the browser coming back online. */
export const SYNC_EVERY_MS = 15_000;
/** Same alphabet and length the server makes codes from (no 0, O, 1, I). */
const CODE_FORMAT = /^[A-HJ-NP-Z2-9]{8}$/;

export const queueKey = (eventId: string) => `kiosk:queue:${eventId}`;
export const knownKey = (eventId: string) => `kiosk:known:${eventId}`;

/** True when the (cleaned, upper case) code has the shape of a real check-in code. */
export function codeFormatOk(code: string): boolean {
  return CODE_FORMAT.test(code);
}

/** The request never reached the server (offline) or the server is down: worth keeping and trying again. Real answers (400, 404) are not. */
export function isRetryable(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" && (status === 0 || status >= 502);
}

/** The stored text as a queue; anything broken gives an empty queue. */
export function parseQueue(raw: string | null): Waiting[] {
  try {
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    const out: Waiting[] = [];
    for (const i of list) {
      const code = typeof i?.code === "string" ? i.code : "";
      if (!codeFormatOk(code) || seen.has(code)) continue;
      seen.add(code);
      out.push({ code, at: typeof i.at === "number" ? i.at : 0 });
    }
    return out;
  } catch {
    return [];
  }
}

/** Adds a code once; typing the same code twice while offline keeps one entry. */
export function enqueue(queue: Waiting[], code: string, at: number): Waiting[] {
  return queue.some((w) => w.code === code) ? queue : [...queue, { code, at }];
}

/** The queue without the codes that were sent. */
export function without(queue: Waiting[], sent: string[]): Waiting[] {
  return queue.filter((w) => !sent.includes(w.code));
}

/** What the kiosk shows for a check-in it could not send: "Welcome" only for a well-formed code found in the cached attendee list. */
export function offlineAnswer(code: string, known: KnownCodes | null): { kind: "welcome"; name: string } | { kind: "saved" } {
  const name = codeFormatOk(code) && known ? known[code] : undefined;
  return name ? { kind: "welcome", name } : { kind: "saved" };
}

/** The attendee list as a code -> name cache. */
export function knownFrom(rows: { checkin_code: string; name: string }[]): KnownCodes {
  const out: KnownCodes = {};
  for (const r of rows) if (r.checkin_code) out[r.checkin_code] = r.name;
  return out;
}

function store(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

export function readQueue(eventId: string): Waiting[] {
  try { return parseQueue(store()?.getItem(queueKey(eventId)) ?? null); } catch { return []; }
}

export function writeQueue(eventId: string, queue: Waiting[]): void {
  try {
    if (queue.length) store()?.setItem(queueKey(eventId), JSON.stringify(queue));
    else store()?.removeItem(queueKey(eventId));
  } catch { /* storage full or blocked: the queue just stays in memory */ }
}

export function readKnown(eventId: string): KnownCodes | null {
  try {
    const raw = store()?.getItem(knownKey(eventId));
    const v: unknown = raw ? JSON.parse(raw) : null;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as KnownCodes) : null;
  } catch { return null; }
}

export function writeKnown(eventId: string, known: KnownCodes): void {
  try { store()?.setItem(knownKey(eventId), JSON.stringify(known)); } catch { /* ignore */ }
}
