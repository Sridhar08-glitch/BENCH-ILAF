// The dev mock API's part for starter kits (sample content of a page style). Shapes follow web/.lab/STARTER-API.md.
// Loaded by mock-api.mjs: `starterRoute(ctx)` answers a call and returns true, or returns false for routes it does not know.
// Two sample kits, for the page styles 228 (Retro bloom) and 239 (Fresh Bowl), so the panel can be tried with `npm run mock-api`.
// Photos are read from web/.lab/starter-assets/<token>.jpg when that folder exists; otherwise a small drawn picture stands in.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".lab", "starter-assets");
const TOKEN = /^[a-z0-9-]+$/;

export const KITS = {
  228: {
    top: 228, name: "Zia Marlo", title: "Singer-songwriter", company: "Marlo Music", address: "Lisbon, Portugal",
    bio: "I write warm, sunny songs about small towns and long summers. New single out now, tour dates below.",
    cover: "i4", photo: "i13",
    items: [
      { kind: "WhatsApp", value: "+351 912 555 010", label: "" }, { kind: "Email", value: "hello@ziamarlo.example.com", label: "" },
      { kind: "Instagram", value: "https://instagram.com/ziamarlo", label: "" }, { kind: "Spotify", value: "https://open.spotify.com/artist/ziamarlo", label: "Listen" },
      { kind: "YouTube", value: "https://youtube.com/@ziamarlo", label: "" }, { kind: "Website", value: "https://ziamarlo.example.com", label: "" },
    ],
    products: [
      { title: "Summer Song, signed vinyl", description: "12 inch, limited run of 300", price: 28, currency: "USD", badge: "New", image: "i21" },
      { title: "Tour tee", description: "Organic cotton, sizes S to XL", price: 32, currency: "USD", badge: "", image: "i29" },
      { title: "Concert ticket, Lisbon", description: "Doors at 8 pm", price: 45, currency: "USD", badge: "", image: "i16" },
    ],
    gallery: ["i4", "i16", "i21"],
  },
  239: {
    top: 239, name: "Lena Ortiz", title: "Owner and head cook", company: "Fresh Bowl", address: "Valencia, Spain",
    bio: "Colourful bowls, breakfast boards and fresh juice, made every morning with local produce.",
    cover: "i22", photo: "i26",
    items: [
      { kind: "WhatsApp", value: "+34 600 555 020", label: "" }, { kind: "Email", value: "orders@freshbowl.example.com", label: "" },
      { kind: "Instagram", value: "https://instagram.com/freshbowl", label: "" }, { kind: "Menu", value: "https://freshbowl.example.com/menu", label: "Menu" },
      { kind: "Location", value: "Carrer de Colon 12, Valencia", label: "" },
    ],
    products: [
      { title: "Garden bowl", description: "Greens, avocado, chickpeas, lemon dressing", price: 12, currency: "USD", badge: "Best seller", image: "i22" },
      { title: "Brunch box", description: "Eggs, toast, fruit and a small juice", price: 18, currency: "USD", badge: "", image: "i12" },
      { title: "Avocado toast", description: "Sourdough, egg, chilli flakes", price: 9, currency: "USD", badge: "", image: "i9" },
      { title: "Crunch salad", description: "Roasted nuts, pomegranate, herbs", price: 11, currency: "USD", badge: "", image: "i35" },
    ],
    gallery: ["i12", "i22", "i17"],
  },
};

/** A small drawn picture for a token whose file is not there. */
function placeholder(token) {
  const hue = [...token].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  return { type: "image/svg+xml", data: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400"><rect width="600" height="400" fill="hsl(${hue} 55% 62%)"/><circle cx="300" cy="200" r="90" fill="hsl(${hue} 55% 82%)"/><text x="300" y="360" font-family="Arial" font-size="28" text-anchor="middle" fill="#fff">${token}</text></svg>`) };
}

function asset(token) {
  if (!TOKEN.test(token)) return null;
  const f = path.join(ASSETS, `${token}.jpg`);
  if (fs.existsSync(f)) return { type: "image/jpeg", data: fs.readFileSync(f) };
  return placeholder(token);
}

export function createStarter(core, extras) {
  const { id, now, E, send, BASE, storeMedia, cardPublic } = core;
  const url = (token) => (token ? `${BASE}/api/v1/public/starter/${token}.jpg` : null);
  const summary = (k) => ({ top: k.top, name: k.name, title: k.title, has: { cover: !!k.cover, photo: !!k.photo, links: k.items.length, products: k.products.length, gallery: k.gallery.length } });
  const preview = (k) => ({
    top: k.top, name: k.name, title: k.title, company: k.company, address: k.address, bio: k.bio, cover_url: url(k.cover), photo_url: url(k.photo),
    links: k.items, products: k.products.map((p) => ({ title: p.title, description: p.description, price: p.price, currency: p.currency, badge: p.badge, image_url: url(p.image) })),
    gallery_urls: k.gallery.map(url),
  });
  const reasonOf = (e) => (e?.code === "extra_limit" ? "limit" : "extra_required");

  /** Returns true when the call was answered here. `c` carries the helpers of mock-api's route(). */
  async function route(c) {
    const { p, m, body, res, user, cardFor } = c;
    let r;
    if (p === "starter" && m === "GET") {
      c.need();
      send(res, 200, { kits: Object.values(KITS).map(summary) });
      return true;
    }
    if ((r = /^starter\/(\d+)$/.exec(p)) && m === "GET") {
      c.need();
      const k = KITS[r[1]];
      if (!k) throw E(404, "not_found", "This design has no sample content.");
      send(res, 200, preview(k));
      return true;
    }
    if ((r = /^public\/starter\/([a-z0-9-]+)\.jpg$/.exec(p)) && m === "GET") {
      const a = asset(r[1]);
      send(res, 200, a.data, { "Content-Type": a.type, "Cache-Control": "public, max-age=86400" });
      return true;
    }
    if ((r = /^cards\/([^/]+)\/starter$/.exec(p)) && m === "POST") {
      const { c: card } = cardFor(r[1]);
      const k = KITS[body.top];
      if (!k) throw E(404, "not_found", "This design has no sample content.");
      const all = ["cover", "photo", "text", "links", "products", "gallery"];
      const parts = Array.isArray(body.parts) ? body.parts.filter((x) => all.includes(x)) : all;
      if (Array.isArray(body.parts) && parts.length !== body.parts.length) throw E(400, "validation_error", "Unknown part.", { parts: ["Choose from the parts of the sample."] });
      const applied = {};
      const skipped = {};
      if (parts.includes("cover") && k.cover) { card.cover_url = storeMedia(asset(k.cover)); applied.cover = true; }
      if (parts.includes("photo") && k.photo) { card.photo_url = storeMedia(asset(k.photo)); applied.photo = true; }
      if (parts.includes("text")) {
        Object.assign(card, { name: k.name, title: k.title, company: k.company, address: k.address, bio: k.bio });
        applied.text = true;
      }
      if (parts.includes("links")) {
        card.items = k.items.map((it, i) => ({ id: id(), kind: it.kind, value: it.value, label: it.label, on: true, icon: null, order: i }));
        applied.links = k.items.length;
      }
      if (parts.includes("products") && k.products.length) {
        try {
          extras.gate(card, "products");
          const list = extras.productsOf(card.id);
          list.splice(0, list.length);
          const sections = extras.sectionsList(card.id);
          let sec = sections.find((s) => s.kind === "products");
          if (!sec) { sec = { id: id(), kind: "products", order: sections.length, on: true, data: { title: "", layout: "grid" }, created_at: now(), updated_at: now() }; sections.push(sec); }
          k.products.forEach((pr, i) => {
            const img = pr.image ? { id: id(), url: storeMedia(asset(pr.image)) } : null;
            list.push(extras.mkProduct(card.id, { section_id: sec.id, title: pr.title, description: pr.description, price: Number(pr.price).toFixed(2), currency: pr.currency, badge: pr.badge, order: i, images: img ? [img] : [], image_url: img?.url ?? null }));
          });
          applied.products = k.products.length;
        } catch (e) {
          if (!e.status) throw e;
          skipped.products = reasonOf(e);
        }
      }
      if (parts.includes("gallery") && k.gallery.length) {
        try {
          extras.gate(card, "gallery");
          const sections = extras.sectionsList(card.id);
          if (!sections.some((s) => s.kind === "gallery")) sections.push({ id: id(), kind: "gallery", order: sections.length, on: true, data: {}, created_at: now(), updated_at: now() });
          applied.gallery = k.gallery.length; // the mock has no gallery pictures of its own: it only reports them
        } catch (e) {
          if (!e.status) throw e;
          skipped.gallery = reasonOf(e);
        }
      }
      card.updated_at = now();
      void user;
      send(res, 200, { applied, skipped, card: cardPublic(card) });
      return true;
    }
    return false;
  }
  return { route, kits: KITS };
}
