// The fixed shape of the home page sections (ids, colors, counts). The words are in lib/i18n/en/home.ts and ar/home.ts.
import { tk } from "@/lib/i18n";

export type Tone = "o" | "b" | "g";
export const TONE_COLOR: Record<Tone, string> = { o: "#FF6B35", b: "#3B82F6", g: "#10B981" };

export const SHARE_SCENES = [
  { id: "scan", tone: "o", title: tk("home.share.scan.t"), short: tk("home.share.scan.s"), long: tk("home.share.scan.c") },
  { id: "tap", tone: "b", title: tk("home.share.tap.t"), short: tk("home.share.tap.s"), long: tk("home.share.tap.c") },
  { id: "link", tone: "g", title: tk("home.share.link.t"), short: tk("home.share.link.s"), long: tk("home.share.link.c") },
  { id: "vcard", tone: "o", title: tk("home.share.vcard.t"), short: tk("home.share.vcard.s"), long: tk("home.share.vcard.c") },
  { id: "mail", tone: "b", title: tk("home.share.mail.t"), short: tk("home.share.mail.s"), long: tk("home.share.mail.c") },
  { id: "video", tone: "g", title: tk("home.share.video.t"), short: tk("home.share.video.s"), long: tk("home.share.video.c") },
  { id: "paper", tone: "o", title: tk("home.share.paper.t"), short: tk("home.share.paper.s"), long: tk("home.share.paper.c") },
  { id: "web", tone: "b", title: tk("home.share.web.t"), short: tk("home.share.web.s"), long: tk("home.share.web.c") },
] as const;
export type SceneId = (typeof SHARE_SCENES)[number]["id"];

/** The ten tiles of "Everything inside": the color of the tile, its size in the mosaic, the number of chips and of features in its list. */
export const FEATURE_GROUPS = [
  { id: "cards", tone: "o", tile: "co", size: "big", chips: 3, items: 8, art: "cards" },
  { id: "share", tone: "b", tile: "cw", size: "", chips: 3, items: 9 },
  { id: "contacts", tone: "g", tile: "cb", size: "", chips: 3, items: 9 },
  { id: "store", tone: "o", tile: "ck", size: "tall", chips: 4, items: 10 },
  { id: "events", tone: "b", tile: "cg", size: "", chips: 3, items: 8 },
  { id: "network", tone: "g", tile: "cw", size: "wide", chips: 4, items: 8, art: "dots" },
  { id: "teams", tone: "o", tile: "co", size: "", chips: 3, items: 9 },
  { id: "analytics", tone: "b", tile: "cb", size: "", chips: 3, items: 7, art: "bars" },
  { id: "tools", tone: "g", tile: "cw", size: "", chips: 3, items: 5 },
  { id: "account", tone: "o", tile: "cg", size: "wide", chips: 3, items: 9 },
] as const;
export type FeatureGroupId = (typeof FEATURE_GROUPS)[number]["id"];

/** Positions in the design list drawn as the little stack of cards on the first tile. */
export const MOSAIC_CARDS = [3, 7, 11] as const;

/** Brand colors of the team demo. */
export const BRAND_COLORS = [
  { id: "emerald", color: "#10B981", name: tk("home.team.emerald") },
  { id: "ocean", color: "#3B82F6", name: tk("home.team.ocean") },
  { id: "sunset", color: "#FF6B35", name: tk("home.team.sunset") },
  { id: "ink", color: "#0A0A0A", name: tk("home.team.ink") },
] as const;

export const TEAM_PEOPLE = [
  { initials: tk("home.team.p1i"), name: tk("home.team.p1n"), role: tk("home.team.p1r") },
  { initials: tk("home.team.p2i"), name: tk("home.team.p2n"), role: tk("home.team.p2r") },
  { initials: tk("home.team.p3i"), name: tk("home.team.p3n"), role: tk("home.team.p3r") },
  { initials: tk("home.team.p4i"), name: tk("home.team.p4n"), role: tk("home.team.p4r") },
] as const;

/** The follow-up board: four stages, four sample people (stage = where they start). */
export const FOLLOW_STAGES = [tk("home.fu.stage1"), tk("home.fu.stage2"), tk("home.fu.stage3"), tk("home.fu.stage4")] as const;
export const FOLLOW_PEOPLE = [
  { name: tk("home.fu.c1n"), source: tk("home.fu.c1s"), stage: 0, date: tk("home.fu.noDate") },
  { name: tk("home.fu.c2n"), source: tk("home.fu.c2s"), stage: 0, date: tk("home.fu.noDate") },
  { name: tk("home.fu.c3n"), source: tk("home.fu.c3s"), stage: 1, date: tk("home.fu.friday") },
  { name: tk("home.fu.c4n"), source: tk("home.fu.c4s"), stage: 2, date: tk("home.fu.nextWeek") },
] as const;
export const FOLLOW_WHEN = [tk("home.fu.q1"), tk("home.fu.q2"), tk("home.fu.q3"), tk("home.fu.q4")] as const;
export const KPIS = [
  { label: tk("home.fu.k1"), value: 1480, delta: 18, tone: "kb", points: "0,40 25,34 50,38 75,26 100,30 125,18 150,22 175,10 200,14" },
  { label: tk("home.fu.k2"), value: 312, delta: 9, tone: "ko", points: "0,36 25,40 50,30 75,32 100,22 125,26 150,14 175,18 200,8" },
  { label: tk("home.fu.k3"), value: 94, delta: 24, tone: "kg", points: "0,42 25,38 50,40 75,28 100,34 125,20 150,24 175,12 200,6" },
] as const;
export const GEO = [
  { label: tk("home.fu.g1"), pct: 64, color: "#3B82F6" },
  { label: tk("home.fu.g2"), pct: 18, color: "#FF6B35" },
  { label: tk("home.fu.g3"), pct: 10, color: "#10B981" },
  { label: tk("home.fu.g4"), pct: 8, color: "#0A0A0A" },
] as const;
export const DEVICES = [
  { label: tk("home.fu.u1"), color: "#3B82F6" },
  { label: tk("home.fu.u2"), color: "#FF6B35" },
  { label: tk("home.fu.u3"), color: "#10B981" },
] as const;

export const POLL_OPTIONS = [
  { label: tk("home.ev.o1"), votes: 38 },
  { label: tk("home.ev.o2"), votes: 27 },
  { label: tk("home.ev.o3"), votes: 35 },
] as const;
export const AGENDA = [
  { time: "10:00", title: tk("home.ev.a1") },
  { time: "11:30", title: tk("home.ev.a2") },
  { time: "13:00", title: tk("home.ev.a3") },
] as const;
export const EVENT_TAGS = [tk("home.ev.t1"), tk("home.ev.t2"), tk("home.ev.t3"), tk("home.ev.t4"), tk("home.ev.t5"), tk("home.ev.t6"), tk("home.ev.t7"), tk("home.ev.t8")] as const;
export const DISCOVER_TAGS = [tk("home.ev.d1"), tk("home.ev.d2"), tk("home.ev.d3"), tk("home.ev.d4"), tk("home.ev.d5"), tk("home.ev.d6"), tk("home.ev.d7"), tk("home.ev.d8")] as const;
export const DISCOVER_PEOPLE = [
  { name: tk("home.ev.p1n"), role: tk("home.ev.p1r"), words: tk("home.ev.p1k"), color: "#FF6B35" },
  { name: tk("home.ev.p2n"), role: tk("home.ev.p2r"), words: tk("home.ev.p2k"), color: "#3B82F6" },
  { name: tk("home.ev.p3n"), role: tk("home.ev.p3r"), words: tk("home.ev.p3k"), color: "#10B981" },
] as const;
