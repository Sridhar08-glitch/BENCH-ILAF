// The dev mock API's part for the public demo card page and the embed widget (see API_CONTRACT.md: "Public demo requests" and "Embed widget").
// Loaded by mock-api.mjs: `createGrowth(core).route(ctx)` answers a call and returns true, or false for routes it does not know.
// Simplified answers: the demo kits reuse the two sample kits of mock-starter.mjs for every requested page style; the badge page is a small
// version of the real one; the QR pictures are drawn stand-ins (the real API draws real codes). Staff screens are not part of this mock.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HEX6 = /^#?([0-9a-f]{6})$/i;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const SIZES = { save: { s: [160, 36], m: [200, 44], l: [260, 56] }, qr: { s: [140, 180], m: [180, 230], l: [240, 300] }, mini: { s: [260, 84], m: [320, 104], l: [400, 128] }, link: { s: [180, 36], m: [230, 44], l: [290, 56] } };
const TEXT = {
  en: { save: "Save my contact", qr: "Scan to save my card", mini: "View my card", off: "This card is unavailable", WhatsApp: "Chat on WhatsApp" },
  ar: { save: "احفظ جهة اتصالي", qr: "امسح الرمز لحفظ بطاقتي", mini: "عرض بطاقتي", off: "هذه البطاقة غير متاحة", WhatsApp: "تواصل عبر واتساب" },
};
// 1x1 transparent PNG (stand-in for the QR picture).
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** The script text: read from the real file so the mock never drifts from it (a stub when the backend folder is not there). */
function scriptText() {
  try {
    const py = fs.readFileSync(path.resolve(HERE, "..", "..", "backend", "public", "views_embed.py"), "utf8");
    const m = /SCRIPT = r"""([\s\S]*?)"""/.exec(py);
    if (m) {
      const dims = JSON.stringify(Object.fromEntries(Object.entries(SIZES).map(([k, v]) => [k, v])));
      return m[1].replace("__V__", "1").replace("__DIMS__", dims);
    }
  } catch { /* fall through */ }
  return "/* embed.js (mock stub) */";
}

export function createGrowth(core) {
  const { db, send, BASE, E } = core;
  const starterKit = (n) => (n % 2 ? 228 : 239);

  const live = (key) => db.cards.find((c) => c.public_code === key || c.slug === key);
  const notDraft = (c) => c && c.status !== "draft";
  const isLive = (c) => c && c.status === "published";

  function page(body, { lang, theme, accent, shape }) {
    const ink = (() => { const h = accent; const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#111" : "#fff"; })();
    const dark = theme === "dark" ? "--bg:#16181d;--fg:#f4f5f7;" : "";
    return `<!doctype html><html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Card</title><style>:root{--bg:#fff;--fg:#111;--acc:#${accent};--on:${ink};--r:${shape === "square" ? "6px" : "999px"};${dark}}html,body{margin:0;height:100%;background:transparent;font-family:Poppins,Tahoma,Arial,sans-serif;color:var(--fg)}a{display:flex;align-items:center;justify-content:center;height:100%;background:var(--acc);color:var(--on);border-radius:var(--r);font-weight:600;font-size:14px;text-decoration:none;padding:0 14px;box-sizing:border-box}.off,.box{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;border:1px solid #ddd;border-radius:16px;background:var(--bg);color:var(--fg);box-sizing:border-box;font-size:13px;text-align:center}</style></head><body>${body}</body></html>`;
  }

  async function route(c) {
    const { p, m, body, res } = c;
    let r;
    if (p === "public/demo-kits" && m === "GET") {
      const tops = String(c.q?.get?.("tops") ?? "").split(",").map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 338 && n <= 447).slice(0, 24);
      const kits = tops.map((top, i) => {
        const k = c.starterKits?.[starterKit(i)];
        return k ? { top, name: k.name, title: k.title, company: k.company, address: k.address, bio: k.bio, cover_url: k.cover ? `${BASE}/api/v1/public/starter/${k.cover}.jpg` : null, photo_url: k.photo ? `${BASE}/api/v1/public/starter/${k.photo}.jpg` : null, links: k.items } : null;
      }).filter(Boolean);
      send(res, 200, { kits }, { "Cache-Control": "public, max-age=300" });
      return true;
    }
    if (p === "public/demo-requests" && m === "POST") {
      const b = body ?? {};
      const fields = {};
      if (!String(b.name ?? "").trim()) fields.name = ["Enter your name."];
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(b.email ?? ""))) fields.email = ["Enter a valid email address."];
      if (!String(b.company ?? "").trim()) fields.company = ["Enter your company name."];
      if (b.consent !== true) fields.consent = ["Please tick the box to agree."];
      if (Object.keys(fields).length) throw E(400, "validation_error", "Please check the highlighted fields.", fields);
      (db.demoRequests ??= []).push({ ...b, created_at: new Date().toISOString() });
      send(res, 201, { ok: true });
      return true;
    }
    if (p === "public/embed.js" && m === "GET") {
      send(res, 200, scriptText(), { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=3600" });
      return true;
    }
    if ((r = /^public\/embed\/([^/]+)\/(badge|qr\.png|qr\.svg|vcard)$/.exec(p)) && m === "GET") {
      const card = live(decodeURIComponent(r[1]));
      if (!notDraft(card)) throw E(404, "not_found", "Not found.");
      const q = c.q ?? new URLSearchParams();
      if (r[2] === "badge") {
        const lang = q.get("lang") === "ar" ? "ar" : "en";
        const kind = SIZES[q.get("kind")] ? q.get("kind") : "save";
        const accent = (HEX6.exec(q.get("accent") ?? "")?.[1] ?? "FF6B35").toUpperCase();
        const opt = { lang, theme: q.get("theme") ?? "auto", accent, shape: q.get("shape") ?? "round" };
        const t = TEXT[lang];
        const label = esc((q.get("label") ?? "").replace(/[<>]/g, " ").slice(0, 40));
        let html;
        if (!isLive(card)) html = `<div class="off">${esc(t.off)}</div>`;
        else if (kind === "qr") html = `<a class="box" style="background:var(--bg);color:var(--fg)" href="${esc(card.public_url)}?s=embed" target="_blank"><svg width="70%" viewBox="0 0 8 8"><rect width="8" height="8" fill="#fff"/><path d="M0 0h3v3H0zM5 0h3v3H5zM0 5h3v3H0zM4 4h1v1H4zM6 5h2v1H6zM5 7h3v1H5z" fill="#111"/></svg><b>${esc(card.name)}</b><span>${label || esc(t.qr)}</span></a>`;
        else if (kind === "mini") html = `<a href="${esc(card.public_url)}?s=embed" target="_blank" style="background:var(--bg);color:var(--fg);border:1px solid #ddd;border-radius:16px;justify-content:flex-start;gap:10px"><b>${esc(card.name)}</b><span>${esc(card.title)}</span><i style="background:var(--acc);color:var(--on);padding:3px 12px;border-radius:99px;font-style:normal">${label || esc(t.mini)}</i></a>`;
        else if (kind === "link") {
          const it = card.items?.find((i) => i.on && i.kind === q.get("item") && i.value);
          if (!it) throw E(404, "not_found", "Not found.");
          html = `<a href="https://example.com/" target="_blank" rel="noopener nofollow">${label || esc(t[it.kind] ?? it.kind)}</a>`;
        } else html = `<a href="${BASE}/api/v1/public/embed/${esc(card.public_code)}/vcard" target="_blank">${label || esc(t.save)}</a>`;
        send(res, 200, page(html, opt), { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src * data:; frame-ancestors *; base-uri 'none'; form-action 'none'", "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "public, max-age=300" });
        return true;
      }
      if (!isLive(card)) throw E(404, "not_found", "Not found.");
      if (r[2] === "qr.png") { send(res, 200, PNG, { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" }); return true; }
      if (r[2] === "qr.svg") {
        send(res, 200, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="256" height="256"><rect width="8" height="8" fill="#fff"/><path d="M0 0h3v3H0zM5 0h3v3H5zM0 5h3v3H0zM4 4h1v1H4zM6 5h2v1H6zM5 7h3v1H5z" fill="#111"/></svg>`, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600" });
        return true;
      }
      send(res, 200, `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:${card.name}\r\nEND:VCARD\r\n`, { "Content-Type": "text/vcard; charset=utf-8", "Content-Disposition": `attachment; filename="${card.public_code}.vcf"` });
      return true;
    }
    return false;
  }
  return { route };
}
