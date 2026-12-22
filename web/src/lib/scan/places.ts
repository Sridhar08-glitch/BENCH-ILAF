// Where we met: grouping contacts by place for the Contacts "Map" view, and the position taken from the phone.
// The analytics map draws whole countries from visit data and cannot place a pin, so this view lists the places instead.
import type { Lead } from "../types";

export interface MetFields {
  met_place?: string;
  met_lat?: number | null;
  met_lng?: number | null;
}

export const hasPosition = (l: MetFields): boolean => typeof l.met_lat === "number" && typeof l.met_lng === "number";
export const hasPlace = (l: MetFields): boolean => !!(l.met_place ?? "").trim() || hasPosition(l);

export interface PlaceGroup<T> {
  key: string;
  /** The place as first written (empty for contacts that only have a position). */
  place: string;
  /** Centre of the positions in the group, or null. */
  lat: number | null;
  lng: number | null;
  contacts: T[];
}

const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase();

/** Contacts grouped by place text (same words, any case); contacts with only a position are grouped in cells of about 1 km. Biggest group first. */
export function groupByPlace<T extends MetFields>(list: T[]): PlaceGroup<T>[] {
  const groups = new Map<string, PlaceGroup<T>>();
  for (const c of list) {
    if (!hasPlace(c)) continue;
    const text = (c.met_place ?? "").trim().replace(/\s+/g, " ");
    const cell = hasPosition(c) ? `${(c.met_lat as number).toFixed(2)},${(c.met_lng as number).toFixed(2)}` : "";
    const key = text ? `t:${norm(text)}` : `p:${cell}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, place: text, lat: null, lng: null, contacts: [] }));
    g.contacts.push(c);
  }
  for (const g of groups.values()) {
    const pts = g.contacts.filter(hasPosition);
    if (pts.length) {
      g.lat = pts.reduce((a, c) => a + (c.met_lat as number), 0) / pts.length;
      g.lng = pts.reduce((a, c) => a + (c.met_lng as number), 0) / pts.length;
    }
  }
  return [...groups.values()].sort((a, b) => b.contacts.length - a.contacts.length || a.place.localeCompare(b.place));
}

/** A link that opens the position in OpenStreetMap (the person taps it; nothing is sent before that). */
export function mapLink(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lng.toFixed(5)}#map=15/${lat.toFixed(5)}/${lng.toFixed(5)}`;
}

/** Plain "25.2854, 51.5310" for showing a position. */
export const formatPosition = (lat: number, lng: number): string => `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

export type Fix = { ok: true; lat: number; lng: number } | { ok: false; reason: "unsupported" | "denied" | "unavailable" | "timeout" };

/** Asks the browser for the position once. Called only when the person taps "Use my location". */
export function currentFix(geo: Pick<Geolocation, "getCurrentPosition"> | undefined | null, timeoutMs = 10_000): Promise<Fix> {
  return new Promise((resolve) => {
    if (!geo) return resolve({ ok: false, reason: "unsupported" });
    geo.getCurrentPosition(
      (p) => {
        const { latitude: lat, longitude: lng } = p.coords;
        resolve(Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { ok: true, lat, lng } : { ok: false, reason: "unavailable" });
      },
      (e) => resolve({ ok: false, reason: e.code === 1 ? "denied" : e.code === 3 ? "timeout" : "unavailable" }),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}

/** The leads that say where they were met. */
export const metLeads = (list: Lead[]): Lead[] => list.filter(hasPlace);
