// The logic of the analytics map without any drawing: metrics, colour steps, continent totals, the view box of a zoom, which region is
// selected in which mode, country names and the search of the picker. Pure functions, tested in geomap.test.ts.
import type { Analytics, CountryRow } from "@/lib/types";
import { CONTINENTS, continentOf, type ContinentKey } from "./continents";

// ------------------------------------------------------------------ metrics

export type MetricKey = "views" | "unique_visitors" | "scans" | "taps" | "saves" | "link_clicks";
export const METRICS: MetricKey[] = ["views", "unique_visitors", "scans", "taps", "saves", "link_clicks"];

/** The number of a metric for a country row. `views` is the row's `count`; a number an older API does not send is 0. */
export function metricValue(row: CountryRow | undefined, metric: MetricKey): number {
  if (!row) return 0;
  if (metric === "views") return row.count || 0;
  return row[metric] ?? 0;
}

/** Whether the rows carry the detailed numbers (an API from before the detail leaves them out and only views can be shown). */
export function hasDetail(rows: CountryRow[]): boolean {
  return rows.some((r) => r.unique_visitors !== undefined || r.scans !== undefined || r.sources !== undefined);
}

/** Upper-case, one row per code: a code that comes twice is added together. Rows without a real 2-letter code ("unknown") are kept apart. */
export function normalizeRows(rows: CountryRow[]): { byCode: Map<string, CountryRow>; unknown: CountryRow | null } {
  const byCode = new Map<string, CountryRow>();
  let unknown = null as CountryRow | null;
  for (const r of rows) {
    if (!/^[A-Za-z]{2}$/.test(r.country)) {
      const so_far: CountryRow | null = unknown;
      unknown = so_far ? { ...so_far, count: so_far.count + r.count } : { ...r };
      continue;
    }
    const code = r.country.toUpperCase();
    const old = byCode.get(code);
    byCode.set(code, old ? mergeRows(old, r) : { ...r, country: code });
  }
  return { byCode, unknown };
}

function addKeyed(a?: { key: string; count: number }[], b?: { key: string; count: number }[]) {
  if (!a && !b) return undefined;
  const m = new Map<string, number>();
  for (const x of [...(a ?? []), ...(b ?? [])]) m.set(x.key, (m.get(x.key) ?? 0) + x.count);
  return [...m].map(([key, count]) => ({ key, count })).sort((p, q) => q.count - p.count);
}
const addOpt = (a?: number, b?: number) => (a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0));

/** Two rows of the same country added together (the numbers, the sources and the devices). */
export function mergeRows(a: CountryRow, b: CountryRow): CountryRow {
  return {
    country: a.country, count: a.count + b.count,
    unique_visitors: addOpt(a.unique_visitors, b.unique_visitors), scans: addOpt(a.scans, b.scans), taps: addOpt(a.taps, b.taps),
    saves: addOpt(a.saves, b.saves), link_clicks: addOpt(a.link_clicks, b.link_clicks),
    prev_count: a.prev_count == null && b.prev_count == null ? null : (a.prev_count ?? 0) + (b.prev_count ?? 0),
    sources: addKeyed(a.sources, b.sources), devices: addKeyed(a.devices, b.devices),
  };
}

// ------------------------------------------------------------------ what the map section shows

export type GeoSectionKind = "map" | "locked" | "none" | "empty";

/**
 * Which of the four the answer calls for: the map (countries are known), an example behind a lock (a personal card without Full analytics),
 * an explanation (visits exist but none has a country) or the empty state (no visits). Also the countries that can be drawn and the number
 * of visits without a country.
 */
export function geoSection(d: Pick<Analytics, "locations" | "locations_unknown" | "totals"> & { full?: boolean }): { section: GeoSectionKind; known: CountryRow[]; unknown: number } {
  const known = d.locations.filter((r) => /^[A-Za-z]{2}$/.test(r.country) && r.count > 0);
  const unknownRow = d.locations.find((r) => !/^[A-Za-z]{2}$/.test(r.country));
  const unknown = d.locations_unknown?.count ?? unknownRow?.count ?? 0;
  if (d.full === false) return { section: "locked", known, unknown };
  if (known.length > 0) return { section: "map", known, unknown };
  if (d.totals.views > 0 || unknown > 0) return { section: "none", known, unknown: unknown || d.totals.views };
  return { section: "empty", known, unknown: 0 };
}

// ------------------------------------------------------------------ colour scale

/** Number of colour steps of the scale (1..5; 0 means no data). */
export const STEPS = 5;

/**
 * The colour step of a value: 0 for no data (a value of 0), else 1..5 on a square-root scale of the largest value, so a few big
 * countries do not turn all the others pale. The smallest value above 0 is always at least step 1 and the largest is step 5.
 */
export function colorStep(value: number, max: number): number {
  if (!(value > 0) || !(max > 0)) return 0;
  const share = Math.sqrt(Math.min(1, value / max));
  return Math.min(STEPS, Math.max(1, Math.ceil(share * STEPS)));
}

/** The smallest value of each step (index 0 is step 1), for the legend. */
export function stepStarts(max: number): number[] {
  if (!(max > 0)) return [];
  return Array.from({ length: STEPS }, (_, i) => (i === 0 ? 1 : Math.floor(max * (i / STEPS) ** 2) + 1));
}

// ------------------------------------------------------------------ continents

export interface ContinentTotal {
  key: ContinentKey;
  total: number;
  /** The rows of its countries, most first. */
  rows: CountryRow[];
}

/** The numbers of every continent for a metric. Codes we do not know belong to no continent and are counted in none. */
export function continentTotals(byCode: Map<string, CountryRow>, metric: MetricKey): Record<ContinentKey, ContinentTotal> {
  const out = Object.fromEntries(CONTINENTS.map((k) => [k, { key: k, total: 0, rows: [] as CountryRow[] }])) as Record<ContinentKey, ContinentTotal>;
  for (const [code, row] of byCode) {
    const c = continentOf(code);
    if (!c) continue;
    out[c].total += metricValue(row, metric);
    out[c].rows.push(row);
  }
  for (const c of CONTINENTS) out[c].rows.sort((a, b) => metricValue(b, metric) - metricValue(a, metric) || a.country.localeCompare(b.country));
  return out;
}

/** The sum of a metric over all the rows, the total that shares are measured against. */
export function metricTotal(rows: Iterable<CountryRow>, metric: MetricKey): number {
  let sum = 0;
  for (const r of rows) sum += metricValue(r, metric);
  return sum;
}

/** Rank (1 = most) of a country among those with data for the metric, or null when it has none. Equal numbers share the better rank. */
export function rankOf(code: string, byCode: Map<string, CountryRow>, metric: MetricKey): number | null {
  const mine = metricValue(byCode.get(code), metric);
  if (mine <= 0) return null;
  let better = 0;
  for (const r of byCode.values()) if (metricValue(r, metric) > mine) better += 1;
  return better + 1;
}

/** Share of the total as a fraction 0..1 (0 when the total is 0). */
export function shareOf(value: number, total: number): number {
  return total > 0 ? value / total : 0;
}

/** Change against the previous window in percent, or null when there is nothing to compare with. */
export function changeOf(now: number, before: number | null | undefined): number | null {
  if (before == null || before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

// ------------------------------------------------------------------ view box

export type Box = [number, number, number, number];
export const WORLD_BOX: Box = [0, 0, 1000, 500];

/** Smallest box of the two. */
export function unionBox(boxes: Box[]): Box {
  return [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
}

/**
 * The view box [x, y, width, height] that shows a bounding box: padded on every side by `pad` (a fraction of its size), at least `minWidth`
 * wide (so a tiny country is not blown up), grown to the aspect ratio (width / height) of the frame, centred on the box, and kept inside
 * the world. The whole world is returned for no box.
 */
export function viewBoxFor(bbox: Box | null, opts: { aspect?: number; pad?: number; minWidth?: number; world?: Box } = {}): Box {
  const { aspect = 2, pad = 0.12, minWidth = 30, world = WORLD_BOX } = opts;
  if (!bbox) return [...world];
  const cx = (bbox[0] + bbox[2]) / 2, cy = (bbox[1] + bbox[3]) / 2;
  let w = (bbox[2] - bbox[0]) * (1 + 2 * pad), h = (bbox[3] - bbox[1]) * (1 + 2 * pad);
  w = Math.max(w, minWidth, h * aspect);
  h = Math.max(h, w / aspect);
  w = Math.max(w, h * aspect);
  const ww = world[2] - world[0], wh = world[3] - world[1];
  if (w > ww) { w = ww; h = w / aspect; }
  if (h > wh) { h = wh; w = h * aspect; }
  let x = cx - w / 2, y = cy - h / 2;
  x = Math.min(Math.max(x, world[0]), world[2] - w);
  y = Math.min(Math.max(y, world[1]), world[3] - h);
  return [round(x), round(y), round(w), round(h)];
}
const round = (n: number) => Math.round(n * 100) / 100;

/** A country is too small to see in the box of the map: it is marked with a circle. */
export function isTiny(bbox: Box, minSize = 6): boolean {
  return Math.max(bbox[2] - bbox[0], bbox[3] - bbox[1]) < minSize;
}

/** Linear mix of two boxes for the animated zoom (t from 0 to 1). */
export function mixBox(a: Box, b: Box, t: number): Box {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
}

// ------------------------------------------------------------------ selection

export type MapMode = "world" | "continents" | "gulf" | "country";
export const MODES: MapMode[] = ["world", "continents", "gulf", "country"];

export interface MapState {
  mode: MapMode;
  /** The country whose details are open (in Country mode: the country the map is zoomed to). */
  country: string | null;
  /** The continent selected in Continents mode. */
  continent: ContinentKey | null;
}

export const INITIAL_STATE: MapState = { mode: "world", country: null, continent: null };

export type MapAction =
  | { type: "mode"; mode: MapMode }
  | { type: "country"; code: string }
  | { type: "continent"; key: ContinentKey }
  | { type: "clear" }
  | { type: "show"; code: string }
  | { type: "world" };

/**
 * What a change does. Switching the mode keeps the open country where it still makes sense (the Country mode is zoomed to it) and drops the
 * continent. Escape (`clear`) closes the details first, then the continent. `show` is "Show on the map": the Country mode on that country.
 */
export function mapReducer(state: MapState, action: MapAction): MapState {
  switch (action.type) {
    case "mode":
      if (action.mode === state.mode) return state;
      return { mode: action.mode, country: action.mode === "continents" ? null : state.country, continent: null };
    case "country": {
      const code = action.code.toUpperCase();
      return { ...state, country: code, continent: state.mode === "continents" ? continentOf(code) : state.continent };
    }
    case "continent":
      return state.mode === "continents" ? { ...state, continent: action.key, country: null } : state;
    case "clear":
      if (state.country) return { ...state, country: null };
      if (state.continent) return { ...state, continent: null };
      return state;
    case "show":
      return { mode: "country", country: action.code.toUpperCase(), continent: null };
    case "world":
      return INITIAL_STATE;
  }
}

/** Whether a details panel is open: a country, or in Continents mode a continent. */
export function detailsOpen(state: MapState): boolean {
  return !!state.country || (state.mode === "continents" && !!state.continent);
}

// ------------------------------------------------------------------ names and search

/** The name of a country in a language, from Intl.DisplayNames, with the English fallback of the outline data. */
export function countryName(code: string, locale: string, fallback?: string, names?: Intl.DisplayNames | null): string {
  const c = code.toUpperCase();
  try {
    const n = (names ?? new Intl.DisplayNames([locale], { type: "region" })).of(c);
    if (n && n !== c) return n;
  } catch {
    /* no Intl.DisplayNames or not a region code */
  }
  return fallback || c;
}

/** The flag of a country as an emoji (two regional indicator letters), or "" for a code that is not two letters. */
export function flagEmoji(code: string): string {
  if (!/^[A-Za-z]{2}$/.test(code)) return "";
  return String.fromCodePoint(...[...code.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

export interface PickerItem {
  code: string;
  name: string;
  /** Other spellings to search (the English name and the code). */
  alt?: string[];
  value: number;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ًͯ-ٟ]/g, "").toLowerCase().trim();

/**
 * The countries of the picker for what was typed: those that start with it first, then those with a word that starts with it, then those that
 * contain it; the code counts as a start. Inside each group, countries with data come first (most first), then by name. Nothing typed: all
 * of them, with data first.
 */
export function searchCountries(items: PickerItem[], query: string, locale = "en"): PickerItem[] {
  const q = fold(query);
  const order = (a: PickerItem, b: PickerItem) => (b.value > 0 ? 1 : 0) - (a.value > 0 ? 1 : 0) || b.value - a.value || a.name.localeCompare(b.name, locale);
  if (!q) return [...items].sort(order);
  const scored: { item: PickerItem; score: number }[] = [];
  for (const item of items) {
    const names = [item.name, ...(item.alt ?? [])].map(fold);
    let score = 99;
    for (const n of names) {
      if (n.startsWith(q)) score = Math.min(score, 0);
      else if (n.split(/[\s\-'’().,]+/).some((w) => w.startsWith(q))) score = Math.min(score, 1);
      else if (n.includes(q)) score = Math.min(score, 2);
    }
    if (item.code.toLowerCase() === q || item.code.toLowerCase().startsWith(q)) score = Math.min(score, 0);
    if (score < 99) scored.push({ item, score });
  }
  return scored.sort((a, b) => a.score - b.score || order(a.item, b.item)).map((x) => x.item);
}
