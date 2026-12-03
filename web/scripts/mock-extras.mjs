import { createBilling } from "./mock-extras-billing.mjs";
// The dev mock API's part for products with details, public product sections, orders and (below) per-card extras.
// Loaded by mock-api.mjs: `extrasRoute(ctx)` answers a call and returns true, or returns false for routes it does not know.
// Shapes follow the web app's expectations; the real shapes are in EXTRAS_API_CONTRACT.md.

/** A small SVG picture for the mock: a tinted square with a simple shape and a caption. */
function svg(bg, fg, label) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${fg}" stop-opacity=".55"/></linearGradient></defs><rect width="600" height="600" fill="url(#g)"/><path d="M180 190l90-50c20 30 40 45 60 45s40-15 60-45l90 50-50 90-45-25v210H275V255l-45 25z" fill="${fg}" opacity=".9"/><text x="300" y="560" font-family="Arial" font-size="34" font-weight="700" text-anchor="middle" fill="#fff" opacity=".9">${label}</text></svg>`;
}

export function createExtras(core) {
  const { db, id, now, days, BASE, E, send, storeMedia, parseMultipart } = core;
  const store = { products: new Map(), sections: new Map() }; // card id -> product[] / section[]

  const pic = (bg, fg, label) => {
    const mid = id();
    db.media.set(mid, { type: "image/svg+xml", data: Buffer.from(svg(bg, fg, label)) });
    return { id: id(), url: `${BASE}/media/${mid}` };
  };

  const mkProduct = (cardId, o) => ({
    id: id(), section_id: null, title: "", description: "", long_description: "", price: "0.00", currency: "QAR", image_url: null, images: [], options: [], min_qty: 1, max_qty: null, sku: "",
    badge: "", meta: {}, on: true, order: 0, stock: null, created_at: now(), updated_at: now(), ...o, card_id: cardId,
  });

  function seed() {
    const card = db.cards.find((c) => c.slug === "jasir");
    if (!card) return;
    const black = pic("#1f2937", "#111827", "Black");
    const red = pic("#fecaca", "#dc2626", "Red");
    const blue = pic("#bfdbfe", "#2563eb", "Blue");
    const list = [
      mkProduct(card.id, {
        title: "Linen shirt", description: "Soft summer shirt, made in Doha.", badge: "New", price: "180.00", sku: "LS-001", order: 0, min_qty: 1, max_qty: 6,
        long_description: "A relaxed, breathable linen shirt for the warm months.\nPre-washed for softness, with mother-of-pearl buttons.\n\nCare: machine wash cold, hang dry.",
        images: [black, red, blue], image_url: black.url,
        options: [
          { name: "Colour", type: "colour", values: [
            { label: "Black", hex: "#111827", price_delta: "0.00", stock: 4, image_id: black.id },
            { label: "Red", hex: "#dc2626", price_delta: "10.00", stock: 2, image_id: red.id },
            { label: "Blue", hex: "#2563eb", price_delta: "0.00", stock: 0, image_id: blue.id },
          ] },
          { name: "Size", type: "size", values: [{ label: "S", price_delta: "0.00", stock: 5 }, { label: "M", price_delta: "0.00", stock: 5 }, { label: "L", price_delta: "15.00", stock: 1 }, { label: "XL", price_delta: "15.00", stock: 0 }] },
          { name: "Engraving", type: "text", values: [{ label: "None", price_delta: "0.00" }, { label: "Initials", price_delta: "20.00" }] },
        ],
      }),
      mkProduct(card.id, { title: "Ceramic mug", description: "Hand glazed, 300 ml.", price: "45.00", order: 1, images: [pic("#fde68a", "#d97706", "Mug")], stock: 12 }),
      mkProduct(card.id, { title: "Gift card", description: "Any amount you like.", price: "100.00", order: 2, min_qty: 2, max_qty: 10, badge: "Gift" }),
      mkProduct(card.id, { title: "Limited tote", description: "Gone for now.", price: "60.00", order: 3, stock: 0 }),
    ];
    for (const p of list) if (p.images.length) p.image_url = p.images[0].url;
    store.products.set(card.id, list);
    store.sections.set(card.id, [{ id: "sec-products", kind: "products", order: 0, on: true, data: { title: "", layout: "grid" } }]);
  }

  const sectionsList = (cardId) => {
    if (!store.sections.has(cardId)) store.sections.set(cardId, []);
    return store.sections.get(cardId);
  };

  const productsOf = (cardId) => {
    if (!store.products.has(cardId)) store.products.set(cardId, []);
    return store.products.get(cardId);
  };
  const withOrder = (images) => images.map((img, i) => ({ id: img.id, url: img.url, order: i, is_cover: i === 0 }));
  const owner = (p) => {
    const { card_id: _c, ...rest } = p;
    return { ...rest, images: withOrder(p.images) };
  };
  /** The public view of a product: the same fields, with sold_out in place of the figures of a hidden stock. */
  const publicProduct = (p) => {
    const { card_id: _c, on: _o, order: _r, created_at: _a, updated_at: _u, section_id: _s, stock, ...rest } = p;
    const options = p.options.map((g) => ({ ...g, values: g.values.map(({ stock: vs, ...v }) => ({ ...v, sold_out: vs !== null && vs !== undefined && vs <= 0 })) }));
    const max = p.max_qty === null ? (stock === null ? null : Math.max(0, stock)) : stock === null ? p.max_qty : Math.min(p.max_qty, Math.max(0, stock));
    return { ...rest, options, images: withOrder(p.images), max_qty: max, sold_out: stock !== null && stock <= 0 };
  };

  function sectionsFor(card) {
    const out = [];
    for (const sec of sectionsList(card.id).filter((s) => s.on)) {
      if (sec.kind !== "products") { out.push({ id: sec.id, kind: sec.kind, order: sec.order, data: sec.data }); continue; }
      const items = productsOf(card.id).filter((p) => p.on && (p.section_id === sec.id || p.section_id === null));
      if (items.length > 0) out.push({ id: sec.id, kind: "products", order: sec.order, data: { ...sec.data, items: items.map(publicProduct) } });
    }
    return out;
  }

  function clean(body, current) {
    const out = {};
    const text = (k, max) => { if (body[k] !== undefined) out[k] = String(body[k] ?? "").slice(0, max); };
    text("title", 80); text("description", 300); text("long_description", 2000); text("badge", 20); text("sku", 40);
    if (body.price !== undefined) {
      if (!/^\d{1,8}(\.\d{1,2})?$/.test(String(body.price))) throw E(400, "validation_error", "Check the highlighted fields.", { price: ["Enter a price like 12.50."] });
      out.price = Number(body.price).toFixed(2);
    }
    if (body.currency !== undefined) out.currency = String(body.currency).toUpperCase().slice(0, 3);
    for (const k of ["on", "stock", "order", "section_id", "meta"]) if (body[k] !== undefined) out[k] = body[k];
    for (const k of ["min_qty", "max_qty"]) {
      if (body[k] === undefined) continue;
      if (body[k] === null || body[k] === "") out[k] = k === "min_qty" ? 1 : null;
      else if (!Number.isInteger(body[k]) || body[k] < 1 || body[k] > 99) throw E(400, "validation_error", "Check the highlighted fields.", { [k]: ["Use a whole number from 1 to 99."] });
      else out[k] = body[k];
    }
    const min = out.min_qty ?? current?.min_qty ?? 1;
    const max = out.max_qty !== undefined ? out.max_qty : current?.max_qty ?? null;
    if (max !== null && max < min) throw E(400, "validation_error", "Check the highlighted fields.", { max_qty: ["The maximum cannot be below the minimum."] });
    if (body.options !== undefined) {
      if (!Array.isArray(body.options) || body.options.length > 3) throw E(400, "validation_error", "Check the highlighted fields.", { options: ["Up to 3 option groups."] });
      out.options = body.options.map((g) => ({
        name: String(g.name ?? "").slice(0, 40), type: ["colour", "size", "text"].includes(g.type) ? g.type : "text",
        values: (Array.isArray(g.values) ? g.values : []).slice(0, 12).map((v) => ({
          id: v.id || id(), label: String(v.label ?? "").slice(0, 40), ...(v.hex ? { hex: String(v.hex).slice(0, 7) } : {}), price_delta: (() => { const n = Number(v.price_delta || 0); if (!(n >= 0)) throw E(400, "validation_error", "Check the highlighted fields.", { options: ["An extra price is zero or more."] }); return n.toFixed(2); })(),
          stock: v.stock === undefined || v.stock === "" ? null : v.stock, image_id: v.image_id || null,
        })),
      }));
    }
    return out;
  }

  /** Returns true when the call was answered here. `c` carries the helpers of mock-api's route(). */
  async function route(c) {
    const { p, m, body, res, ct, raw, cardFor } = c;
    let r;
    if ((r = /^cards\/([^/]+)\/products$/.exec(p))) {
      const { c: card } = cardFor(r[1]);
      if (m === "GET") { send(res, 200, productsOf(card.id).map(owner)); return true; }
      if (m === "POST") {
        const list = productsOf(card.id);
        billing.gate(card, "products", { counting: true });
        const prod = mkProduct(card.id, { ...clean(body, null), title: String(body.title || "").slice(0, 80) || "Product" });
        list.push(prod);
        send(res, 201, owner(prod));
        return true;
      }
    }
    if ((r = /^cards\/([^/]+)\/products\/([^/]+)$/.exec(p))) {
      const { c: card } = cardFor(r[1]);
      const list = productsOf(card.id);
      const prod = list.find((x) => x.id === r[2]);
      if (!prod) throw E(404, "not_found", "Product not found.");
      if (m === "PATCH") {
        if (body.image === null) { prod.images = []; prod.image_url = null; }
        Object.assign(prod, clean(body, prod), { updated_at: now() });
        send(res, 200, owner(prod));
        return true;
      }
      if (m === "DELETE") { list.splice(list.indexOf(prod), 1); send(res, 204); return true; }
    }
    if ((r = /^cards\/([^/]+)\/products\/([^/]+)\/image$/.exec(p)) && m === "POST") {
      const { c: card } = cardFor(r[1]);
      const prod = productsOf(card.id).find((x) => x.id === r[2]);
      if (!prod) throw E(404, "not_found", "Product not found.");
      const part = parseMultipart(raw, ct).file;
      const url = storeMedia(part);
      prod.images = [{ id: id(), url }];
      prod.image_url = url;
      send(res, 200, { image_url: url });
      return true;
    }
    if ((r = /^cards\/([^/]+)\/products\/([^/]+)\/images(?:\/([^/]+))?$/.exec(p))) {
      const { c: card } = cardFor(r[1]);
      const prod = productsOf(card.id).find((x) => x.id === r[2]);
      if (!prod) throw E(404, "not_found", "Product not found.");
      const list = () => withOrder(prod.images);
      const sync = () => { prod.image_url = prod.images[0]?.url ?? null; };
      if (!r[3] && m === "GET") { send(res, 200, list()); return true; }
      if (!r[3] && m === "POST") {
        if (prod.images.length >= 6) throw E(400, "validation_error", "A product has up to 6 pictures.", { file: ["A product has up to 6 pictures."] });
        const img = { id: id(), url: storeMedia(parseMultipart(raw, ct).file) };
        prod.images.push(img);
        sync();
        send(res, 201, withOrder(prod.images).find((x) => x.id === img.id));
        return true;
      }
      if (r[3] === "reorder" && m === "POST") {
        const ids = Array.isArray(body.ids) ? body.ids : [];
        if (ids.length !== prod.images.length || !ids.every((i) => prod.images.some((x) => x.id === i))) throw E(400, "validation_error", "Send every picture id.", { ids: ["Send every picture id."] });
        prod.images = ids.map((i) => prod.images.find((x) => x.id === i));
        sync();
        send(res, 200, list());
        return true;
      }
      if (r[3] && r[3] !== "reorder" && m === "PATCH") {
        const at = prod.images.findIndex((x) => x.id === r[3]);
        if (at < 0) throw E(404, "not_found", "Picture not found.");
        if (body.cover) prod.images.unshift(prod.images.splice(at, 1)[0]);
        sync();
        send(res, 200, list());
        return true;
      }
      if (r[3] && m === "DELETE") {
        prod.images = prod.images.filter((x) => x.id !== r[3]);
        for (const g of prod.options) for (const v of g.values) if (v.image_id === r[3]) v.image_id = null;
        sync();
        send(res, 200, list());
        return true;
      }
    }
    if ((r = /^cards\/([^/]+)\/sections$/.exec(p))) {
      const { c: card } = cardFor(r[1]);
      const list = sectionsList(card.id);
      if (m === "GET") { send(res, 200, list); return true; }
      if (m === "POST") {
        if (["video", "products", "booking", "gallery", "event", "team"].includes(body.kind)) billing.gate(card, body.kind);
        const sec = { id: id(), kind: body.kind, order: list.length, on: true, data: body.data || {}, created_at: now(), updated_at: now() };
        list.push(sec);
        send(res, 201, sec);
        return true;
      }
    }
    if ((r = /^cards\/([^/]+)\/sections\/([^/]+)$/.exec(p))) {
      const { c: card } = cardFor(r[1]);
      const list = sectionsList(card.id);
      const sec = list.find((x) => x.id === r[2]);
      if (!sec) throw E(404, "not_found", "Section not found.");
      if (m === "PATCH") { if (body.on !== undefined) sec.on = body.on; if (body.data) sec.data = body.data; send(res, 200, sec); return true; }
      if (m === "DELETE") { list.splice(list.indexOf(sec), 1); send(res, 204); return true; }
    }
    // ---- visitors: placing an order
    if ((r = /^public\/cards\/([^/]+)\/orders$/.exec(p)) && m === "POST") {
      const card = db.cards.find((x) => x.public_code === r[1] || x.slug === r[1]);
      if (!card) throw E(404, "not_found", "Card not found.");
      if (body.website_url) { send(res, 201, { number: "BN-0000", status: "new", total: "0.00", currency: "QAR" }); return true; }
      if (!body.name || !body.phone) throw E(400, "validation_error", "Check the highlighted fields.", { name: ["This field is required."] });
      if (!Array.isArray(body.items) || body.items.length === 0) throw E(400, "validation_error", "Your basket is empty.", { items: ["Add a product."] });
      let total = 0;
      const lines = body.items.map((it) => {
        const prod = productsOf(card.id).find((x) => x.id === it.product_id);
        if (!prod) throw E(400, "validation_error", "A product is no longer available.", { items: ["A product is no longer available."] });
        const qty = Number(it.qty);
        if (qty < (prod.min_qty || 1)) throw E(400, "validation_error", `Minimum order is ${prod.min_qty}.`, { items: [`Minimum order is ${prod.min_qty}.`] });
        if (prod.max_qty && qty > prod.max_qty) throw E(400, "validation_error", `Up to ${prod.max_qty} per order.`, { items: [`Up to ${prod.max_qty} per order.`] });
        let unit = Number(prod.price);
        const chosen = it.options && typeof it.options === "object" ? it.options : {};
        for (const g of prod.options) {
          const v = g.values.find((x) => x.label === chosen[g.name]);
          if (!v) throw E(400, "validation_error", `Choose ${g.name}.`, { items: [`Choose ${g.name}.`] });
          if (v.stock !== null && v.stock !== undefined && v.stock < qty) throw E(409, "out_of_stock", `${v.label} is sold out.`);
          unit += Number(v.price_delta || 0);
        }
        total += unit * qty;
        return { product_id: prod.id, title: prod.title, unit_price: unit.toFixed(2), currency: prod.currency, qty, options: chosen };
      });
      const number = `BN-${String(1000 + (store.orders = (store.orders || 0) + 1))}`;
      console.log(`[mock] order ${number} ${JSON.stringify(lines)}`);
      send(res, 201, { number, status: "new", total: total.toFixed(2), currency: lines[0].currency });
      return true;
    }
    return false;
  }

  seed();
  const billing = createBilling(core, productsOf, sectionsList);
  const routeAll = async (c) => (await billing.route(c)) || (await route(c));
  return { route: routeAll, sectionsFor, store };
}
