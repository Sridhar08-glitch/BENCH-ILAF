// Longitude/latitude to the coordinates of the world map in world.ts. The map was drawn with a Natural Earth projection; these
// constants were fitted to its 34 city pins (largest error 0.07 units of the 1000 x 500 box), so any place lands where it should.
const A = 182.79855553032536;
const X0 = 499.99669794841935;
const Y0 = 287.066607377411;
const RAD = Math.PI / 180;

/** Natural Earth projection of a place, in the coordinates of WORLD (a 1000 x 500 box). */
export function projectLonLat(lon: number, lat: number): [number, number] {
  const l = lon * RAD, p = lat * RAD, p2 = p * p, p4 = p2 * p2;
  const rx = l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)));
  const ry = p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)));
  return [Math.round((A * rx + X0) * 10) / 10, Math.round((Y0 - A * ry) * 10) / 10];
}

/** A representative point (longitude, latitude) of a country, by ISO 3166-1 alpha-2 code, for the pins of "where people open your card". */
export const COUNTRY_POINT: Record<string, [number, number]> = {
  QA: [51.2, 25.3], AE: [54.4, 24.3], SA: [45.0, 24.0], KW: [47.6, 29.3], BH: [50.55, 26.05], OM: [57.0, 21.5], YE: [47.5, 15.5], IQ: [43.7, 33.2],
  IR: [53.7, 32.4], JO: [36.5, 31.2], LB: [35.85, 33.85], SY: [38.5, 35.0], IL: [34.9, 31.4], PS: [35.2, 31.9], TR: [35.2, 39.0], EG: [30.0, 26.8],
  LY: [17.2, 27.0], TN: [9.5, 34.0], DZ: [2.6, 28.0], MA: [-6.3, 31.8], SD: [30.0, 15.5], ET: [39.5, 8.6], KE: [37.9, 0.2], TZ: [34.8, -6.3],
  NG: [8.1, 9.6], GH: [-1.0, 7.9], ZA: [24.7, -29.0], AO: [17.5, -12.3], SN: [-14.5, 14.5], CI: [-5.5, 7.6], CM: [12.4, 5.7], UG: [32.4, 1.4],
  GB: [-2.0, 54.0], IE: [-8.0, 53.2], FR: [2.4, 46.6], DE: [10.4, 51.1], NL: [5.3, 52.2], BE: [4.6, 50.6], CH: [8.2, 46.8], AT: [14.1, 47.6],
  IT: [12.6, 42.8], ES: [-3.7, 40.2], PT: [-8.0, 39.6], GR: [22.0, 39.0], SE: [16.0, 62.0], NO: [9.0, 61.0], DK: [9.5, 56.0], FI: [26.0, 63.0],
  PL: [19.4, 52.1], CZ: [15.5, 49.8], RO: [25.0, 45.9], HU: [19.4, 47.2], UA: [31.0, 49.0], RU: [60.0, 58.0], KZ: [67.0, 48.0], UZ: [64.0, 41.5],
  IN: [79.0, 22.0], PK: [69.3, 30.0], BD: [90.3, 23.8], LK: [80.7, 7.8], NP: [84.0, 28.3], AF: [66.0, 33.9], CN: [103.8, 35.8], HK: [114.17, 22.32],
  TW: [121.0, 23.7], JP: [138.3, 36.5], KR: [127.8, 36.4], SG: [103.8, 1.35], MY: [102.0, 4.2], TH: [101.0, 15.0], VN: [106.3, 16.5], ID: [113.9, -0.8],
  PH: [122.0, 12.8], AU: [134.0, -25.0], NZ: [172.0, -41.5], US: [-98.0, 39.0], CA: [-100.0, 56.0], MX: [-102.0, 23.6], BR: [-52.0, -10.0],
  AR: [-64.0, -34.0], CL: [-71.0, -33.0], CO: [-74.0, 4.5], PE: [-75.0, -10.0], VE: [-66.0, 7.0],
};

/** The map position of a country code, or null when the code is unknown (for example "unknown"). */
export function countryXY(code: string): [number, number] | null {
  const p = COUNTRY_POINT[code.toUpperCase()];
  return p ? projectLonLat(p[0], p[1]) : null;
}
