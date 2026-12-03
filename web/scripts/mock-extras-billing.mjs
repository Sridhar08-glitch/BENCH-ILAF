// The dev mock API's per-card purchases, extras, entitlements, the company plan gate and the staff Catalogue.
// Follows EXTRAS_API_CONTRACT.md. Loaded by mock-extras.mjs.
import crypto from "node:crypto";

const SEED = [
  ["card", "Card", "البطاقة", "base", 4900, 12, "buttons", "QR, NFC, links, contact save, leads, 50 faces, hours and map", "رمز QR وNFC وروابط وحفظ جهة الاتصال والعملاء و50 تصميمًا وساعات العمل والخريطة"],
  ["video", "Video", "فيديو", "section", 3000, 1, "videos", "Video section", "قسم الفيديو"],
  ["video_pack", "More videos", "مزيد من الفيديوهات", "limit_pack", 2000, 4, "videos", "4 more videos", "4 فيديوهات إضافية"],
  ["products", "Products", "المنتجات", "section", 6000, 5, "products", "Shop section and orders", "قسم المتجر والطلبات"],
  ["products_pack", "More products", "مزيد من المنتجات", "limit_pack", 4000, 20, "products", "20 more products", "20 منتجًا إضافيًا"],
  ["booking", "Booking", "الحجز", "section", 4000, 1, "bookings", "Booking page and bookings", "صفحة الحجز والحجوزات"],
  ["gallery", "Gallery", "معرض الصور", "section", 2000, 12, "photos", "Photo gallery", "معرض الصور"],
  ["event", "Events", "الفعاليات", "section", 2000, 1, "events", "Event section", "قسم الفعالية"],
  ["team", "Team section", "قسم الفريق", "section", 2000, 6, "people", "Team members on the card", "أعضاء الفريق على البطاقة"],
  ["page_styles", "Page styles", "أنماط الصفحة", "feature", 2500, null, "", "All page styles", "جميع أنماط الصفحة"],
  ["analytics", "Full analytics", "التحليلات الكاملة", "feature", 3000, null, "", "Full analytics", "التحليلات الكاملة"],
  ["no_footer", "Remove footer", "إزالة التذييل", "feature", 4000, null, "", "Hide the powered-by line", "إخفاء سطر مدعوم من"],
  ["domain", "Custom domain", "نطاق مخصص", "feature", 12000, 1, "domains", "Your own address for this card", "عنوانك الخاص لهذه البطاقة"],
];
const FLAGS = ["video", "products", "booking", "gallery", "event", "team", "page_styles", "analytics", "no_footer", "domain"];
const SECTION_OF_PACK = { video_pack: "video", products_pack: "products" };
const UNIT_OF_SECTION = { video: "videos", products: "products", booking: "bookings", gallery: "photos", event: "events", team: "people", domain: "domains" };

export function createBilling(core, productsOf, sectionsList) {
  const { db, id, now, days, WEB, E, send, DESIGN, DEFAULT_VC, code, subOf, roleOf, PLANS } = core;
  const catalogue = SEED.map(([c, en, ar, kind, price, limit, unit, den, dar], i) => ({
    code: c, name_en: en, name_ar: ar, description_en: den, description_ar: dar, kind, price_minor: price, currency: "QAR", interval: "year", limit_value: limit, limit_unit: unit,
    applies_to: "personal", active: true, sort_order: i + 1, updated_at: now(),
  }));
  const purchases = new Map(); // card id -> purchase
  const byCode = (c) => catalogue.find((x) => x.code === c);
  const pubExtra = (e) => ({ code: e.code, name_en: e.name_en, name_ar: e.name_ar, description_en: e.description_en, description_ar: e.description_ar, kind: e.kind, price_minor: e.price_minor, currency: e.currency, interval: e.interval, limit_value: e.limit_value, limit_unit: e.limit_unit, applies_to: e.applies_to, active: e.active, sort_order: e.sort_order });
  PLANS.push({ code: "card", name: "Card", kind: "personal", interval: "year", price_minor: 4900, currency: "QAR", max_cards: 1000, per_seat: false, min_seats: 1, features: ["One card, its own renewal date"], purchasable: false, per_card: true });

  const wsOfCard = (card) => db.workspaces.find((w) => w.id === card.workspace_id);
  const mode = (ws) => (ws.kind === "company" ? "company" : ["personal", "business"].includes(ws.sub.plan_code) ? "legacy" : "purchase");

  function ownedCodes(p) {
    return p ? p.extras.filter((x) => !x.ends_at || new Date(x.ends_at) > new Date()).map((x) => x.code) : [];
  }
  function purchaseOut(card) {
    const p = purchases.get(card.id);
    if (!p) return null;
    const ex = p.extras.map((x) => {
      const e = byCode(x.code);
      const live = !x.ends_at || new Date(x.ends_at) > new Date();
      return { code: x.code, name_en: e.name_en, name_ar: e.name_ar, kind: e.kind, quantity: 1, unit_price_minor: x.price_minor, total_minor: x.complimentary ? 0 : x.price_minor, currency: "QAR", limit_value: e.limit_value, limit_unit: e.limit_unit, complimentary: !!x.complimentary, started_at: p.started_at, ends_at: x.ends_at ?? null, live, pending: false };
    });
    const total = p.price_minor + ex.reduce((s, x) => s + x.total_minor, 0);
    const nextTotal = byCode("card").price_minor + ex.filter((x) => x.live && !x.complimentary).reduce((s, x) => s + byCode(x.code).price_minor, 0);
    return {
      id: p.id, workspace_id: card.workspace_id, card_id: card.id, card_name: card.name, status: p.status, live: p.status === "active", started_at: p.started_at, paid_until: p.paid_until, grace_ends_at: null,
      renews_at: p.auto_renew ? p.paid_until : null, auto_renew: p.auto_renew, cancel_at_period_end: false, payment_failed: false, currency: "QAR", interval: "year",
      base: { code: "card", name_en: "Card", name_ar: "البطاقة", price_minor: p.price_minor }, extras: ex, total_minor: total, next_renewal_total_minor: nextTotal, price_will_change: nextTotal !== total, credit_minor: p.credit_minor || 0,
      invoices: db.invoices.filter((i) => i.card_id === card.id).map((i) => ({ id: i.id, number: i.number, amount_minor: i.amount_minor, currency: i.currency, plan_code: i.plan_code, paid_at: i.paid_at, card_purchase_id: p.id, card_id: card.id, period_start: p.started_at, period_end: p.paid_until })),
    };
  }
  function entitlements(card) {
    const ws = wsOfCard(card);
    const m = mode(ws);
    if (m === "company" || m === "legacy") {
      return { card_id: card.id, mode: m, paid: true, live: true, unlimited: true, extras: Object.fromEntries(FLAGS.map((f) => [f, true])), limits: {}, paid_until: ws.sub.ends_at };
    }
    const p = purchases.get(card.id);
    if (!p || p.status !== "active") {
      return { card_id: card.id, mode: "trial", paid: false, live: !!subOf(ws).live, unlimited: false, extras: Object.fromEntries(FLAGS.map((f) => [f, false])), limits: {}, paid_until: null };
    }
    const owned = new Set(ownedCodes(p));
    const extras = Object.fromEntries(FLAGS.map((f) => [f, owned.has(f)]));
    const used = { buttons: card.items.length, videos: 0, products: productsOf(card.id).length, bookings: 0, photos: 0, events: 0, people: 0, domains: 0 };
    const limit = (unit, baseLimit, section) => {
      const packCode = Object.keys(SECTION_OF_PACK).find((k) => SECTION_OF_PACK[k] === section);
      const packHeld = packCode && owned.has(packCode);
      const lim = baseLimit === null ? null : baseLimit + (packHeld ? byCode(packCode).limit_value : 0);
      return { limit: lim, used: used[unit], remaining: lim === null ? null : Math.max(0, lim - used[unit]), pack: packCode ? pubExtra(byCode(packCode)) : null };
    };
    const limits = { buttons: { limit: 12, used: used.buttons, remaining: Math.max(0, 12 - used.buttons), pack: null } };
    for (const [section, unit] of Object.entries(UNIT_OF_SECTION)) if (owned.has(section)) limits[unit] = limit(unit, byCode(section).limit_value, section);
    return { card_id: card.id, mode: "purchase", paid: true, live: true, unlimited: false, extras, limits, paid_until: p.paid_until };
  }

  /** The gate of a section or a product write: 402 extra_required, or 403 extra_limit when the card is full. */
  function gate(card, section, { counting } = {}) {
    const ent = entitlements(card);
    if (ent.unlimited) return;
    if (!ent.paid) throw E(403, "plan_limit", "Choose a paid card to add extras.");
    if (!ent.extras[section]) {
      const e = byCode(section);
      const err = E(402, "extra_required", "This card needs an extra to use this. Add it from Manage extras.");
      err.data = { extra: e.code, name_en: e.name_en, name_ar: e.name_ar, price_minor: e.price_minor, currency: "QAR", interval: e.interval, limit_value: e.limit_value, limit_unit: e.limit_unit };
      throw err;
    }
    if (counting) {
      const row = ent.limits[UNIT_OF_SECTION[section]];
      if (row && row.limit !== null && row.used >= row.limit) {
        const err = E(403, "extra_limit", "This card has reached the limit of its extra. Buy a pack to add more.");
        err.data = { unit: UNIT_OF_SECTION[section], limit: row.limit, used: row.used, pack: row.pack };
        throw err;
      }
    }
  }

  function makePurchase(ws, card, codes) {
    const p = { id: id(), status: "active", price_minor: byCode("card").price_minor, started_at: now(), paid_until: days(365), auto_renew: false, extras: codes.map((c) => ({ code: c, price_minor: byCode(c).price_minor })), credit_minor: 0 };
    purchases.set(card.id, p);
    db.invoices.push({ id: id(), ws: ws.id, number: `CARD-${Date.now()}`, amount_minor: p.price_minor + p.extras.reduce((s, x) => s + x.price_minor, 0), currency: "QAR", plan_code: "card", paid_at: now(), card_id: card.id });
    ws.sub = { status: "active", plan_code: "card", seats_total: 1, starts_at: now(), ends_at: days(365) };
    return p;
  }
  function checkCodes(list, existing = []) {
    const codes = (Array.isArray(list) ? list : []).map((x) => (typeof x === "string" ? x : x?.code));
    for (const c of codes) {
      const e = byCode(c);
      if (!e || e.kind === "base" || !e.active) throw E(400, "validation_error", "Unknown extra.", { extras: [`Unknown extra: ${c}`] });
      const parent = SECTION_OF_PACK[c];
      if (parent && !codes.includes(parent) && !existing.includes(parent)) throw E(400, "validation_error", "A pack needs its section extra.", { extras: [`${c} needs ${parent}.`] });
    }
    return [...new Set(codes)];
  }
  const quoteOf = (codes, withBase = true) => {
    const lines = [];
    if (withBase) lines.push({ code: "card", name_en: "Card", name_ar: "البطاقة", kind: "base", quantity: 1, unit_price_minor: byCode("card").price_minor, total_minor: byCode("card").price_minor, interval: "year" });
    for (const c of codes) { const e = byCode(c); lines.push({ code: c, name_en: e.name_en, name_ar: e.name_ar, kind: e.kind, quantity: 1, unit_price_minor: e.price_minor, total_minor: e.price_minor, interval: "year" }); }
    const total = lines.reduce((s, l) => s + l.total_minor, 0);
    return { lines, currency: "QAR", interval: "year", total_minor: total, recurring_total_minor: total };
  };

  async function route(c) {
    const { p, m, body, res, user, need, wsFor, cardFor } = c;
    let r;

    // ---- public catalogue
    if (p === "extras" && m === "GET") { send(res, 200, { base: pubExtra(byCode("card")), extras: catalogue.filter((e) => e.kind !== "base" && e.active).map(pubExtra) }); return true; }

    // ---- the company payment gate: a company without a live plan cannot create cards or save its brand
    if ((r = /^workspaces\/([^/]+)\/(cards|company-card)$/.exec(p)) && m === "POST") {
      const { ws } = wsFor(r[1]);
      if (ws.kind === "company" && !subOf(ws).live) throw E(402, "subscription_required", "Choose a plan to create cards and set up your brand.");
    }
    if ((r = /^workspaces\/([^/]+)$/.exec(p)) && m === "PATCH" && body.brand) {
      const { ws } = wsFor(r[1]);
      if (ws.kind === "company" && !subOf(ws).live) throw E(402, "subscription_required", "Choose a plan to create cards and set up your brand.");
    }

    // ---- buying a card
    if ((r = /^workspaces\/([^/]+)\/card-purchases\/quote$/.exec(p)) && m === "POST") {
      const { ws } = wsFor(r[1], ["owner", "admin"]);
      if (ws.kind !== "personal") throw E(400, "validation_error", "Not for this workspace.", { workspace: ["Company cards have every extra included."] });
      const card = body.card_id ? db.cards.find((x) => x.id === body.card_id) : null;
      const codes = checkCodes(body.extras, ownedCodes(card ? purchases.get(card.id) : null));
      send(res, 200, quoteOf(codes));
      return true;
    }
    if ((r = /^workspaces\/([^/]+)\/card-purchases$/.exec(p))) {
      const { ws } = wsFor(r[1], m === "GET" ? undefined : ["owner", "admin"]);
      if (m === "GET") { send(res, 200, db.cards.filter((x) => x.workspace_id === ws.id && purchases.has(x.id)).map(purchaseOut)); return true; }
      if (m === "POST") {
        if (ws.kind !== "personal") throw E(400, "validation_error", "Not for this workspace.", { workspace: ["Company cards have every extra included."] });
        let card = body.card_id ? db.cards.find((x) => x.id === body.card_id && x.workspace_id === ws.id) : null;
        if (body.card_id && !card) throw E(404, "not_found", "Card not found.");
        if (card && purchases.get(card.id)?.status === "active") throw E(400, "validation_error", "This card is already paid.", { card_id: ["This card is already paid."] });
        const codes = checkCodes(body.extras);
        let created = false;
        if (!card) {
          card = { id: id(), workspace_id: ws.id, owner_id: user.id, public_code: code(), slug: null, status: "draft", name: body.name || user.full_name, title: "", company: "", address: "", photo_url: null, cover_url: null, save_contact: true, vc: { ...DEFAULT_VC }, design: DESIGN(), items: [{ id: id(), kind: "Mobile", value: "", label: "", on: true, icon: null, order: 0 }], created_at: now(), updated_at: now(), slugs: [] };
          db.cards.push(card);
          created = true;
        }
        const pu = makePurchase(ws, card, codes);
        console.log(`[mock] card ${card.id} bought with ${codes.join(", ") || "no extras"}`);
        send(res, 201, { purchase: purchaseOut(card), card_id: card.id, created_card: created, checkout_url: `${WEB}/app/billing?paid=1&card=${card.id}` });
        void pu;
        return true;
      }
    }

    // ---- one card: purchase, extras, entitlements
    if ((r = /^cards\/([^/]+)\/(purchase|entitlements|extras)(?:\/([^/]+))?$/.exec(p))) {
      const { c: card, ws } = cardFor(r[1]);
      const part = r[2];
      if (part === "entitlements" && m === "GET") { send(res, 200, entitlements(card)); return true; }
      if (part === "purchase" && !r[3] && m === "GET") {
        const out = purchaseOut(card);
        if (!out) throw E(404, "not_found", "This card was never bought.");
        send(res, 200, out);
        return true;
      }
      if (part === "purchase" && !r[3] && m === "PATCH") {
        const pu = purchases.get(card.id);
        if (!pu) throw E(404, "not_found", "This card was never bought.");
        pu.auto_renew = !!body.auto_renew;
        send(res, 200, purchaseOut(card));
        return true;
      }
      if (part === "purchase" && r[3] === "renew" && m === "POST") {
        const pu = purchases.get(card.id);
        if (!pu) throw E(404, "not_found", "This card was never bought.");
        pu.paid_until = new Date(new Date(pu.paid_until).getTime() + 365 * 86400000).toISOString();
        send(res, 200, { purchase: purchaseOut(card), checkout_url: `${WEB}/app/billing?paid=1&card=${card.id}` });
        return true;
      }
      if (part === "extras" && !r[3] && m === "POST") {
        if (ws.kind !== "personal") throw E(400, "validation_error", "Not for this workspace.", { workspace: ["Company cards have every extra included."] });
        const pu = purchases.get(card.id);
        if (!pu || pu.status !== "active") throw E(400, "validation_error", "Buy the card first.", { card_id: ["This card is not paid yet."] });
        const have = ownedCodes(pu);
        if (have.includes(body.code)) throw E(400, "validation_error", "The card already has it.", { code: ["The card already has this extra."] });
        checkCodes([body.code], have);
        const e = byCode(body.code);
        const left = Math.max(0, (new Date(pu.paid_until).getTime() - Date.now()) / (365 * 86400000));
        const charged = Math.round(e.price_minor * left);
        pu.extras.push({ code: e.code, price_minor: e.price_minor });
        const inv = { id: id(), ws: ws.id, number: `ADD-${Date.now()}`, amount_minor: charged, currency: "QAR", plan_code: "card", paid_at: now(), card_id: card.id };
        db.invoices.push(inv);
        const out = purchaseOut(card);
        send(res, 201, { purchase: out, added: out.extras.find((x) => x.code === e.code), charged_minor: charged, currency: "QAR", invoice: { id: inv.id, number: inv.number, amount_minor: charged, currency: "QAR", plan_code: "card", paid_at: inv.paid_at, card_purchase_id: pu.id, card_id: card.id, period_start: pu.started_at, period_end: pu.paid_until } });
        return true;
      }
      if (part === "extras" && r[3] && m === "DELETE") {
        const pu = purchases.get(card.id);
        if (!pu) throw E(404, "not_found", "This card was never bought.");
        const gone = pu.extras.filter((x) => x.code === r[3] || SECTION_OF_PACK[x.code] === r[3]);
        if (!gone.length) throw E(404, "not_found", "The card does not have this extra.");
        const left = Math.max(0, (new Date(pu.paid_until).getTime() - Date.now()) / (365 * 86400000));
        const credit = Math.round(gone.reduce((s, x) => s + (x.complimentary ? 0 : x.price_minor), 0) * left);
        pu.extras = pu.extras.filter((x) => !gone.includes(x));
        pu.credit_minor = (pu.credit_minor || 0) + credit;
        send(res, 200, { purchase: purchaseOut(card), removed: gone.map((x) => x.code), credit_minor: credit, currency: "QAR" });
        return true;
      }
    }
    if ((r = /^workspaces\/([^/]+)\/entitlements$/.exec(p)) && m === "GET") {
      const { ws } = wsFor(r[1]);
      send(res, 200, Object.fromEntries(db.cards.filter((x) => x.workspace_id === ws.id).map((x) => [x.id, entitlements(x)])));
      return true;
    }

    // ---- staff (a mock staff person who is already verified)
    if (p.startsWith("staff/")) {
      const staffMe = { id: id(), email: "admin@example.test", full_name: "Mock Admin", staff_role: "admin", totp_enrolled: true, verified: true, verified_until: days(1), recovery_codes_left: 5 };
      if (p === "staff/me") { send(res, 200, staffMe); return true; }
      if (p === "staff/billing" && m === "GET") {
        send(res, 200, {
          summary: { currency: "QAR", active_by_plan: [], active_total: purchases.size, arr_minor: 0, arr_is_estimate: true, free_weeks: { running: 0, ending_soon: 0, ended_unpaid: 0, converted: 0 }, renewals: { in_7_days: { auto: 0, manual: 0 }, in_30_days: { auto: 0, manual: 0 }, in_grace: 0 }, failed_payments: 0, enterprise_requests: { requested: 0, quoted: 0 } },
          plans: PLANS.map((x) => ({ code: x.code, name: x.name, kind: x.kind, interval: x.interval, price_minor: x.price_minor, currency: x.currency, per_seat: x.per_seat, max_cards: x.max_cards, min_seats: x.min_seats, active: true, purchasable: x.purchasable !== false, by_quote: false, companies: 0 })),
          grants: [],
        });
        return true;
      }
      const rows = () => catalogue.map((e) => {
        const cards = [...purchases.values()].filter((pu) => pu.status === "active" && (e.kind === "base" || pu.extras.some((x) => x.code === e.code && !x.complimentary))).length;
        const revenue = e.kind === "base" ? [...purchases.values()].reduce((s, pu) => s + pu.price_minor, 0) : [...purchases.values()].reduce((s, pu) => s + pu.extras.filter((x) => x.code === e.code && !x.complimentary).reduce((a, x) => a + x.price_minor, 0), 0);
        return { ...pubExtra(e), cards, revenue_minor: revenue };
      });
      if (p === "staff/extras" && m === "GET") { send(res, 200, { extras: rows(), applies_note: "Extras are sold to personal workspaces. Company and Enterprise cards have every extra included in their plan price." }); return true; }
      if (p === "staff/extras/report" && m === "GET") {
        const list = rows();
        send(res, 200, { rows: list.map((x) => ({ code: x.code, name_en: x.name_en, name_ar: x.name_ar, currency: "QAR", cards: x.cards, revenue_minor: x.revenue_minor })), currency: "QAR", total_cards: purchases.size, total_revenue_minor: list.reduce((s, x) => s + x.revenue_minor, 0) });
        return true;
      }
      if (p === "staff/extras" && m === "POST") {
        if (byCode(body.code)) throw E(400, "validation_error", "That code is taken.", { code: ["That code is already used."] });
        if (body.applies_to && body.applies_to !== "personal") throw E(400, "validation_error", "Only personal.", { applies_to: ["Extras are only sold to personal workspaces."] });
        const e = { ...pubExtra({ ...body, description_en: body.description_en ?? "", description_ar: body.description_ar ?? "", name_ar: body.name_ar ?? "", applies_to: "personal", interval: body.interval || "year", currency: body.currency || "QAR", limit_value: body.limit_value ?? null, limit_unit: body.limit_unit ?? "", active: body.active !== false, sort_order: body.sort_order ?? 100 }), updated_at: now() };
        catalogue.push(e);
        send(res, 201, rows().find((x) => x.code === e.code));
        return true;
      }
      if ((r = /^staff\/extras\/([^/]+)$/.exec(p)) && m === "PATCH") {
        const e = byCode(r[1]);
        if (!e) throw E(404, "not_found", "No such extra.");
        if (body.applies_to && body.applies_to !== "personal") throw E(400, "validation_error", "Only personal.", { applies_to: ["Extras are only sold to personal workspaces."] });
        const before = e.price_minor;
        for (const k of ["name_en", "name_ar", "description_en", "description_ar", "price_minor", "currency", "interval", "limit_value", "limit_unit", "active", "sort_order"]) if (body[k] !== undefined) e[k] = body[k];
        const row = rows().find((x) => x.code === e.code);
        send(res, 200, { ...row, price_change: before !== e.price_minor ? { from: before, to: e.price_minor, applies: "next_renewal", existing_buyers: row.cards } : null });
        return true;
      }
    }
    return false;
  }

  function seedUsers() {
    const mkUser = (email, name) => { const u = { id: id(), email, full_name: name, photo_url: null, created_at: now(), password: "demo1234" }; db.users.push(u); return u; };
    const member = (ws, u, role) => db.members.push({ id: id(), ws: ws.id, user: u.id, email: u.email, full_name: u.full_name, role, status: "active", card_id: null, invited_at: now(), joined_at: now() });
    const mkCard = (ws, owner, name, slug, status = "published") => {
      const c = { id: id(), workspace_id: ws.id, owner_id: owner.id, public_code: code(), slug, status, name, title: "Designer", company: "", address: "Doha", photo_url: null, cover_url: null, save_contact: true, vc: { ...DEFAULT_VC }, design: DESIGN(), items: [{ id: id(), kind: "Mobile", value: "+974 5555 0123", label: "", on: true, icon: null, order: 0 }], created_at: now(), updated_at: now(), slugs: slug ? [slug] : [] };
      db.cards.push(c);
      return c;
    };
    // A personal workspace that buys cards one by one: one paid card with products, one card not paid yet.
    const layla = mkUser("card@ilaf.test", "Layla Hassan");
    const lws = { id: id(), kind: "personal", name: "Personal", owner: layla.id, custom_domain: null, brand: null, sub: { status: "active", plan_code: "card", seats_total: 1, starts_at: days(-165), ends_at: days(200) } };
    db.workspaces.push(lws);
    member(lws, layla, "owner");
    const paid = mkCard(lws, layla, "Layla Hassan", "layla");
    const free = mkCard(lws, layla, "Layla Studio", "layla-studio", "draft");
    purchases.set(paid.id, { id: id(), status: "active", price_minor: 4900, started_at: days(-165), paid_until: days(200), auto_renew: true, extras: [{ code: "products", price_minor: 6000 }, { code: "gallery", price_minor: 2000, complimentary: true, ends_at: days(200) }], credit_minor: 0 });
    for (const [i, t] of ["Notebook", "Pen set", "Tote bag"].entries()) productsOf(paid.id).push({ id: id(), section_id: null, title: t, description: "", long_description: "", price: String(20 + i * 10) + ".00", currency: "QAR", image_url: null, images: [], options: [], min_qty: 1, max_qty: null, sku: "", badge: "", meta: {}, on: true, order: i, stock: null, created_at: now(), updated_at: now(), card_id: paid.id });
    sectionsList(paid.id).push({ id: id(), kind: "products", order: 0, on: true, data: { title: "", layout: "grid" } });
    void free;
    // A free-trial personal workspace.
    const tina = mkUser("trial@ilaf.test", "Tina Trial");
    const tws = { id: id(), kind: "personal", name: "Personal", owner: tina.id, custom_domain: null, brand: null, sub: { status: "active", plan_code: "free", seats_total: 1, starts_at: days(-2), ends_at: days(5) } };
    db.workspaces.push(tws);
    member(tws, tina, "owner");
    mkCard(tws, tina, "Tina Trial", "tina", "draft");
    // A company that has not chosen a plan yet.
    const nora = mkUser("newco@ilaf.test", "Nora Newco");
    const cws = { id: id(), kind: "company", name: "NewCo", owner: nora.id, custom_domain: null, brand: { company_name: "NewCo", logo_url: null, website: "", design: DESIGN(), lock_design: false, show_footer: true }, sub: { status: "none", plan_code: null, seats_total: 0, starts_at: null, ends_at: null } };
    db.workspaces.push(cws);
    member(cws, nora, "owner");
  }
  seedUsers();
  return { route, gate, entitlements, purchases, catalogue };
}
