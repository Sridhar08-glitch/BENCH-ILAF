// The dev mock API's part for Network (Discover, Connect, Chat) and its long-poll.
// Loaded by mock-api.mjs: `createNetwork(core).route(ctx)` answers a call and returns true, or false for routes it does not know.
// Sample data: 12 discoverable people, a few connections and a conversation with scripted replies. The long-poll answers
// after about 3 seconds with a fake incoming message (once), and every message you send gets a typing notice and a reply.
import crypto from "node:crypto";

const uid = () => crypto.randomUUID();
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const MIN = 60_000;
const DAY = 86_400_000;

const PEOPLE = [
  ["Layla Haddad", "Head of Design", "Studio North", "technology", "Doha", "QA", "Brand systems for growing teams", ["design", "branding"]],
  ["Omar Al Sayed", "Founder", "Sayed Logistics", "logistics", "Dubai", "AE", "Moving cargo across the Gulf, faster", ["freight", "supply chain"]],
  ["Maya Chen", "Product Manager", "Fintrail", "finance", "Singapore", "SG", "Payments that feel simple", ["fintech", "product"]],
  ["Karim Nasser", "Architect", "Nasser and Partners", "construction", "Riyadh", "SA", "Buildings that last and breathe", ["architecture"]],
  ["Sofia Rossi", "Marketing Lead", "Verde Foods", "retail", "Milan", "IT", "Food brands with a story", ["marketing", "food"]],
  ["Yusuf Demir", "Lawyer", "Demir Legal", "legal", "Istanbul", "TR", "Contracts without the fog", ["contracts", "startups"]],
  ["Aisha Khan", "Doctor", "Al Noor Clinic", "healthcare", "Doha", "QA", "Family medicine, kindly done", ["health"]],
  ["Daniel Okafor", "Software Engineer", "Kora Labs", "technology", "Lagos", "NG", "Building tools developers enjoy", ["engineering", "open source"]],
  ["Noor Al Mansoori", "Event Producer", "Majlis Events", "hospitality", "Abu Dhabi", "AE", "Events that people remember", ["events", "hospitality"]],
  ["Lucas Martin", "Photographer", "Lumen Studio", "creative", "Lyon", "FR", "Portraits and brand stories", ["photo", "video"]],
  ["Rania Fahmy", "Teacher", "Bright Minds Academy", "education", "Cairo", "EG", "Making maths friendly", ["teaching"]],
  ["Hamad Al Thani", "Energy Consultant", "Gulf Power Advisory", "energy", "Doha", "QA", "Clean power for industry", ["solar", "consulting"]],
];

export function createNetwork(core) {
  const { db, send, E, BASE } = core;
  const state = {
    people: PEOPLE.map((p, i) => ({
      card_id: uid(), user_id: uid(), slug: p[0].toLowerCase().replace(/[^a-z]+/g, "-"), name: p[0], title: p[1], company: p[2], industry: p[3], city: p[4], country: p[5],
      headline: p[6], tags: p[7], photo_url: null, listed_at: ago((i + 1) * DAY), rank: i < 10 ? i + 1 : null, hidden: false,
    })),
    connections: [], // { id, person_id, status: accepted|pending_in|pending_out|declined, message, created_at, responded_at }
    conversations: [], // { id, connection_id, person_id, messages: [], unread }
    blocks: [],
    listings: new Map(),
    settings: { network_messages: "connections", network_requests: "everyone" },
    emailPref: false,
    events: [],
    nextEvent: 1,
    nextMsg: 1,
    waiter: null,
    welcomed: false,
    banned: new Set(),
    reports: [],
  };
  const person = (id) => state.people.find((p) => p.user_id === id);
  const personOut = (p) => ({ user_id: p.user_id, name: p.name, title: p.title, company: p.company, photo_url: p.photo_url, slug: p.slug });
  const cardOf = (key) => db.cards.find((c) => c.public_code === key || c.slug === key);
  const urlOf = (p, i) => {
    const live = db.cards.filter((c) => c.status === "published");
    const c = live[i % Math.max(1, live.length)];
    return c ? `${BASE.replace(/:\d+$/, ":3100")}/c/${c.slug || c.public_code}` : `${BASE.replace(/:\d+$/, ":3100")}/c/demo`;
  };

  // ---- seed: Layla is connected (with a short chat), Omar asked to connect, you asked Maya.
  const layla = state.people[0];
  const omar = state.people[1];
  const maya = state.people[2];
  const c1 = { id: uid(), person_id: layla.user_id, status: "accepted", message: "", created_at: ago(5 * DAY), responded_at: ago(5 * DAY) };
  state.connections.push(c1, { id: uid(), person_id: omar.user_id, status: "pending_in", message: "Saw your card at the expo. Let us talk logistics.", created_at: ago(2 * 3600_000), responded_at: null }, { id: uid(), person_id: maya.user_id, status: "pending_out", message: "", created_at: ago(DAY), responded_at: null });
  const conv = { id: uid(), connection_id: c1.id, person_id: layla.user_id, messages: [], unread: 1 };
  const say = (mine, body, at, read = true) => conv.messages.push({ id: state.nextMsg++, mine, body, created_at: ago(at), read, deleted: false });
  say(false, "Hi! Great to meet you at the design meetup.", 3 * DAY);
  say(true, "Likewise. Your talk on brand systems was excellent.", 3 * DAY - 5 * MIN);
  say(false, "Thank you! Would you like to see the case study?", 2 * DAY);
  say(true, "Yes please, send it over.", 2 * DAY - 2 * MIN);
  say(false, "Here it is. Tell me what you think when you have a minute.", 30 * MIN, false);
  state.conversations.push(conv);

  const listingFor = (cardId) => state.listings.get(cardId) ?? { listed: false, industry: "", city: "", country: "", headline: "", tags: [] };
  const counters = () => ({
    unread_total: state.conversations.reduce((n, c) => n + c.unread, 0),
    pending_requests: state.connections.filter((c) => c.status === "pending_in").length,
  });
  const state_of = (p) => {
    const c = state.connections.find((x) => x.person_id === p.user_id && x.status !== "declined");
    return c ? (c.status === "accepted" ? "connected" : c.status) : "none";
  };
  const convOut = (c) => {
    const last = c.messages[c.messages.length - 1];
    const p = person(c.person_id);
    return {
      id: c.id, connection_id: c.connection_id, person: personOut(p),
      last_message: last ? { body_preview: last.deleted ? "" : last.body.slice(0, 120), created_at: last.created_at, mine: last.mine } : null,
      unread_count: c.unread, last_message_at: last?.created_at ?? null,
    };
  };

  function push(ev) {
    const e = { id: state.nextEvent++, ...ev };
    state.events.push(e);
    if (state.events.length > 200) state.events.shift();
    if (state.waiter) { const w = state.waiter; state.waiter = null; w(); }
    return e;
  }
  const incoming = (c, body) => {
    const m = { id: state.nextMsg++, mine: false, body, created_at: new Date().toISOString(), read: false, deleted: false };
    c.messages.push(m);
    c.unread += 1;
    push({ type: "message", conversation_id: c.id, message: m });
  };
  const REPLIES = ["That sounds good to me.", "Thanks for the message! Let me check and come back to you.", "Happy to help. When are you free this week?", "Great, talk soon."];
  function scriptedReply(c) {
    setTimeout(() => push({ type: "typing", conversation_id: c.id }), 700);
    setTimeout(() => incoming(c, REPLIES[c.messages.length % REPLIES.length]), 3000);
  }

  async function route(ctx) {
    const { p, m, body, res, q, user } = ctx;
    let r;
    // The switches: Network is on in the mock so every screen can be tried.
    if (p === "flags" && m === "GET") return send(res, 200, { flags: { network: true } }), true;
    if (!/^(discover|network\/|cards\/[^/]+\/listing$|staff\/network\/|notifications\/prefs$)/.test(p)) return false;
    const me = ctx.need();
    if (state.banned.has(me.id) && !p.startsWith("staff/")) throw E(403, "network_banned", "Network access was turned off.");

    if (p === "notifications/prefs") {
      if (m === "PATCH" && typeof body.network_email === "boolean") state.emailPref = body.network_email;
      const base = ctx.prefs?.() ?? { push_available: false, vapid_public_key: null, push_leads: false, push_support: false, daily_summary: false, timezone: "UTC", subscriptions: 0 };
      send(res, 200, { ...base, network_email: state.emailPref });
      return true;
    }

    if (p === "discover" && m === "GET") {
      const tab = q.get("tab") || "trending";
      const text = (q.get("q") || "").toLowerCase();
      const industry = q.get("industry") || "";
      const city = (q.get("city") || "").toLowerCase();
      const country = q.get("country") || "";
      const size = Math.min(24, Number(q.get("page_size")) || 12);
      const page = Math.max(1, Number(q.get("page")) || 1);
      let list = state.people.filter((x) => !x.hidden && !state.blocks.includes(x.user_id));
      if (industry) list = list.filter((x) => x.industry === industry);
      if (city) list = list.filter((x) => x.city.toLowerCase().includes(city));
      if (country) list = list.filter((x) => x.country === country);
      if (text) list = list.filter((x) => [x.name, x.company, x.title, x.headline, ...x.tags].join(" ").toLowerCase().includes(text));
      if (tab === "trending") list = list.slice().sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
      else if (tab === "new") list = list.slice().sort((a, b) => b.listed_at.localeCompare(a.listed_at));
      else list = list.slice().sort((a, b) => a.name.localeCompare(b.name));
      const slice = list.slice((page - 1) * size, page * size);
      send(res, 200, {
        results: slice.map((x, i) => ({
          card_id: x.card_id, slug: x.slug, public_url: urlOf(x, i), name: x.name, title: x.title, company: x.company, photo_url: x.photo_url, headline: x.headline,
          industry: x.industry, city: x.city, country: x.country, tags: x.tags, trending_rank: tab === "trending" ? x.rank : x.rank && x.rank <= 3 ? x.rank : null,
          connected: state_of(x), listed_at: x.listed_at,
        })),
        total: list.length, page, page_size: size, has_more: page * size < list.length,
      });
      return true;
    }

    if ((r = /^cards\/([^/]+)\/listing$/.exec(p))) {
      const card = db.cards.find((c) => c.id === r[1]);
      if (!card) throw E(404, "not_found", "Card not found.");
      if (card.status !== "published") throw E(403, "network_not_allowed", "Publish the card first.", {}, { reason: "not_published" });
      const ws = db.workspaces.find((w) => w.id === card.workspace_id);
      if (ws?.kind === "company" && !ws.network_discover) throw E(403, "network_not_allowed", "Your company has not enabled Discover.", {}, { reason: "company_disabled" });
      if (m === "PUT") {
        const l = { listed: !!body.listed, industry: String(body.industry || ""), city: String(body.city || "").slice(0, 80), country: String(body.country || ""), headline: String(body.headline || "").slice(0, 120), tags: (body.tags || []).slice(0, 5).map((t) => String(t).slice(0, 24)) };
        if (l.listed && !l.industry) throw E(400, "validation_error", "Choose an industry.", { industry: ["Choose an industry."] });
        state.listings.set(card.id, l);
        return send(res, 200, l), true;
      }
      return send(res, 200, listingFor(card.id)), true;
    }

    if (p === "network/connections" && m === "POST") {
      const target = state.people.find((x) => x.card_id === body.card_id);
      if (!target) throw E(404, "not_found", "Person not found.");
      if (state.settings.network_requests === "nobody") throw E(403, "network_not_allowed", "Not accepting requests.", {}, { reason: "company_disabled" });
      const existing = state.connections.find((c) => c.person_id === target.user_id && c.status !== "declined");
      if (existing?.status === "pending_in") { existing.status = "accepted"; existing.responded_at = new Date().toISOString(); acceptedChat(existing); return send(res, 200, { id: existing.id, status: "accepted" }), true; }
      if (existing) throw E(409, "conflict", "Already connected or pending.");
      const c = { id: uid(), person_id: target.user_id, status: "pending_out", message: String(body.message || "").slice(0, 300), created_at: new Date().toISOString(), responded_at: null };
      state.connections.push(c);
      return send(res, 201, { id: c.id, status: "pending" }), true;
    }
    if (p === "network/connections" && m === "GET") {
      const want = q.get("status") || "accepted";
      const list = state.connections.filter((c) => c.status === want);
      send(res, 200, { results: list.map((c) => ({ id: c.id, status: c.status, message: c.message, created_at: c.created_at, responded_at: c.responded_at, person: personOut(person(c.person_id)) })) });
      return true;
    }
    function acceptedChat(c) {
      if (!state.conversations.some((x) => x.connection_id === c.id)) state.conversations.push({ id: uid(), connection_id: c.id, person_id: c.person_id, messages: [], unread: 0 });
    }
    if ((r = /^network\/connections\/([^/]+)\/(accept|decline|cancel)$/.exec(p)) && m === "POST") {
      const c = state.connections.find((x) => x.id === r[1]);
      if (!c) throw E(404, "not_found", "Request not found.");
      if (r[2] === "accept") { c.status = "accepted"; c.responded_at = new Date().toISOString(); acceptedChat(c); }
      else if (r[2] === "decline") { c.status = "declined"; c.responded_at = new Date().toISOString(); }
      else state.connections.splice(state.connections.indexOf(c), 1);
      return send(res, 200, { ok: true }), true;
    }
    if ((r = /^network\/connections\/([^/]+)$/.exec(p)) && m === "DELETE") {
      const i = state.connections.findIndex((x) => x.id === r[1]);
      if (i >= 0) { const [c] = state.connections.splice(i, 1); const k = state.conversations.findIndex((x) => x.connection_id === c.id); if (k >= 0) state.conversations.splice(k, 1); }
      return send(res, 204), true;
    }

    if (p === "network/blocks" && m === "GET") return send(res, 200, { results: state.blocks.map((id) => ({ user_id: id, name: person(id)?.name ?? "Someone", photo_url: null })) }), true;
    if (p === "network/blocks" && m === "POST") {
      if (!state.blocks.includes(body.user_id)) state.blocks.push(body.user_id);
      for (const c of state.connections.filter((x) => x.person_id === body.user_id)) { state.conversations = state.conversations.filter((v) => v.connection_id !== c.id); state.connections.splice(state.connections.indexOf(c), 1); }
      return send(res, 201, { ok: true }), true;
    }
    if ((r = /^network\/blocks\/([^/]+)$/.exec(p)) && m === "DELETE") { state.blocks = state.blocks.filter((x) => x !== r[1]); return send(res, 204), true; }
    if (p === "network/reports" && m === "POST") {
      if (!["spam", "harassment", "fake", "inappropriate", "other"].includes(body.reason)) throw E(400, "validation_error", "Choose a reason.", { reason: ["Choose a reason."] });
      state.reports.push({ id: uid(), ...body, created_at: new Date().toISOString(), status: "open" });
      return send(res, 201, { ok: true }), true;
    }
    if (p === "network/settings") {
      if (m === "PATCH") { if (body.network_requests) state.settings.network_requests = body.network_requests; }
      return send(res, 200, state.settings), true;
    }

    if (p === "network/conversations" && m === "GET") {
      const list = state.conversations.slice().sort((a, b) => (b.messages.at(-1)?.created_at ?? "").localeCompare(a.messages.at(-1)?.created_at ?? ""));
      return send(res, 200, { results: list.map(convOut) }), true;
    }
    if ((r = /^network\/conversations\/([^/]+)\/messages$/.exec(p))) {
      const c = state.conversations.find((x) => x.id === r[1]);
      if (!c) throw E(404, "not_found", "Conversation not found.");
      if (m === "GET") {
        const before = q.get("before");
        const limit = Math.min(50, Number(q.get("limit")) || 30);
        const upto = before ? c.messages.filter((x) => String(x.id) < String(before) && x.id < Number(before)) : c.messages;
        const newest = upto.slice(-limit).reverse();
        return send(res, 200, { results: newest, has_more: upto.length > limit }), true;
      }
      const text = String(body.body || "").trim();
      if (!text || text.length > 2000) throw E(400, "validation_error", "Write a message of up to 2000 characters.", { body: ["Write a message of up to 2000 characters."] });
      const msg = { id: state.nextMsg++, mine: true, body: text, created_at: new Date().toISOString(), read: false, deleted: false };
      c.messages.push(msg);
      setTimeout(() => { msg.read = true; push({ type: "read", conversation_id: c.id, message: { ...msg } }); }, 1500);
      scriptedReply(c);
      return send(res, 201, msg), true;
    }
    if ((r = /^network\/conversations\/([^/]+)\/(read|typing)$/.exec(p)) && m === "POST") {
      const c = state.conversations.find((x) => x.id === r[1]);
      if (c && r[2] === "read") c.unread = 0;
      return send(res, 200, { ok: true }), true;
    }
    if ((r = /^network\/messages\/([^/]+)$/.exec(p)) && m === "DELETE") {
      for (const c of state.conversations) { const msg = c.messages.find((x) => String(x.id) === r[1]); if (msg) { msg.deleted = true; msg.body = ""; } }
      return send(res, 204), true;
    }

    // ---- the long-poll
    if (p === "network/events" && m === "GET") {
      const cursor = Number(q.get("cursor")) || 0;
      const wait = Math.min(20, Math.max(0, Number(q.get("wait")) || 0));
      const answer = () => ({ cursor: Math.max(cursor, state.nextEvent - 1), events: state.events.filter((e) => e.id > cursor), ...counters() });
      if (wait === 0) return send(res, 200, answer()), true;
      // a newer long-poll replaces the older one: the older answers 204
      if (state.superseded) { state.superseded(); }
      let done = false;
      const finish = (fn) => { if (done) return; done = true; clearTimeout(timer); state.waiter = null; state.superseded = null; fn(); };
      state.superseded = () => finish(() => send(res, 204));
      // the first long-poll of a session brings a fake incoming message after about 3 seconds
      const timer = setTimeout(() => finish(() => send(res, 200, answer())), state.welcomed ? wait * 1000 : 3000);
      if (!state.welcomed) { setTimeout(() => { if (!state.welcomed) { state.welcomed = true; incoming(conv, "By the way, are you coming to the next meetup?"); } }, 2900); }
      if (state.events.some((e) => e.id > cursor)) finish(() => send(res, 200, answer()));
      else state.waiter = () => finish(() => send(res, 200, answer()));
      res.on("close", () => { if (!done) { done = true; clearTimeout(timer); state.waiter = null; } });
      return true;
    }

    // ---- staff (no staff token check in the mock)
    if (p === "staff/network/stats") return send(res, 200, { listed: state.people.length, trending_eligible: 10, connections: state.connections.length, messages_7d: 42, open_reports: state.reports.filter((x) => x.status === "open").length, banned: state.banned.size }), true;
    if (p === "staff/network/reports" && m === "GET") {
      const status = q.get("status") || "open";
      return send(res, 200, {
        results: state.reports.filter((x) => status === "all" || x.status === status).map((x) => ({
          id: x.id, kind: x.kind, reason: x.reason, note: x.note || "", status: x.status, created_at: x.created_at,
          reporter: { id: me.id, name: me.full_name, email: me.email }, reported: { id: x.user_id, name: person(x.user_id)?.name ?? "Someone" },
          message: null, context: [],
        })),
      }), true;
    }
    if ((r = /^staff\/network\/reports\/([^/]+)\/(dismiss|action)$/.exec(p)) && m === "POST") {
      const x = state.reports.find((y) => y.id === r[1]);
      if (x) x.status = r[2] === "dismiss" ? "dismissed" : "actioned";
      return send(res, 200, { ok: true }), true;
    }
    if (p === "staff/network/listings" && m === "GET") {
      const text = (q.get("q") || "").toLowerCase();
      const st = q.get("state") || "";
      const list = state.people.filter((x) => (!st || (x.hidden ? "hidden" : "ok") === st) && (!text || x.name.toLowerCase().includes(text) || x.company.toLowerCase().includes(text)));
      return send(res, 200, { results: list.map((x) => ({ card_id: x.card_id, name: x.name, title: x.title, company: x.company, owner_email: `${x.slug}@example.test`, state: x.hidden ? "hidden" : "ok", industry: x.industry, city: x.city, country: x.country, listed_at: x.listed_at })) }), true;
    }
    if ((r = /^staff\/network\/listings\/([^/]+)$/.exec(p)) && m === "PATCH") {
      const x = state.people.find((y) => y.card_id === r[1]);
      if (x) x.hidden = body.state === "hidden";
      return send(res, 200, { ok: true }), true;
    }
    if ((r = /^staff\/network\/users\/([^/]+)\/(ban|unban)$/.exec(p)) && m === "POST") {
      if (r[2] === "ban") state.banned.add(r[1]); else state.banned.delete(r[1]);
      return send(res, 200, { ok: true }), true;
    }
    return false;
  }
  void cardOf;
  return { route };
}
