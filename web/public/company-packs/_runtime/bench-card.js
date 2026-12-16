/* BenchCard: the design side of the card bridge. Plain ES5, no dependencies. See README.md. */
(function (w, d) {
  "use strict";
  var inFrame = w.parent !== w, data = null, cbs = [], got = false;
  var K = [["call", "Call", "+974 5555 0100", "tel:+97455550100"], ["whatsapp", "WhatsApp", "+974 5555 0100", "https://wa.me/97455550100"], ["email", "Email", "layla@example.com", "mailto:layla@example.com"],
    ["website", "Website", "example.com", "https://example.com"], ["linkedin", "LinkedIn", "layla", "https://linkedin.com/in/layla"], ["maps", "Location", "West Bay, Doha", "https://maps.google.com/?q=West+Bay+Doha"]];
  var SAMPLE = {
    v: 1, locale: "en", dir: "ltr", name: "Layla Al Thani", nameAr: "ليلى آل ثاني", title: "Relationship Manager", company: "Sample Company",
    photoUrl: "", logoUrl: "", colors: { primary: "#12355b", secondary: "#eef2f6", accent: "#c8102e", ink: "#0b1b2b" },
    contacts: K.map(function (c, i) { return { id: "c" + i, kind: c[0], label: c[1], value: c[2], href: c[3] }; }),
    primaryCta: { label: "Visit website", href: "https://example.com" }, save: { label: "Save contact", href: "https://example.com/contact.vcf" }
  };
  SAMPLE.brand = SAMPLE.colors;
  var SAFE = /^(https?:|tel:|mailto:|sms:|geo:|skype:|tg:|viber:|facetime|#)/i;

  function fire() {
    if (d.readyState === "loading") return d.addEventListener("DOMContentLoaded", fire);
    for (var i = 0; i < cbs.length; i++) cbs[i](data);
  }
  function apply(x) {
    data = x;
    BC.data = x;
    var h = d.documentElement, b = x.brand || x.colors || {}, k = ["primary", "secondary", "accent", "ink"];
    h.lang = x.locale === "ar" ? "ar" : "en";
    h.dir = x.dir === "rtl" ? "rtl" : "ltr";
    for (var i = 0; i < 4; i++) if (b[k[i]]) h.style.setProperty("--brand-" + k[i], String(b[k[i]]));
    fire();
  }
  function post(m) { if (inFrame) w.parent.postMessage(m, "*"); }
  function find(id) {
    var c = (data && data.contacts) || [];
    for (var i = 0; i < c.length; i++) if (c[i].id === id) return c[i];
    return id === "cta" && data && data.primaryCta ? data.primaryCta : null;
  }

  var BC = w.BenchCard = {
    data: null,
    ready: function (cb) {
      cbs.push(cb);
      if (data && d.readyState !== "loading") cb(data);
    },
    open: function (id) {
      if (inFrame) return post({ type: "bench:open", id: String(id) });
      var c = find(id);
      if (c && SAFE.test(c.href)) w.open(c.href, "_blank", "noopener");
    },
    save: function () {
      if (inFrame) return post({ type: "bench:save" });
      if (data) w.open(data.save.href, "_blank", "noopener");
    },
    contacts: function () { return (data && data.contacts) || []; },
    t: function (en, ar) { return data && data.locale === "ar" && ar != null ? ar : en; },
    el: function (tag, attrs, text) {
      var e = d.createElement(tag), k;
      for (k in attrs || {}) if (k.slice(0, 2) !== "on") e.setAttribute(k === "className" ? "class" : k, String(attrs[k]));
      if (text != null) e.textContent = String(text);
      return e;
    },
    link: function (c) {
      var a = BC.el("a", { "class": "bc-link", "data-kind": c.kind }, c.label);
      if (SAFE.test(c.href)) a.setAttribute("href", c.href);
      a.addEventListener("click", function (ev) { if (inFrame) { ev.preventDefault(); BC.open(c.id); } });
      return a;
    }
  };

  // The height of the whole page, told to the parent so it can show the full card (it never shrinks the page below its own frame).
  var sent = 0, sizeTimer = 0;
  function size() {
    sizeTimer = 0;
    var h = Math.max(d.documentElement.scrollHeight, d.body ? d.body.scrollHeight : 0);
    if (inFrame && h > 0 && h !== sent) { sent = h; post({ type: "bench:size", height: h }); }
  }
  function queueSize() { if (!sizeTimer) sizeTimer = w.setTimeout(size, 120); }

  w.addEventListener("message", function (e) {
    var m = e.data;
    if (e.source !== w.parent || !m) return;
    if (m.type === "bench:data" && m.data && m.data.v === 1) { got = true; apply(m.data); queueSize(); w.setTimeout(queueSize, 900); }
    // The parent asks for the opening again (a thumbnail coming into view): the design draws itself again from the start.
    else if (m.type === "bench:replay" && data) { w.scrollTo(0, 0); fire(); queueSize(); }
  });
  if (inFrame) {
    // Escape pressed inside the design: the parent may be showing it in a dialog and needs to know.
    d.addEventListener("keydown", function (e) { if (e.key === "Escape") post({ type: "bench:escape" }); });
    w.addEventListener("load", queueSize);
    w.addEventListener("resize", queueSize);
    d.addEventListener("DOMContentLoaded", function () {
      // The page can grow without its box changing (content that overflows the frame), so changes of the page's own parts are watched too.
      if (w.MutationObserver) new w.MutationObserver(queueSize).observe(d.body, { childList: true, subtree: true });
      if (w.ResizeObserver) { var ro = new w.ResizeObserver(queueSize); ro.observe(d.body); ro.observe(d.documentElement); }
      queueSize();
    });
  }
  if (inFrame) {
    post({ type: "bench:ready" });
    // Said again a few times in case the page was not listening yet.
    var n = 0, iv = w.setInterval(function () { if (got || ++n > 6) w.clearInterval(iv); else post({ type: "bench:ready" }); }, 400);
    w.setTimeout(function () { if (!got) apply(SAMPLE); }, 1500);
  } else {
    apply(SAMPLE);
  }
})(window, document);
