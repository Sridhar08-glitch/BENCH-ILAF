"""The "Share my card" embed widget: the badge page for iframes, QR images, the save-contact link and the script."""
import io

from django.core.cache import cache
from django.test import override_settings
from PIL import Image
from rest_framework.test import APIClient

from analytics.models import Event
from cards.models import Card

from .base import API, BIG_RATES, ApiTestCase
from .test_custom_domains import DomainBase


def badge(code, **params):
    return APIClient().get(f"{API}public/embed/{code}/badge", params)


class EmbedBase(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.person = self.signup()
        self.buy(self.person, "business")
        self.card = self.published_card(self.person)
        self.code = self.card["public_code"]


class BadgeTests(EmbedBase):
    def test_every_kind_is_a_small_html_page_that_may_be_framed(self):
        for kind in ("save", "qr", "mini"):
            res = badge(self.code, kind=kind)
            self.assertEqual(res.status_code, 200, kind)
            self.assertTrue(res["Content-Type"].startswith("text/html"))
            self.assertNotIn("X-Frame-Options", res, kind)
            csp = res["Content-Security-Policy"]
            self.assertIn("frame-ancestors *", csp)
            self.assertIn("default-src 'none'", csp)
            self.assertNotIn("script", res.content.decode().lower().replace("<!doctype", ""))
            self.assertIn("noindex", res["X-Robots-Tag"])
            self.assertIn("max-age", res["Cache-Control"])
            self.assertEqual(res["Access-Control-Allow-Origin"], "*")

    def test_other_routes_keep_the_frame_ban(self):
        res = APIClient().get(f"{API}public/cards/{self.code}")
        self.assertEqual(res["X-Frame-Options"], "DENY")
        res = APIClient().get(f"{API}public/embed/{self.code}/qr.svg")
        self.assertEqual(res["X-Frame-Options"], "DENY")

    def test_the_badge_shows_what_the_public_card_shows_and_points_to_the_embed_source(self):
        self.person.client.patch(f"{API}cards/{self.card['id']}", {"name": "Alice <b>Anderson</b>", "title": "CEO"}, format="json")
        html = badge(self.code, kind="mini").content.decode()
        self.assertIn("Alice &lt;b&gt;Anderson&lt;/b&gt;", html)  # escaped
        self.assertNotIn("<b>Anderson", html)
        self.assertIn("CEO", html)
        self.assertIn(f"/c/{self.code}?s=embed", html)
        self.assertNotIn("@", html.split("<body>")[1])  # no e-mail address or phone on the page

    def test_options_are_checked_and_unknown_values_fall_back(self):
        html = badge(self.code, kind="save", accent="not-a-colour", theme="x", shape="x", size="x", label="<script>alert(1)</script>").content.decode()
        self.assertIn("--acc:#FF6B35", html)
        self.assertNotIn("<script", html)
        html = badge(self.code, kind="save", accent="#1a2b3c", theme="dark", shape="square").content.decode()
        self.assertIn("--acc:#1A2B3C", html)
        self.assertIn("--bg:#16181d", html)
        self.assertIn("--r:6px", html)

    def test_the_label_and_the_language(self):
        self.assertIn("Save my contact", badge(self.code, kind="save").content.decode())
        res = badge(self.code, kind="save", lang="ar")
        html = res.content.decode()
        self.assertIn('dir="rtl"', html)
        self.assertIn("احفظ جهة اتصالي", html)
        self.assertIn("Call me", badge(self.code, kind="save", label="Call me").content.decode())

    def test_the_save_button_goes_through_the_embed_save_link(self):
        html = badge(self.code, kind="save").content.decode()
        self.assertIn(f"/api/v1/public/embed/{self.code}/vcard", html)

    def test_unknown_and_draft_cards_are_the_same_404(self):
        self.assertEqual(badge("zzzzzzzzzz").status_code, 404)
        draft = self.make_card(self.person)
        self.assertEqual(badge(draft["public_code"]).status_code, 404)
        self.assertEqual(badge(draft["public_code"]).content, badge("zzzzzzzzzz").content)

    def test_an_offline_card_gives_a_neutral_unavailable_badge_without_its_details(self):
        Card.objects.filter(pk=self.card["id"]).update(status="suspended")
        res = badge(self.code, kind="mini")
        self.assertEqual(res.status_code, 200)
        html = res.content.decode()
        self.assertIn("This card is unavailable", html)
        self.assertNotIn("Alice", html)
        self.assertNotIn(self.code, html)
        self.assertNotIn("X-Frame-Options", res)
        self.assertIn("هذه البطاقة غير متاحة", badge(self.code, lang="ar").content.decode())

    def test_a_paused_company_card_is_unavailable_too(self):
        from django.utils import timezone
        from workspaces.models import Workspace

        Workspace.objects.filter(pk=self.person.ws).update(suspended_at=timezone.now())
        self.assertIn("This card is unavailable", badge(self.code).content.decode())

    def test_a_link_badge_uses_only_the_cards_own_buttons(self):
        self.person.client.patch(
            f"{API}cards/{self.card['id']}",
            {"items": [{"kind": "WhatsApp", "value": "+974 5555 1234", "on": True}, {"kind": "Mobile", "value": "+974 5555 9999", "on": True}]}, format="json",
        )
        res = badge(self.code, kind="link", item="WhatsApp")
        self.assertEqual(res.status_code, 200, res.content)
        html = res.content.decode()
        self.assertIn("https://wa.me/97455551234", html)
        self.assertIn("Chat on WhatsApp", html)
        self.assertIn('rel="noopener nofollow"', html)
        self.assertEqual(badge(self.code, kind="link", item="Instagram").status_code, 404)  # the card has none
        self.assertEqual(badge(self.code, kind="link", item="Mobile").status_code, 404)  # not a web link
        self.assertEqual(badge(self.code, kind="link").status_code, 404)

    def test_a_switched_off_button_is_not_offered(self):
        self.person.client.patch(f"{API}cards/{self.card['id']}", {"items": [{"kind": "WhatsApp", "value": "+974 5555 1234", "on": False}]}, format="json")
        self.assertEqual(badge(self.code, kind="link", item="WhatsApp").status_code, 404)


class QrTests(EmbedBase):
    def test_png_and_svg(self):
        res = APIClient().get(f"{API}public/embed/{self.code}/qr.png", {"size": 300})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res["Content-Type"], "image/png")
        self.assertTrue(res.content.startswith(b"\x89PNG"))
        width, height = Image.open(io.BytesIO(res.content)).size
        self.assertEqual(width, height)
        self.assertIn("max-age", res["Cache-Control"])
        self.assertEqual(res["Access-Control-Allow-Origin"], "*")
        res = APIClient().get(f"{API}public/embed/{self.code}/qr.svg", {"color": "1A2B3C"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res["Content-Type"], "image/svg+xml")
        self.assertIn(b"<svg", res.content)

    def test_the_code_points_to_the_card_with_the_embed_source(self):
        import public.views_embed as ve

        seen = []
        real = ve.segno.make
        ve.segno = type("S", (), {"make": staticmethod(lambda text, **kw: (seen.append(text), real(text, **kw))[1])})
        try:
            APIClient().get(f"{API}public/embed/{self.code}/qr.png")
            APIClient().get(f"{API}public/embed/{self.code}/qr.svg")
        finally:
            ve.segno = __import__("segno")
        self.assertEqual(seen, [f"https://web.test/c/{self.code}?s=embed"] * 2)

    def test_bad_size_unknown_draft_and_offline(self):
        self.assertEqual(APIClient().get(f"{API}public/embed/{self.code}/qr.png", {"size": "big"}).status_code, 400)
        self.assertEqual(APIClient().get(f"{API}public/embed/zzzzzzzzzz/qr.png").status_code, 404)
        draft = self.make_card(self.person)
        self.assertEqual(APIClient().get(f"{API}public/embed/{draft['public_code']}/qr.svg").status_code, 404)
        Card.objects.filter(pk=self.card["id"]).update(status="suspended")
        self.assertEqual(APIClient().get(f"{API}public/embed/{self.code}/qr.png").status_code, 404)


class SaveContactTests(EmbedBase):
    def test_the_link_counts_a_save_from_embed_and_sends_the_contact_file(self):
        res = APIClient().get(f"{API}public/embed/{self.code}/vcard")
        self.assertEqual(res.status_code, 200)
        self.assertIn("text/vcard", res["Content-Type"])
        self.assertIn(b"BEGIN:VCARD", res.content)
        event = Event.objects.get()
        self.assertEqual((event.type, event.source), ("save", "embed"))

    def test_unknown_and_offline_cards_record_nothing(self):
        self.assertEqual(APIClient().get(f"{API}public/embed/zzzzzzzzzz/vcard").status_code, 404)
        Card.objects.filter(pk=self.card["id"]).update(status="suspended")
        self.assertEqual(APIClient().get(f"{API}public/embed/{self.code}/vcard").status_code, 404)
        self.assertEqual(Event.objects.count(), 0)


class SourceTests(EmbedBase):
    def test_a_visit_from_embed_is_recorded_as_embed(self):
        res = APIClient().post(f"{API}public/cards/{self.code}/events", {"type": "view", "source": "embed"}, format="json")
        self.assertEqual(res.status_code, 204)
        self.assertEqual(Event.objects.get().source, "embed")

    def test_analytics_lists_embed_as_its_own_source(self):
        APIClient().post(f"{API}public/cards/{self.code}/events", {"type": "view", "source": "embed"}, format="json")
        APIClient().get(f"{API}public/embed/{self.code}/vcard")
        res = self.person.client.get(f"{API}workspaces/{self.person.ws}/analytics", {"range": "30d"})
        self.assertEqual(res.status_code, 200, res.content)
        sources = {s["key"]: s["count"] for s in res.data["sources"]}
        self.assertEqual(sources["embed"], 1)
        self.assertEqual(sources["other"], 0)
        res = self.person.client.get(f"{API}workspaces/{self.person.ws}/analytics/sources")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIn("embed", {r["key"] for r in res.data["rows"]})

    def test_a_lead_keeps_embed_as_its_channel(self):
        res = APIClient().post(
            f"{API}public/cards/{self.code}/leads", {"name": "Zed", "email": "zed@example.com", "consent": True, "source": "embed"}, format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        from leads.models import Lead

        self.assertEqual(Lead.objects.get().channel, "embed")


class ScriptTests(ApiTestCase):
    def test_the_script_is_cacheable_and_versioned(self):
        res = APIClient().get(f"{API}public/embed.js")
        self.assertEqual(res.status_code, 200)
        self.assertIn("javascript", res["Content-Type"])
        self.assertIn("max-age=3600", res["Cache-Control"])
        self.assertEqual(res["Access-Control-Allow-Origin"], "*")
        res = APIClient().get(f"{API}public/embed.js", {"v": "1"})
        self.assertIn("max-age=86400", res["Cache-Control"])
        text = res.content.decode()
        self.assertIn("data-card", text)
        self.assertIn("data-kind", text)
        self.assertIn("allow-popups", text)
        self.assertNotIn("allow-scripts", text)  # the badge never runs script
        self.assertNotIn("http://", text.replace("http://www.w3.org", ""))  # no third-party address inside


class DomainTests(DomainBase):
    def test_the_target_uses_the_verified_company_domain(self):
        card = self.published_card(self.owner, self.ws)
        before = badge(card["public_code"], kind="mini").content.decode()
        self.assertIn(f"https://web.test/c/{card['public_code']}?s=embed", before)
        self.verify(self.owner, self.ws)
        after = badge(card["public_code"], kind="mini").content.decode()
        self.assertIn(f"https://cards.acme.test/{card['public_code']}?s=embed", after)
        self.assertNotIn("web.test/c/", after)


@override_settings(ILAF_THROTTLE_RATES={**BIG_RATES, "public_embed": "3/min"})
class ThrottleTests(EmbedBase):
    def test_a_burst_is_slowed_down(self):
        cache.clear()
        codes = [badge(self.code).status_code for _ in range(5)]
        self.assertEqual(codes[:3], [200, 200, 200])
        self.assertEqual(codes[3], 429)
