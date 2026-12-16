// Generates web/src/lib/geo/countries.ts: one SVG outline per country in the 1000 x 500 Natural Earth box of src/lib/geo/world.ts.
//
// How to regenerate (the data packages are NOT part of the app; install them in a scratch folder outside the repo):
//   mkdir geo-scratch && cd geo-scratch && npm init -y && npm i d3-geo topojson-client world-atlas
//   node <repo>/web/scripts/geo/gen-countries.mjs <repo>/web/src/lib/geo/countries.ts
// (run from the scratch folder; the first argument is the file to write). Data: Natural Earth via the `world-atlas` package (public domain).
//
// What it does: the projection is fitted exactly as world.ts was (all land except Antarctica into [6,6]-[994,494]) so existing pins line up.
// Every 110m country with an ISO 3166-1 alpha-2 code is drawn; N. Cyprus joins Cyprus and Somaliland joins Somalia, Kosovo is XK. Countries the
// 110m set leaves out (Bahrain, Singapore, Malta, island states...) come from the 50m set. Small countries also get a finer 50m outline `dd`
// used when the map zooms to them. Coordinates are rounded to 1 decimal and tiny islands are dropped.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.cwd() + "/");
const { feature, merge } = require("topojson-client");
const { geoNaturalEarth1, geoPath } = require("d3-geo");

const out = process.argv[2];
if (!out) throw new Error("usage: node gen-countries.mjs <path of countries.ts>");
const load = (r) => JSON.parse(fs.readFileSync(`node_modules/world-atlas/countries-${r}.json`, "utf8"));
const t110 = load("110m"), t50 = load("50m");

const dn = new Intl.DisplayNames(["en"], { type: "region" });
const byName = {};
const OBSOLETE = new Set("AN BU CS DD FX HV NH NT QO RH SU TP UK VD YD YU ZR EU UN EZ AC CP DG EA IC TA".split(" "));
for (const a of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") for (const b of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
  if (OBSOLETE.has(a + b)) continue;
  let n; try { n = dn.of(a + b); } catch { continue; }
  if (n && n !== a + b && !byName[n.toLowerCase()]) byName[n.toLowerCase()] = a + b; // first code wins: GB before the reserved UK, FR before FX
}
const ALIAS = {
  "W. Sahara": "EH", "United States of America": "US", "Dem. Rep. Congo": "CD", "Dominican Rep.": "DO", "Falkland Is.": "FK",
  "Côte d'Ivoire": "CI", "Central African Rep.": "CF", Congo: "CG", "Eq. Guinea": "GQ", Palestine: "PS", Myanmar: "MM", Turkey: "TR", "Solomon Is.": "SB",
  "Bosnia and Herz.": "BA", Macedonia: "MK", "Trinidad and Tobago": "TT", "S. Sudan": "SS", Vatican: "VA", "Marshall Is.": "MH", "N. Mariana Is.": "MP",
  "U.S. Virgin Is.": "VI", "Saint Helena": "SH", "Pitcairn Is.": "PN", "Cayman Is.": "KY",
  "British Virgin Is.": "VG", "Turks and Caicos Is.": "TC", "São Tomé and Principe": "ST", "St. Vin. and Gren.": "VC", "Saint Lucia": "LC", "St. Kitts and Nevis": "KN",
  "Cook Is.": "CK", "St. Pierre and Miquelon": "PM", "Wallis and Futuna Is.": "WF", "St-Martin": "MF", "St-Barthélemy": "BL", "Fr. Polynesia": "PF", Åland: "AX",
  "Faeroe Is.": "FO", Macao: "MO", "Hong Kong": "HK", "Cabo Verde": "CV", "Antigua and Barb.": "AG", Kosovo: "XK", eSwatini: "SZ", Czechia: "CZ",
};
// Left out: no people to count there (Antarctica, uninhabited territories) or no ISO code.
const SKIP = new Set(["Antarctica", "Siachen Glacier", "Indian Ocean Ter.", "Ashmore and Cartier Is.", "Heard I. and McDonald Is.", "S. Geo. and the Is.", "Br. Indian Ocean Ter.", "Fr. S. Antarctic Lands"]);
const MERGE_INTO = { "N. Cyprus": "CY", Somaliland: "SO" };
const iso2Of = (name) => ALIAS[name] ?? byName[name.toLowerCase()];

const W = 1000, H = 500;
const land = merge(t110, t110.objects.countries.geometries.filter((g) => g.properties.name !== "Antarctica"));
const proj = geoNaturalEarth1().fitExtent([[6, 6], [W - 6, H - 6]], land);
const path = geoPath(proj).digits(1);
const r1 = (n) => Math.round(n * 10) / 10;

/** Group the geometries of a topology by ISO2 (merging the ones that belong together). */
function byIso(topo) {
  const map = new Map();
  for (const g of topo.objects.countries.geometries) {
    const name = g.properties.name;
    if (SKIP.has(name)) continue;
    const code = MERGE_INTO[name] ?? iso2Of(name);
    if (!code) { console.warn("no ISO2 for", name); continue; }
    if (!map.has(code)) map.set(code, []);
    map.get(code).push(g);
  }
  return map;
}
/** Polygons of a group of geometries with their projected area and bounds; the tiny ones are dropped from `keep`. */
function parts(topo, geoms, minArea) {
  const list = [];
  for (const g of geoms) {
    const f = feature(topo, g);
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const coordinates of polys) {
      const poly = { type: "Polygon", coordinates };
      list.push({ poly, area: path.area(poly), b: path.bounds(poly) });
    }
  }
  const big = Math.max(...list.map((p) => p.area));
  const keep = list.filter((p) => p.area >= minArea || p.area === big);
  return { all: list, keep };
}
const dOf = (ps) => ps.map((p) => path(p.poly)).filter(Boolean).join("");
// Box of the main land: far-away outliers (French Guiana, the Aleutians, Svalbard...) do not stretch it.
const BOX_OVERRIDE = { US: [[-168, 18], [-66, 72]], FR: [[-5.2, 41.3], [9.7, 51.2]], NO: [[4, 57.9], [31.5, 71.3]], ES: [[-9.5, 35.9], [4.4, 43.9]], PT: [[-9.6, 36.9], [-6.1, 42.2]], NL: [[3.3, 50.7], [7.3, 53.6]] };
function bboxOf(code, ps) {
  if (BOX_OVERRIDE[code]) {
    const [[a, b], [c, d]] = BOX_OVERRIDE[code].map(([lo, la]) => proj([lo, la]));
    return [r1(Math.min(a, c)), r1(Math.min(b, d)), r1(Math.max(a, c)), r1(Math.max(b, d))];
  }
  const big = Math.max(...ps.map((p) => p.area));
  const main = ps.filter((p) => p.area >= big * 0.2);
  return [r1(Math.min(...main.map((p) => p.b[0][0]))), r1(Math.min(...main.map((p) => p.b[0][1]))), r1(Math.max(...main.map((p) => p.b[1][0]))), r1(Math.max(...main.map((p) => p.b[1][1])))];
}

const GCC = new Set(["QA", "AE", "SA", "KW", "BH", "OM"]);
const g110 = byIso(t110), g50 = byIso(t50);
const rows = [];
const codes = new Set([...g110.keys(), ...g50.keys()]);
for (const code of [...codes].sort()) {
  const from110 = g110.has(code);
  const topo = from110 ? t110 : t50;
  const { all, keep } = parts(topo, from110 ? g110.get(code) : g50.get(code), from110 ? 0 : 0.05);
  const bbox = bboxOf(code, all);
  const bigPart = all.reduce((a, b) => (b.area > a.area ? b : a));
  const c = path.centroid(bigPart.poly);
  const row = { iso2: code, name: dn.of(code), d: dOf(keep), bbox, centroid: [r1(c[0]), r1(c[1])] };
  const size = Math.max(bbox[2] - bbox[0], bbox[3] - bbox[1]);
  if (size < 6) row.tiny = true;
  // a finer outline for countries that are small on the world map (used when the map zooms in)
  if (from110 && g50.has(code) && (size < 12 || GCC.has(code))) {
    const fine = parts(t50, g50.get(code), 0.12);
    const dd = dOf(fine.keep);
    if (dd.length > row.d.length * 1.2 && (dd.length < 2500 || GCC.has(code))) row.dd = dd;
  }
  if (!row.d) { console.warn("empty outline", code); continue; }
  rows.push(row);
}

const body = rows.map((r) => `  ${JSON.stringify(r)},`).join("\n");
const src = `// Country outlines in the 1000 x 500 Natural Earth box of world.ts (same projection, so city pins line up).
// GENERATED by web/scripts/geo/gen-countries.mjs from Natural Earth 110m (50m for small countries) via world-atlas, public domain. Do not edit by hand.
// Loaded lazily with import() so it stays out of the main bundle; src/lib/geo/continents.ts adds the continent of each.
export interface CountryShapeRaw {
  iso2: string;
  /** English name, the fallback when Intl.DisplayNames is not available. */
  name: string;
  /** Outline (SVG path). */
  d: string;
  /** Finer outline, only for countries that are small on the world map. */
  dd?: string;
  /** Box of the main land: [x0, y0, x1, y1]. */
  bbox: [number, number, number, number];
  centroid: [number, number];
  /** Too small to tap on the world map: drawn with a marker. */
  tiny?: true;
}
export const COUNTRY_SHAPES: CountryShapeRaw[] = [
${body}
];
`;
fs.writeFileSync(out, src);
console.log(`${rows.length} countries, ${(src.length / 1024).toFixed(1)} KB, with fine outline: ${rows.filter((r) => r.dd).length}, tiny: ${rows.filter((r) => r.tiny).length}`);
