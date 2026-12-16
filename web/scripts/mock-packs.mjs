// The dev mock API's part for company design packs: the public list, the card's `pack` info, the check on PATCH cards/{id},
// and the staff screens. Loaded by mock-api.mjs. The design files and logos are static files in web/public/company-packs/<slug>/
// that other helpers deliver; until they exist the app shows its "not ready" tiles and falls back to the normal card.

const TEMPLATE = (slug, colors, rows) => ({ slug, colors, ...rows });

export function createPacks(core) {
  const { db, id, now, E, send, roleOf } = core;

  const designs = (slug, list) => list.map(([key, name, name_ar, description, description_ar, mechanic]) => ({
    key, name, name_ar, description, description_ar, mechanic, url: `/company-packs/${slug}/${key}.html`, ready: true, enabled: true,
  }));

  const packs = [
    TEMPLATE("gulf-studio", { primary: "#12355b", secondary: "#eef2f6", accent: "#c8102e", ink: "#0b1b2b" }, {
      name: "Gulf Studio", name_ar: "جلف ستوديو", sector: "Design", enabled: true, domains: ["gulfstudio.example"], sort_order: 1,
      approval_note: "Approved by the account manager after the contract was signed (mock).", approved_at: now(), approved_by_name: "Mock Admin",
      workspaces: ["Gulf Studio"],
      designs: designs("gulf-studio", [
        ["classic", "Classic", "كلاسيكي", "A calm card with the logo on top.", "بطاقة هادئة بشعار في الأعلى.", "stack"],
        ["wave", "Wave", "موجة", "A coloured wave behind the photo.", "موجة ملونة خلف الصورة.", "scroll"],
      ]),
    }),
    TEMPLATE("pearl-bank", { primary: "#6b1d3a", secondary: "#f6eef1", accent: "#c9a227", ink: "#2a0f1a" }, {
      name: "Pearl Bank", name_ar: "بنك اللؤلؤة", sector: "Banking", enabled: true, domains: ["pearlbank.example"], sort_order: 2,
      approval_note: "Approved by legal and brand teams (mock).", approved_at: now(), approved_by_name: "Mock Admin", workspaces: [],
      designs: designs("pearl-bank", [
        ["executive", "Executive", "تنفيذي", "A dark card for senior staff.", "بطاقة داكنة لكبار الموظفين.", "stack"],
        ["branch", "Branch", "فرع", "Large call and map buttons for branches.", "أزرار كبيرة للاتصال والخريطة للفروع.", "grid"],
      ]),
    }),
    TEMPLATE("doha-air", { primary: "#00506b", secondary: "#e8f4f8", accent: "#f2a900", ink: "#06222c" }, {
      name: "Doha Air", name_ar: "الدوحة للطيران", sector: "Aviation", enabled: false, domains: ["dohaair.example"], sort_order: 3,
      approval_note: "", approved_at: null, approved_by_name: "", workspaces: [],
      designs: designs("doha-air", [
        ["cabin", "Cabin", "المقصورة", "A boarding-pass style card.", "بطاقة بأسلوب بطاقة الصعود.", "carousel"],
        ["lounge", "Lounge", "الصالة", "A quiet card with big type.", "بطاقة هادئة بخط كبير.", "stack"],
      ]),
    }),
  ];
  const grants = new Map(); // slug -> Map(workspace id -> { granted_at, granted_by_name })

  const bySlug = (slug) => packs.find((p) => p.slug === slug);
  const domainOf = (email) => String(email || "").split("@")[1]?.toLowerCase() || "";
  const grantsOf = (slug) => { if (!grants.has(slug)) grants.set(slug, new Map()); return grants.get(slug); };

  /** Does the workspace belong to the pack's company (its name, a grant, or an owner on the company's e-mail domain)? */
  function entitled(pack, ws) {
    if (!ws) return null;
    if (grantsOf(pack.slug).has(ws.id)) return "granted";
    if (pack.workspaces.includes(ws.brand?.company_name)) return "member";
    const members = db.members.filter((m) => m.ws === ws.id && m.status !== "suspended");
    if (members.some((m) => pack.domains.includes(domainOf(m.email)))) return "domain";
    return null;
  }

  const pub = (p, reasonInfo) => ({
    slug: p.slug, name: p.name, name_ar: p.name_ar, sector: p.sector, logo_url: `/company-packs/${p.slug}/logo.svg`, colors: p.colors,
    designs: p.designs.filter((d) => d.enabled && d.ready).map(({ key, name, name_ar, description, description_ar, mechanic, url }) => ({ key, name, name_ar, description, description_ar, mechanic, url })),
    ...reasonInfo,
  });

  const staffOut = (p) => ({
    slug: p.slug, name: p.name, name_ar: p.name_ar, sector: p.sector, logo_url: `/company-packs/${p.slug}/logo.svg`, colors: p.colors, enabled: p.enabled,
    approval_note: p.approval_note, approved_at: p.approved_at, approved_by_name: p.approved_by_name, domains: p.domains, grants_count: grantsOf(p.slug).size, sort_order: p.sort_order, designs: p.designs,
  });

  /** The `pack` object of a card payload: null unless the pack is on, the design is on and the card's workspace is entitled. */
  function infoFor(card, ws) {
    const ref = card.design?.pack;
    if (!ref || typeof ref !== "string") return null;
    const [slug, key] = ref.split("/");
    const p = bySlug(slug);
    const d = p?.designs.find((x) => x.key === key);
    if (!p || !d || !p.enabled || !d.enabled || !d.ready || !entitled(p, ws)) return null;
    return { slug, key, name: p.name, name_ar: p.name_ar, url: d.url, logo_url: `/company-packs/${slug}/logo.svg`, colors: p.colors };
  }

  /** The check on a card save that sets design.pack. */
  function checkDesign(card, ws, design) {
    if (!design || !("pack" in design)) return;
    const ref = design.pack;
    if (ref === null || ref === "" || ref === undefined) return;
    const bad = () => E(400, "validation_error", "Check the highlighted fields.", { design: ["Unknown company design."] });
    if (typeof ref !== "string" || !/^[a-z0-9-]+\/[a-z0-9_-]+$/.test(ref)) throw bad();
    const [slug, key] = ref.split("/");
    const p = bySlug(slug);
    const d = p?.designs.find((x) => x.key === key);
    if (!p || !d || !p.enabled || !d.enabled || !d.ready) throw bad();
    if (!entitled(p, ws)) throw E(403, "pack_not_allowed", "Only employees of this company can use its designs.");
  }

  async function route({ p, m, body, res, q, user }) {
    let r;
    if (p === "company-packs" && m === "GET") {
      const wsId = q?.get?.("workspace_id") || null;
      const ws = wsId ? db.workspaces.find((w) => w.id === wsId) : null;
      const list = packs.filter((x) => x.enabled && x.designs.some((d) => d.enabled && d.ready)).sort((a, b) => a.sort_order - b.sort_order).map((x) => {
        if (!user) return pub(x, { can_use: null, reason: "signed_out" });
        if (!ws) return pub(x, { can_use: null, reason: "no_workspace" });
        if (!roleOf(ws, user)) return pub(x, { can_use: false, reason: "not_member" });
        const why = entitled(x, ws);
        return pub(x, why ? { can_use: true, reason: why } : { can_use: false, reason: "not_member" });
      });
      send(res, 200, { packs: list });
      return true;
    }

    if (!p.startsWith("staff/")) return false;
    if (p === "staff/companies" && m === "GET") {
      const term = String(q?.get?.("q") || "").toLowerCase();
      const rows = db.workspaces.filter((w) => w.kind === "company" && (w.brand?.company_name || w.name || "").toLowerCase().includes(term)).map((w) => ({
        id: w.id, name: w.brand?.company_name || w.name, plan: null, seats_used: 0, seats_total: 0, status: "active", owner_email: "owner@example.test", open_design_requests: 0, created_at: now(),
      }));
      send(res, 200, { count: rows.length, page: 1, pages: 1, page_size: 8, results: rows });
      return true;
    }
    if (p === "staff/company-packs" && m === "GET") {
      send(res, 200, { packs: packs.map(staffOut) });
      return true;
    }
    if ((r = /^staff\/company-packs\/([^/]+)$/.exec(p)) && m === "PATCH") {
      const pk = bySlug(r[1]);
      if (!pk) throw E(404, "not_found", "Company pack not found.");
      if ("approval_note" in body) {
        pk.approval_note = String(body.approval_note || "").trim().slice(0, 500);
        if (pk.approval_note) { pk.approved_at = now(); pk.approved_by_name = "Mock Admin"; }
      }
      if ("domains" in body) pk.domains = [...new Set((body.domains || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
      for (const k of ["name", "name_ar", "sort_order"]) if (k in body) pk[k] = body[k];
      if (body.colors) pk.colors = { ...pk.colors, ...body.colors };
      if ("enabled" in body) {
        if (body.enabled && !pk.approval_note) throw E(400, "approval_required", "Write who approved this company before turning it on.");
        pk.enabled = !!body.enabled;
      }
      send(res, 200, staffOut(pk));
      return true;
    }
    if ((r = /^staff\/company-packs\/([^/]+)\/designs\/([^/]+)$/.exec(p)) && m === "PATCH") {
      const d = bySlug(r[1])?.designs.find((x) => x.key === r[2]);
      if (!d) throw E(404, "not_found", "Design not found.");
      for (const k of ["enabled", "ready"]) if (k in body) d[k] = !!body[k];
      send(res, 200, d);
      return true;
    }
    if ((r = /^staff\/company-packs\/([^/]+)\/grants$/.exec(p))) {
      const pk = bySlug(r[1]);
      if (!pk) throw E(404, "not_found", "Company pack not found.");
      const g = grantsOf(pk.slug);
      const row = (wid, v) => ({ workspace_id: wid, workspace_name: db.workspaces.find((w) => w.id === wid)?.brand?.company_name || db.workspaces.find((w) => w.id === wid)?.name || wid, ...v });
      if (m === "GET") { send(res, 200, { grants: [...g].map(([wid, v]) => row(wid, v)) }); return true; }
      if (m === "POST") {
        if (!db.workspaces.some((w) => w.id === body.workspace_id)) throw E(400, "validation_error", "Check the highlighted fields.", { workspace_id: ["Unknown company."] });
        g.set(body.workspace_id, { granted_at: now(), granted_by_name: "Mock Admin" });
        send(res, 201, row(body.workspace_id, g.get(body.workspace_id)));
        return true;
      }
    }
    if ((r = /^staff\/company-packs\/([^/]+)\/grants\/([^/]+)$/.exec(p)) && m === "DELETE") {
      grantsOf(r[1]).delete(r[2]);
      send(res, 204);
      return true;
    }
    return false;
  }

  return { route, infoFor, checkDesign, id };
}
