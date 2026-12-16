// Continents and the Gulf countries for the analytics map, by ISO 3166-1 alpha-2 code. Pure data and helpers, no outlines (those are in countries.ts).

export type ContinentKey = "AF" | "AS" | "EU" | "NA" | "SA" | "OC";

/** The six populated continents, in the order they are listed. */
export const CONTINENTS: ContinentKey[] = ["AF", "AS", "EU", "NA", "SA", "OC"];

/** English names, the fallback; the screens use the translated names. */
export const CONTINENT_NAMES: Record<ContinentKey, string> = {
  AF: "Africa", AS: "Asia", EU: "Europe", NA: "North America", SA: "South America", OC: "Oceania",
};

/** The six Gulf Cooperation Council countries. */
export const GCC: readonly string[] = ["QA", "AE", "SA", "KW", "BH", "OM"];

/** Countries drawn greyed beside the Gulf in Gulf mode. */
export const GULF_NEIGHBOURS: readonly string[] = ["YE", "IQ", "IR", "JO", "SY", "IL", "PS", "EG", "SD", "ER", "DJ", "SO", "ET", "TR", "PK", "AF", "TM", "LB", "CY"];

const LISTS: Record<ContinentKey, string> = {
  AF: "DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW IO TF",
  AS: "AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE",
  EU: "AX AL AD AT BY BE BA BG HR CZ DK EE FO FI FR DE GI GR GG VA HU IS IE IM IT JE XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SJ SE CH UA GB",
  NA: "AI AG AW BS BB BZ BM BQ VG CA KY CR CU CW DM DO SV GL GD GP GT HT HN JM MQ MX MS NI PA PR BL KN LC MF PM VC SX TT TC US VI",
  SA: "AR BO BR CL CO EC FK GF GY PY PE SR UY VE GS",
  OC: "AS AU CK FJ PF GU KI MH FM NR NC NZ NU NF MP PW PG PN WS SB TK TO TV VU WF UM",
};

/** ISO2 -> continent for every country and territory we know. Antarctica has no people to count, so it is not listed. */
export const CONTINENT_OF: Readonly<Record<string, ContinentKey>> = (() => {
  const map: Record<string, ContinentKey> = {};
  for (const key of CONTINENTS) for (const code of LISTS[key].split(" ")) map[code] = key;
  return map;
})();

/** The continent of a country code (upper or lower case), or null for an unknown code, "unknown" and Antarctica. */
export function continentOf(code: string): ContinentKey | null {
  return CONTINENT_OF[code.toUpperCase()] ?? null;
}

export function isGcc(code: string): boolean {
  return GCC.includes(code.toUpperCase());
}
