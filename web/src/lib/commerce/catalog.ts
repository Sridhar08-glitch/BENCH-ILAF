// Finding products in a shop: the category of a product, the category chips, and the search box. Pure functions, shared by the
// public card and the owner's Products page, so both behave the same in English and in Arabic.

/** The search box shows up when a shop has more products than this. */
export const SEARCH_MIN_ITEMS = 8;

interface HasCategory {
  category?: string | null;
  meta?: Record<string, unknown> | null;
}
interface Searchable extends HasCategory {
  title: string;
  description?: string | null;
  badge?: string | null;
}

/** Text made comparable: lower case, no accents, no Arabic vowel marks or stretching, one spelling for the Arabic letters
 *  people type in several ways (alef, yaa, taa marbuta), single spaces. */
export function foldText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ًͯ-ٰٟـ]/g, "")
    .replace(/[آأإٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** The category of a product: its own field, else the menu group older products kept in `meta.category`; "" when it has none. */
export function productCategory(p: HasCategory): string {
  const own = typeof p.category === "string" ? p.category.trim() : "";
  if (own) return own;
  const legacy = p.meta?.category;
  return typeof legacy === "string" ? legacy.trim() : "";
}

/** The categories in use, once each (spelled as first seen), in the order they first appear. */
export function categoryList(products: readonly HasCategory[]): string[] {
  const seen = new Map<string, string>();
  for (const p of products) {
    const c = productCategory(p);
    const key = foldText(c);
    if (c && !seen.has(key)) seen.set(key, c);
  }
  return [...seen.values()];
}

/** True when every word typed is found in the title, description, badge or category. An empty search matches everything. */
export function matchesQuery(p: Searchable, query: string): boolean {
  const terms = foldText(query).split(" ").filter(Boolean);
  if (terms.length === 0) return true;
  const hay = foldText([p.title, p.description ?? "", p.badge ?? "", productCategory(p)].join(" "));
  return terms.every((t) => hay.includes(t));
}

/** The products that match the search and the chosen category ("" is every category). */
export function filterProducts<T extends Searchable>(products: readonly T[], opts: { query?: string; category?: string }): T[] {
  const wanted = foldText(opts.category ?? "");
  return products.filter((p) => (!wanted || foldText(productCategory(p)) === wanted) && matchesQuery(p, opts.query ?? ""));
}

export const showSearch = (count: number) => count > SEARCH_MIN_ITEMS;
