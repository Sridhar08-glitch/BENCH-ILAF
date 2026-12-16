// Pure helpers of the staff "Company designs" screen: domains, status words, counts and the sample card a design is previewed with.
import { buildBench, type BenchCardData } from "@/lib/packs/bridge";
import type { StaffCompanyPack } from "@/lib/types";

/** A web domain as staff typed it ("@Pearlbank.com", "https://pearlbank.com/about") reduced to "pearlbank.com", or null when it is not a domain. */
export function normaliseDomain(input: string): string | null {
  let v = input.trim().toLowerCase();
  v = v.replace(/^[a-z]+:\/\//, "").replace(/^@/, "").replace(/^www\./, "");
  v = v.split(/[/?#]/)[0];
  if (v.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(v)) return null;
  return v;
}

/** Add some typed domains to a list: duplicates are dropped, the ones that are not domains come back in `bad`. */
export function addDomains(list: string[], typed: string): { list: string[]; bad: string[] } {
  const bad: string[] = [];
  const out = [...list];
  for (const part of typed.split(/[\s,;]+/).filter(Boolean)) {
    const d = normaliseDomain(part);
    if (!d) bad.push(part);
    else if (!out.includes(d)) out.push(d);
  }
  return { list: out, bad };
}

export function readyCount(pack: Pick<StaffCompanyPack, "designs">): number {
  return pack.designs.filter((d) => d.ready && d.enabled).length;
}

export function statusWord(pack: Pick<StaffCompanyPack, "enabled">): "Approved & on" | "Off" {
  return pack.enabled ? "Approved & on" : "Off";
}

/** Why a pack cannot be turned on yet, or "" when it can. */
export function enableProblem(pack: Pick<StaffCompanyPack, "approval_note" | "designs">, note: string): string {
  if (!note.trim()) return "Write who approved this company, and why, before turning it on.";
  if (!pack.designs.some((d) => d.ready)) return "Mark at least one design as ready first.";
  return "";
}

const SAMPLE_ITEMS = [
  { kind: "Mobile", value: "+974 5555 0100" }, { kind: "WhatsApp", value: "+974 5555 0100" }, { kind: "Email", value: "layla@example.com" },
  { kind: "Website", value: "example.com" }, { kind: "LinkedIn", value: "layla" }, { kind: "Location", value: "West Bay, Doha" },
  { kind: "Instagram", value: "layla" }, { kind: "X", value: "layla" }, { kind: "Telegram", value: "layla" }, { kind: "Custom", value: "files.example.com/brochure.pdf", label: "Brochure" },
];

/** The sample card a design is previewed with: 2 to 10 contacts, English or Arabic. */
export function sampleBench(pack: Pick<StaffCompanyPack, "colors" | "logo_url">, n: number, lang: "en" | "ar", origin: string): { data: BenchCardData; actions: ReturnType<typeof buildBench>["actions"] } {
  const ar = lang === "ar";
  const labels: Record<string, string> = ar
    ? { Mobile: "اتصال", WhatsApp: "واتساب", Email: "البريد", Website: "الموقع", Location: "الموقع الجغرافي", Custom: "رابط" }
    : { Mobile: "Call", Email: "Email", Website: "Website", Location: "Location", Custom: "Link" };
  return buildBench(
    {
      name: ar ? "ليلى آل ثاني" : "Layla Al Thani", nameAr: "ليلى آل ثاني", title: ar ? "مديرة علاقات" : "Relationship Manager", company: ar ? "شركة تجريبية" : "Sample Company", photoUrl: null,
      items: SAMPLE_ITEMS.slice(0, Math.min(10, Math.max(2, n))),
    },
    lang,
    { origin, vcardUrl: "/sample.vcf", saveLabel: ar ? "حفظ جهة الاتصال" : "Save contact", labelOf: (k) => labels[k] ?? k, logoUrl: pack.logo_url, colors: pack.colors },
  );
}
