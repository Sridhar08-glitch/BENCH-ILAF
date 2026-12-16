"""The "Share my card" embed widget: a tiny public page for an iframe, QR images, a save-contact link and a small script.

Everything here shows only what the public card page already shows (photo, name, title, company, the card's own buttons) and obeys
the card's state: a card that is not live gives a neutral "unavailable" badge (or a plain 404 for pictures and the save link),
a draft or unknown code gives 404 (so nobody can tell the two apart). The card's own address is used as the target (the company's
verified domain when it has one) with `?s=embed`, so the card owner's analytics count the visit under the source "embed".
Only the badge page may be framed by other websites: `frame-ancestors *` and no X-Frame-Options, on this route only.
"""
import io
import re
from html import escape

import segno
from django.http import Http404, HttpResponse
from rest_framework.permissions import AllowAny
from rest_framework.views import APIView

from analytics.models import Event
from cards.services import public_url
from cards.slugs import resolve_card
from ilaf.errors import validation_error
from ilaf.i18n import normalise_language
from ilaf.items import item_href
from ilaf.throttles import PublicEmbedThrottle
from ilaf.utils import absolute_url, client_country, device_from_ua, file_url, visitor_hash

from .views import card_state

EMBED_VERSION = "1"
KINDS = ("save", "qr", "mini", "link")
SIZES = ("s", "m", "l")
THEMES = ("light", "dark", "auto")
SHAPES = ("round", "square")
DEFAULT_ACCENT = "FF6B35"
HEX6 = re.compile(r"^#?([0-9a-fA-F]{6})$")
# Width and height in pixels of the badge for each kind and size (the iframe is made this big; the web app and embed.js use the same table).
DIMENSIONS = {
    "save": {"s": (160, 36), "m": (200, 44), "l": (260, 56)},
    "qr": {"s": (140, 180), "m": (180, 230), "l": (240, 300)},
    "mini": {"s": (260, 84), "m": (320, 104), "l": (400, 128)},
    "link": {"s": (180, 36), "m": (230, 44), "l": (290, 56)},
}
TEXTS = {
    "en": {
        "save": "Save my contact", "qr": "Scan to save my card", "mini": "View my card", "unavailable": "This card is unavailable", "open": "Open link",
        "link": {"WhatsApp": "Chat on WhatsApp", "Meeting": "Book a meeting", "Calendly": "Book a meeting", "LinkedIn": "Connect on LinkedIn", "Website": "Visit my website", "Telegram": "Chat on Telegram", "Instagram": "Follow on Instagram"},
    },
    "ar": {
        "save": "احفظ جهة اتصالي", "qr": "امسح الرمز لحفظ بطاقتي", "mini": "عرض بطاقتي", "unavailable": "هذه البطاقة غير متاحة", "open": "فتح الرابط",
        "link": {"WhatsApp": "تواصل عبر واتساب", "Meeting": "احجز موعدًا", "Calendly": "احجز موعدًا", "LinkedIn": "تواصل عبر لينكدإن", "Website": "زر موقعي", "Telegram": "تواصل عبر تيليغرام", "Instagram": "تابعني على إنستغرام"},
    },
}
# The card buttons a "link" badge may point at: web addresses only.
LINK_KINDS = ("WhatsApp", "Meeting", "Calendly", "LinkedIn", "Website", "Telegram", "Instagram", "Facebook", "X", "TikTok", "YouTube")


class EmbedBase(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [PublicEmbedThrottle]


def _plain(value, limit):
    text = re.sub(r"[<>\x00-\x1f\x7f]", " ", str(value or ""))
    return re.sub(r"\s+", " ", text).strip()[:limit]


def _colour(value, default=DEFAULT_ACCENT):
    m = HEX6.match(str(value or "").strip())
    return m.group(1).upper() if m else default


def _ink_on(hex6):
    """Black or white text, whichever reads better on the colour."""
    r, g, b = (int(hex6[i:i + 2], 16) for i in (0, 2, 4))
    return "#111111" if (0.299 * r + 0.587 * g + 0.114 * b) > 150 else "#ffffff"


def _choice(value, allowed, default):
    return value if value in allowed else default


def _card_or_404(key):
    """A card that exists and is not a draft. Unknown codes and drafts look the same."""
    card = resolve_card(key)
    if card is None or card_state(card) == "hidden":
        raise Http404
    return card


def _live_card_or_404(key):
    card = _card_or_404(key)
    if card_state(card) != "live":
        raise Http404
    return card


def _target(card):
    return f"{public_url(card)}?s=embed"


def _code(card):
    return card.slug or card.public_code


def _page(body, lang, theme, accent, shape):
    ink = _ink_on(accent)
    radius = "999px" if shape == "round" else "6px"
    box_r = "20px" if shape == "round" else "6px"
    rtl = lang == "ar"
    return f"""<!doctype html>
<html lang="{lang}" dir="{'rtl' if rtl else 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Card</title>
<style>
:root{{--bg:#ffffff;--fg:#111111;--mute:#5b6270;--line:#e3e5ea;--acc:#{accent};--on:{ink};--r:{radius}}}
{"" if theme == "light" else ":root{--bg:#16181d;--fg:#f4f5f7;--mute:#a4abb8;--line:#2c3039}" if theme == "dark" else "@media (prefers-color-scheme:dark){:root{--bg:#16181d;--fg:#f4f5f7;--mute:#a4abb8;--line:#2c3039}}"}
*{{box-sizing:border-box}}html,body{{margin:0;background:transparent;font-family:Poppins,"IBM Plex Sans Arabic","Segoe UI",Tahoma,Arial,sans-serif;color:var(--fg)}}
a{{color:inherit;text-decoration:none}}
.btn{{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:100%;padding:0 14px;background:var(--acc);color:var(--on);border-radius:var(--r);font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}
.btn:focus-visible,.box:focus-visible{{outline:3px solid var(--fg);outline-offset:2px}}
.box{{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:100%;height:100%;padding:8px;background:var(--bg);border:1px solid var(--line);border-radius:{box_r}}}
.s .btn{{font-size:13px}}.l .btn{{font-size:16px}}
.qr svg{{flex:1 1 0;min-height:0;width:100%;display:block;border-radius:6px;background:#fff}}
.qr .nm{{font-weight:600;font-size:13px;text-align:center;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}
.qr .cap{{font-size:11px;color:var(--mute);text-align:center}}
.mini{{display:flex;align-items:center;gap:12px;width:100%;height:100%;padding:8px 12px;background:var(--bg);border:1px solid var(--line);border-radius:var(--r)}}
.mini{{border-radius:{box_r}}}
.mini .ph{{flex:none;height:100%;aspect-ratio:1;border-radius:50%;object-fit:cover;background:var(--line);display:flex;align-items:center;justify-content:center;font-weight:700;color:var(--mute)}}
.mini .tx{{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}}
.mini .n{{font-weight:600;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}
.mini .t{{font-size:12px;color:var(--mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}
.mini .go{{margin-top:2px;align-self:flex-start;background:var(--acc);color:var(--on);border-radius:var(--r);padding:3px 12px;font-size:12px;font-weight:600;white-space:nowrap}}
.off{{display:flex;align-items:center;justify-content:center;width:100%;height:100%;padding:0 12px;border:1px dashed var(--line);border-radius:var(--r);color:var(--mute);font-size:13px;text-align:center}}
html,body{{height:100%}}
</style></head><body>{body}</body></html>"""


def _respond(html, max_age=300):
    response = HttpResponse(html, content_type="text/html; charset=utf-8")
    # The one route that other websites may frame: no X-Frame-Options (the middleware skips an exempt response), frame-ancestors open,
    # and nothing else allowed to load or run.
    response.xframe_options_exempt = True
    response["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; img-src * data:; frame-ancestors *; base-uri 'none'; form-action 'none'"
    response["X-Robots-Tag"] = "noindex, nofollow"
    response["Cache-Control"] = f"public, max-age={max_age}"
    return response


class EmbedBadgeView(EmbedBase):
    """GET public/embed/<code>/badge?kind=save|qr|mini|link&size=s|m|l&accent=RRGGBB&theme=light|dark|auto&shape=round|square&label=...&lang=en|ar&item=<button kind>"""

    def get(self, request, key):
        card = _card_or_404(key)
        q = request.query_params
        kind = _choice(q.get("kind"), KINDS, "save")
        size = _choice(q.get("size"), SIZES, "m")
        theme = _choice(q.get("theme"), THEMES, "auto")
        shape = _choice(q.get("shape"), SHAPES, "round")
        accent = _colour(q.get("accent"))
        lang = normalise_language(q.get("lang")) or normalise_language(card.language) or "en"
        texts = TEXTS[lang]
        label = _plain(q.get("label"), 40)
        if card_state(card) != "live":
            return _respond(_page(f'<div class="off {size}" role="status">{escape(texts["unavailable"])}</div>', lang, theme, accent, shape), 60)

        if kind == "save":
            href = absolute_url(request, f"/api/v1/public/embed/{_code(card)}/vcard")
            body = f'<a class="btn {size}" href="{escape(href)}" target="_blank" rel="noopener">{escape(label or texts["save"])}</a>'
        elif kind == "qr":
            qr = segno.make(_target(card), error="m")
            buffer = io.BytesIO()
            qr.save(buffer, kind="svg", scale=4, border=1, xmldecl=False, svgns=True)
            svg = buffer.getvalue().decode("utf-8")
            body = (
                f'<a class="box qr {size}" href="{escape(_target(card))}" target="_blank" rel="noopener" aria-label="{escape(card.name)}">{svg}'
                f'<span class="nm">{escape(card.name)}</span><span class="cap">{escape(label or texts["qr"])}</span></a>'
            )
        elif kind == "mini":
            photo = file_url(request, card.photo)
            ph = f'<img class="ph" src="{escape(photo)}" alt="">' if photo else f'<span class="ph" aria-hidden="true">{escape((card.name or "?")[:1].upper())}</span>'
            sub = " - ".join(p for p in (card.title, card.company) if p)
            body = (
                f'<a class="mini {size}" href="{escape(_target(card))}" target="_blank" rel="noopener">{ph}'
                f'<span class="tx"><span class="n">{escape(card.name)}</span><span class="t">{escape(sub)}</span>'
                f'<span class="go">{escape(label or texts["mini"])}</span></span></a>'
            )
        else:
            want = q.get("item") or ""
            item = next((i for i in card.items.all() if i.on and (i.value or "").strip() and i.kind == want and i.kind in LINK_KINDS), None)
            href = item_href(item.kind, item.value) if item else None
            if not href or not re.match(r"^https?://", href, re.I):
                raise Http404
            text = label or texts["link"].get(item.kind) or _plain(item.label, 40) or texts["open"]
            body = f'<a class="btn {size}" href="{escape(href)}" target="_blank" rel="noopener nofollow">{escape(text)}</a>'
        return _respond(_page(body, lang, theme, accent, shape))


class EmbedQrView(EmbedBase):
    """GET public/embed/<code>/qr.png and qr.svg?size=128..1024&color=RRGGBB : the QR code of the card address with ?s=embed."""

    kind = "png"

    def get(self, request, key):
        card = _live_card_or_404(key)
        try:
            size = max(128, min(int(request.query_params.get("size", 512)), 1024))
        except ValueError:
            raise validation_error({"size": ["Must be a number."]})
        dark = "#" + _colour(request.query_params.get("color"), "000000")
        qr = segno.make(_target(card), error="m")
        modules = qr.symbol_size(scale=1, border=2)[0]
        buffer = io.BytesIO()
        if self.kind == "svg":
            qr.save(buffer, kind="svg", scale=size / modules, border=2, xmldecl=False, svgns=True, dark=dark)
            response = HttpResponse(buffer.getvalue(), content_type="image/svg+xml")
        else:
            qr.save(buffer, kind="png", scale=max(1, size // modules), border=2, dark=dark)
            response = HttpResponse(buffer.getvalue(), content_type="image/png")
        response["Cache-Control"] = "public, max-age=3600"
        response["X-Robots-Tag"] = "noindex, nofollow"
        return response


class EmbedQrSvgView(EmbedQrView):
    kind = "svg"


class EmbedVcardView(EmbedBase):
    """The "Save my contact" button: records one save with the source "embed", then sends the card's contact file (live cards only)."""

    def get(self, request, key):
        from cards.vcard import build_vcard

        card = _live_card_or_404(key)
        Event.objects.create(
            card=card, type="save", source="embed", kind="", country=client_country(request),
            device=device_from_ua(request.META.get("HTTP_USER_AGENT")), visitor_hash=visitor_hash(request),
        )
        response = HttpResponse(build_vcard(card), content_type="text/vcard; charset=utf-8")
        filename = "".join(c for c in _code(card) if c.isalnum() or c in "-_") or "card"
        response["Content-Disposition"] = f'attachment; filename="{filename}.vcf"'
        response["Cache-Control"] = "no-store"
        return response


SCRIPT = r"""/* Bench card embed v__V__ - puts a "share my card" badge where this tag is. No other code is loaded. */
(function () {
  var D = __DIMS__;
  var TITLES = { en: "Card", ar: "بطاقة" };
  function build(s) {
    if (!s || s.getAttribute("data-bench-done")) return;
    var code = s.getAttribute("data-card");
    if (!code) return;
    s.setAttribute("data-bench-done", "1");
    var kind = D[s.getAttribute("data-kind")] ? s.getAttribute("data-kind") : "save";
    var size = D[kind][s.getAttribute("data-size")] ? s.getAttribute("data-size") : "m";
    var base = s.src.replace(/\/embed\.js(\?.*)?$/, "");
    var q = ["kind=" + kind, "size=" + size];
    ["accent", "theme", "shape", "label", "lang", "item"].forEach(function (k) {
      var v = s.getAttribute("data-" + k);
      if (v) q.push(k + "=" + encodeURIComponent(v));
    });
    var f = document.createElement("iframe");
    f.src = base + "/embed/" + encodeURIComponent(code) + "/badge?" + q.join("&");
    f.width = D[kind][size][0];
    f.height = D[kind][size][1];
    f.title = s.getAttribute("data-title") || TITLES[s.getAttribute("data-lang")] || TITLES.en;
    f.setAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
    f.setAttribute("loading", "lazy");
    f.setAttribute("scrolling", "no");
    f.setAttribute("referrerpolicy", "no-referrer");
    f.style.cssText = "border:0;max-width:100%;color-scheme:normal;overflow:hidden";
    var t = s.getAttribute("data-target");
    var host = t && document.querySelector(t);
    if (host) host.appendChild(f); else s.parentNode.insertBefore(f, s.nextSibling);
  }
  build(document.currentScript);
  var all = document.querySelectorAll("script[data-card]");
  for (var i = 0; i < all.length; i++) if (/\/embed\.js(\?|$)/.test(all[i].src)) build(all[i]);
})();
"""


class EmbedScriptView(EmbedBase):
    """GET public/embed.js : the small script that puts the badge iframe where its <script data-card=...> tag is."""

    def get(self, request):
        import json

        dims = {k: {s: list(v) for s, v in sizes.items()} for k, sizes in DIMENSIONS.items()}
        text = SCRIPT.replace("__V__", EMBED_VERSION).replace("__DIMS__", json.dumps(dims, separators=(",", ":")))
        response = HttpResponse(text, content_type="application/javascript; charset=utf-8")
        # A request with ?v=<version> never changes, so it may be kept for a day; one without is checked hourly.
        response["Cache-Control"] = "public, max-age=86400" if request.query_params.get("v") == EMBED_VERSION else "public, max-age=3600"
        response["X-Content-Type-Options"] = "nosniff"
        return response
