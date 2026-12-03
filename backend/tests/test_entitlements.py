"""Enforcement of the extras: ONE shared check (billing/entitlements.py) behind every section, limit and feature, with a test per point.
Personal cards need the extra they use; free-trial and unpaid cards have none; company and Enterprise cards have everything included;
customers on the old plans keep what they paid for."""
from datetime import timedelta

from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from billing import entitlements as ent
from billing.models import CardExtra, CardPurchase, Extra
from cards.models import Card, CardSection, Product

from .base import API, ApiTestCase, png_upload


class ExtrasCase(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.person = self.signup("pat@example.com", "Pat Personal")

    def bought(self, extras=(), person=None, **kw):
        person = person or self.person
        data = self.buy_card(person, extras, **kw)
        return Card.objects.get(pk=data["card_id"]), data["card_id"]

    def sections(self, card_id):
        return f"{API}cards/{card_id}/sections"

    def add_section(self, card_id, kind, data=None, client=None):
        return (client or self.person.client).post(self.sections(card_id), {"kind": kind, "data": data or {}}, format="json")

    def assertExtraRequired(self, res, code):
        self.assertEqual(res.status_code, 402, res.content)
        self.assertEqual(res.data["error"]["code"], "extra_required")
        self.assertEqual(res.data["error"]["data"]["extra"], code)
        self.assertGreater(res.data["error"]["data"]["price_minor"], 0)

    def assertExtraLimit(self, res, unit, pack=None):
        self.assertEqual(res.status_code, 403, res.content)
        self.assertEqual(res.data["error"]["code"], "extra_limit")
        data = res.data["error"]["data"]
        self.assertEqual(data["unit"], unit)
        self.assertEqual(data["pack"]["code"] if data["pack"] else None, pack)
        return data


class SectionExtrasTests(ExtrasCase):
    def test_every_section_kind_needs_its_extra_and_hours_and_map_are_in_the_base(self):
        card, cid = self.bought([])
        for kind in ("video", "products", "booking", "gallery", "event", "team"):
            self.assertExtraRequired(self.add_section(cid, kind), kind)
        self.assertEqual(self.add_section(cid, "hours").status_code, 201)
        self.assertEqual(self.add_section(cid, "map").status_code, 201)
        self.assertFalse(CardSection.objects.filter(card=card, kind__in=("video", "products", "booking", "gallery", "event", "team")).exists())

    def test_with_the_extra_the_section_works(self):
        card, cid = self.bought(["video", "products", "booking", "gallery", "event", "team"])
        for kind in ("video", "products", "gallery", "event", "team"):
            self.assertEqual(self.add_section(cid, kind).status_code, 201, kind)

    def test_enabling_or_editing_a_section_after_the_extra_ended_is_refused_but_switching_off_and_deleting_are_not(self):
        card, cid = self.bought(["gallery"])
        section = self.add_section(cid, "gallery").data
        CardExtra.objects.filter(purchase__card=card).update(ends_at=timezone.now() - timedelta(minutes=1))
        url = f"{self.sections(cid)}/{section['id']}"
        self.assertExtraRequired(self.person.client.patch(url, {"on": True}, format="json"), "gallery")
        self.assertExtraRequired(self.person.client.patch(url, {"data": {"title": "New"}}, format="json"), "gallery")
        self.assertEqual(self.person.client.patch(url, {"on": False}, format="json").status_code, 200)
        self.assertEqual(self.person.client.delete(url).status_code, 204)

    def test_team_section_is_limited_to_the_people_the_extra_allows(self):
        card, cid = self.bought(["team"])
        too_many = {"cards": [f"{'a' * 9}{i}" for i in range(7)]}
        res = self.add_section(cid, "team", too_many)
        # the 7 unknown cards fail the section's own check first, so test the capacity rule on the shared function
        self.assertEqual(res.status_code, 400)
        self.assertEqual(ent.limit_for(card, "people"), 6)
        with self.assertRaises(Exception) as caught:
            ent.require_capacity(card, "people", adding=7, current=0)
        self.assertEqual(caught.exception.code, "extra_limit")
        ent.require_capacity(card, "people", adding=6, current=0)


class VideoTests(ExtrasCase):
    def upload(self, cid):
        from django.core.files.uploadedfile import SimpleUploadedFile

        mp4 = SimpleUploadedFile("v.mp4", b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 64, content_type="video/mp4")
        return self.person.client.post(f"{API}cards/{cid}/video", {"file": mp4}, format="multipart")

    def test_video_upload_needs_the_extra(self):
        card, cid = self.bought([])
        self.assertExtraRequired(self.upload(cid), "video")
        self.assertExtraRequired(
            self.person.client.post(f"{API}cards/{cid}/video-poster", {"file": png_upload()}, format="multipart"), "video",
        )
        card2, cid2 = self.bought(["video"])
        self.assertEqual(self.upload(cid2).status_code, 200)
        card2.refresh_from_db()
        self.assertEqual(ent.used(card2, "videos"), 1)
        self.assertEqual(ent.limit_for(card2, "videos"), 1)

    def test_a_video_pack_raises_the_video_limit(self):
        card, cid = self.bought(["video", "video_pack"])
        self.assertEqual(ent.limit_for(card, "videos"), 5)
        self.assertEqual(ent.remaining(card, "videos"), 5)


class ProductExtraTests(ExtrasCase):
    def products(self, cid):
        return f"{API}cards/{cid}/products"

    def test_products_need_the_extra_then_are_limited_to_five_and_a_pack_adds_twenty(self):
        card, cid = self.bought([])
        self.assertExtraRequired(self.person.client.post(self.products(cid), {"title": "A", "price": 1}, format="json"), "products")
        card, cid = self.bought(["products"])
        for i in range(5):
            res = self.person.client.post(self.products(cid), {"title": f"P{i}", "price": 1}, format="json")
            self.assertEqual(res.status_code, 201, res.content)
        res = self.person.client.post(self.products(cid), {"title": "P6", "price": 1}, format="json")
        data = self.assertExtraLimit(res, "products", "products_pack")
        self.assertEqual((data["limit"], data["used"]), (5, 5))
        self.assertEqual(data["pack"]["price_minor"], 4000)
        # buy the pack: 25 in all
        res = self.person.client.post(f"{API}cards/{cid}/extras", {"code": "products_pack"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        for i in range(20):
            self.assertEqual(self.person.client.post(self.products(cid), {"title": f"Q{i}", "price": 1}, format="json").status_code, 201)
        self.assertExtraLimit(self.person.client.post(self.products(cid), {"title": "Z", "price": 1}, format="json"), "products", "products_pack")
        self.assertEqual(Product.objects.filter(card=card).count(), 25)

    def test_product_pictures_need_the_extra(self):
        card, cid = self.bought(["products"])
        product = self.person.client.post(self.products(cid), {"title": "A", "price": 1}, format="json").data
        CardExtra.objects.filter(purchase__card=card).update(ends_at=timezone.now() - timedelta(minutes=1))
        res = self.person.client.post(f"{self.products(cid)}/{product['id']}/images", {"file": png_upload()}, format="multipart")
        self.assertExtraRequired(res, "products")

    def test_a_company_card_can_have_twenty_products_without_buying_anything(self):
        owner = self.signup("boss@acme.test", "Boss")
        ws = self.company(owner, "Acme Ltd", plan="company")
        card = self.make_card(owner, ws=ws)
        for i in range(20):
            res = owner.client.post(self.products(card["id"]), {"title": f"P{i}", "price": 1}, format="json")
            self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(self.add_section(card["id"], "video", client=owner.client).status_code, 201)
        self.assertEqual(ent.entitlements_json(Card.objects.get(pk=card["id"]))["mode"], "company")


class BookingGalleryTests(ExtrasCase):
    def test_booking_settings_need_the_extra(self):
        card, cid = self.bought([])
        body = {"enabled": True, "weekly": [{"d": 0, "from": "09:00", "to": "12:00"}]}
        self.assertExtraRequired(self.person.client.put(f"{API}cards/{cid}/booking-settings", body, format="json"), "booking")
        card, cid = self.bought(["booking"])
        res = self.person.client.put(f"{API}cards/{cid}/booking-settings", body, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        res = self.person.client.put(f"{API}cards/{cid}/booking-settings", {**body, "enabled": False}, format="json")  # editing again is fine
        self.assertEqual(res.status_code, 200, res.content)

    def test_gallery_needs_the_extra_and_holds_twelve_pictures(self):
        card, cid = self.bought([])
        self.assertExtraRequired(
            self.person.client.post(f"{API}cards/{cid}/gallery", {"file": png_upload(size=(40, 40))}, format="multipart"), "gallery",
        )
        card, cid = self.bought(["gallery"])
        for i in range(12):
            res = self.person.client.post(f"{API}cards/{cid}/gallery", {"file": png_upload(size=(40, 40))}, format="multipart")
            self.assertEqual(res.status_code, 201, (i, res.content))
        res = self.person.client.post(f"{API}cards/{cid}/gallery", {"file": png_upload(size=(40, 40))}, format="multipart")
        data = self.assertExtraLimit(res, "photos", None)
        self.assertEqual((data["limit"], data["used"]), (12, 12))


class FeatureExtraTests(ExtrasCase):
    def test_page_styles_need_the_extra(self):
        card, cid = self.bought([])
        res = self.person.client.patch(f"{API}cards/{cid}", {"design": {"top": 3}}, format="json")
        self.assertExtraRequired(res, "page_styles")
        res = self.person.client.patch(f"{API}cards/{cid}", {"design": {"face": 10}}, format="json")  # a classic face needs nothing
        self.assertEqual(res.status_code, 200, res.content)
        card, cid = self.bought(["page_styles"])
        res = self.person.client.patch(f"{API}cards/{cid}", {"design": {"top": 3}}, format="json")
        self.assertEqual(res.status_code, 200, res.content)

    def test_a_bought_card_has_every_face_but_the_free_trial_does_not(self):
        card, cid = self.bought([])
        res = self.person.client.patch(f"{API}cards/{cid}", {"design": {"face": 120}}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        trial = self.signup("trial@example.com", "Trial")
        free = self.published_card(trial)
        res = trial.client.patch(f"{API}cards/{free['id']}", {"design": {"face": 120}}, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data["error"]["code"], "plan_limit")

    def test_removing_the_footer_needs_the_extra_and_the_public_page_always_shows_it_without(self):
        card, cid = self.bought([])
        self.person.client.post(f"{API}cards/{cid}/publish")
        res = self.person.client.patch(f"{API}cards/{cid}", {"design": {"foot": False}}, format="json")
        self.assertExtraRequired(res, "no_footer")
        # a stored switch off (an extra that ended) is not honoured
        Card.objects.filter(pk=cid).update(design={**card.design, "foot": False})
        page = APIClient().get(f"{API}public/cards/{Card.objects.get(pk=cid).public_code}").data["card"]
        self.assertTrue(page["footer"])
        card, cid = self.bought(["no_footer"])
        self.person.client.post(f"{API}cards/{cid}/publish")
        res = self.person.client.patch(f"{API}cards/{cid}", {"design": {"foot": False}}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        page = APIClient().get(f"{API}public/cards/{Card.objects.get(pk=cid).public_code}").data["card"]
        self.assertFalse(page["footer"])

    def test_analytics_detail_needs_the_extra(self):
        card, cid = self.bought([])
        base = f"{API}workspaces/{self.person.ws}/analytics"
        res = self.person.client.get(base)
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data["full"])
        self.assertEqual((res.data["sources"], res.data["locations"], res.data["devices"], res.data["top_buttons"]), ([], [], [], []))
        self.assertIn("views", res.data["totals"])
        self.assertExtraRequired(self.person.client.get(base + "/links"), "analytics")
        self.assertExtraRequired(self.person.client.get(base + "/sources"), "analytics")
        card2, cid2 = self.bought(["analytics"])
        res = self.person.client.get(base)
        self.assertTrue(res.data["full"])
        self.assertEqual(len(res.data["sources"]), 5)
        self.assertEqual(self.person.client.get(base + "/links").status_code, 200)
        self.assertEqual(self.person.client.get(base + "/sources").status_code, 200)
        # narrowing to the card without the extra hides the detail again
        res = self.person.client.get(base, {"card_id": cid})
        self.assertFalse(res.data["full"])

    def test_the_button_limit_of_the_base_card(self):
        card, cid = self.bought([])
        items = [{"kind": "Website", "value": f"https://example.com/{i}", "label": str(i)} for i in range(13)]
        data = self.assertExtraLimit(self.person.client.patch(f"{API}cards/{cid}", {"items": items}, format="json"), "buttons", None)
        self.assertEqual(data["limit"], 12)
        self.assertEqual(self.person.client.patch(f"{API}cards/{cid}", {"items": items[:12]}, format="json").status_code, 200)

    def test_the_domain_extra_is_part_of_the_one_check(self):
        card, cid = self.bought(["domain"])
        self.assertTrue(ent.card_allows(card, "domain"))
        self.assertEqual(ent.limit_for(card, "domains"), 1)
        other, _ = self.bought([])
        self.assertFalse(ent.card_allows(other, "domain"))


class FreeTrialAndUnpaidTests(ExtrasCase):
    def test_a_free_trial_card_has_no_extras(self):
        card = self.published_card(self.person)
        card = Card.objects.get(pk=card["id"])
        self.assertEqual(ent.card_mode(card), "trial")
        self.assertFalse(any(ent.card_allows(card, c) for c in ent.GATED_CODES))
        for kind in ("video", "products", "gallery"):
            res = self.add_section(card.id, kind)
            self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "plan_limit"), kind)
        res = self.person.client.post(f"{API}cards/{card.id}/products", {"title": "A", "price": 1}, format="json")
        self.assertEqual(res.status_code, 403)
        info = self.person.client.get(f"{API}cards/{card.id}/entitlements").data
        self.assertEqual((info["mode"], info["paid"], info["live"]), ("trial", False, True))
        self.assertFalse(any(info["extras"].values()))

    def test_a_lapsed_card_has_no_extras_and_a_card_without_payment_is_not_live(self):
        card, cid = self.bought(["video"])
        CardPurchase.objects.filter(card=card).update(paid_until=timezone.now() - timedelta(days=30))
        self.assertEqual(ent.card_mode(card), "none")
        self.assertFalse(ent.card_allows(card, "video"))
        self.assertFalse(ent.card_is_live(card))
        self.assertEqual(self.add_section(cid, "hours").status_code, 403)  # not even the base: pay again first

    def test_the_grace_days_keep_a_card_and_its_extras_for_a_week(self):
        card, cid = self.bought(["video"])
        CardPurchase.objects.filter(card=card).update(paid_until=timezone.now() - timedelta(days=3))
        self.assertTrue(ent.card_allows(card, "video"))
        CardPurchase.objects.filter(card=card).update(paid_until=timezone.now() - timedelta(days=9))
        self.assertFalse(ent.card_allows(card, "video"))


class EntitlementsViewTests(ExtrasCase):
    def test_counters_and_packs_for_the_editor(self):
        card, cid = self.bought(["products", "gallery"])
        self.person.client.post(f"{API}cards/{cid}/products", {"title": "A", "price": 1}, format="json")
        info = self.person.client.get(f"{API}cards/{cid}/entitlements").data
        self.assertEqual((info["mode"], info["paid"], info["unlimited"]), ("purchase", True, False))
        self.assertEqual(info["extras"]["products"], True)
        self.assertEqual(info["extras"]["video"], False)
        limits = info["limits"]["products"]
        self.assertEqual((limits["limit"], limits["used"], limits["remaining"], limits["pack"]["code"]), (5, 1, 4, "products_pack"))
        self.assertEqual(info["limits"]["photos"]["limit"], 12)
        self.assertEqual(info["limits"]["videos"]["limit"], 0)
        self.assertIsNotNone(info["paid_until"])
        everything = self.person.client.get(f"{API}workspaces/{self.person.ws}/entitlements").data
        self.assertEqual(set(everything), {cid})

    def test_a_company_card_is_unlimited_and_other_people_cannot_read(self):
        owner = self.signup("boss@acme.test", "Boss")
        ws = self.company(owner, "Acme Ltd", plan="company")
        card = self.make_card(owner, ws=ws)
        info = owner.client.get(f"{API}cards/{card['id']}/entitlements").data
        self.assertEqual((info["mode"], info["unlimited"], info["limits"]["products"]["limit"]), ("company", True, None))
        self.assertTrue(all(info["extras"].values()))
        self.assertEqual(self.person.client.get(f"{API}cards/{card['id']}/entitlements").status_code, 404)
        self.assertEqual(APIClient().get(f"{API}cards/{card['id']}/entitlements").status_code, 401)
        self.assertEqual(self.person.client.get(f"{API}workspaces/{ws}/entitlements").status_code, 404)

    def test_a_company_cap_can_be_set_later_in_one_place(self):
        owner = self.signup("boss@acme.test", "Boss")
        ws = self.company(owner, "Acme Ltd", plan="company")
        card = Card.objects.get(pk=self.make_card(owner, ws=ws)["id"])
        self.assertIsNone(ent.limit_for(card, "products"))
        old = dict(ent.COMPANY_LIMITS)
        ent.COMPANY_LIMITS["products"] = 2
        try:
            self.assertEqual(ent.limit_for(card, "products"), 2)
        finally:
            ent.COMPANY_LIMITS.clear()
            ent.COMPANY_LIMITS.update(old)

    def test_an_unpaid_company_has_nothing(self):
        owner = self.signup("boss@acme.test", "Boss")
        ws = self.company(owner, "Acme Ltd", plan="company")
        card = Card.objects.get(pk=self.make_card(owner, ws=ws)["id"])
        from billing.models import Subscription

        Subscription.objects.filter(workspace_id=ws).update(ends_at=timezone.now() - timedelta(days=30))
        self.assertEqual(ent.card_mode(card), "none")
        self.assertFalse(ent.card_allows(card, "products"))


class LegacyCustomerTests(ExtrasCase):
    def test_a_live_personal_or_business_plan_keeps_every_extra(self):
        self.buy(self.person, "business")
        card = self.published_card(self.person)
        row = Card.objects.get(pk=card["id"])
        self.assertEqual(ent.card_mode(row), "legacy")
        self.assertTrue(all(ent.card_allows(row, c) for c in ent.GATED_CODES))
        self.assertIsNone(ent.limit_for(row, "products"))
        for kind in ("video", "products", "gallery"):
            self.assertEqual(self.add_section(card["id"], kind).status_code, 201, kind)
        res = self.person.client.patch(f"{API}cards/{card['id']}", {"design": {"top": 3, "foot": False}}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(self.person.client.get(f"{API}workspaces/{self.person.ws}/analytics").data["full"])

    def test_the_grant_command_gives_free_extras_until_the_period_ends_and_is_idempotent(self):
        self.buy(self.person, "personal")
        card = self.published_card(self.person)
        row = Card.objects.get(pk=card["id"])
        call_command("grant_legacy_extras", verbosity=0)
        call_command("grant_legacy_extras", verbosity=0)
        self.assertEqual(CardPurchase.objects.filter(card=row).count(), 1)
        purchase = CardPurchase.objects.get(card=row)
        from billing.models import Subscription

        sub = Subscription.objects.get(workspace_id=self.person.ws)
        self.assertEqual(purchase.paid_until, sub.ends_at)
        extras = CardExtra.objects.filter(purchase=purchase)
        self.assertEqual({e.extra_id for e in extras}, set(ent.GATED_CODES))
        self.assertTrue(all(e.complimentary and e.price_minor == 0 and e.ends_at == sub.ends_at for e in extras))
        # with the plan-wide inclusion switched off, the granted rows alone carry the extras, and they end with the period
        with self.settings(LEGACY_PLANS_INCLUDE_EXTRAS=False):
            self.assertTrue(ent.card_allows(row, "video"))
            self.assertEqual(ent.limit_for(row, "products"), 5)
            self.assertGreater(ent.limit_for(row, "products"), 0)
            CardExtra.objects.filter(purchase=purchase).update(ends_at=timezone.now() - timedelta(minutes=1))
            self.assertFalse(ent.card_allows(row, "video"))
        # nothing is charged for a free grant
        from billing.models import Payment

        self.assertEqual(Payment.objects.filter(card_purchase=purchase).count(), 0)

    def test_old_plans_are_hidden_for_new_buyers_but_current_customers_can_renew(self):
        with self.settings(LEGACY_PLANS_SELLABLE=False):
            plans = {p["code"]: p for p in APIClient().get(API + "plans").data}
            self.assertEqual((plans["personal"]["legacy"], plans["personal"]["purchasable"]), (True, False))
            self.assertEqual((plans["business"]["legacy"], plans["business"]["purchasable"]), (True, False))
            self.assertTrue(plans["card"]["per_card"])
            self.assertFalse(plans["card"]["purchasable"])
            self.assertTrue(plans["company"]["purchasable"])
            res = self.person.client.post(f"{API}workspaces/{self.person.ws}/checkout", {"plan_code": "personal"}, format="json")
            self.assertEqual(res.status_code, 400)
            self.assertEqual(self.person.client.post(f"{API}workspaces/{self.person.ws}/checkout", {"plan_code": "card"}, format="json").status_code, 400)
            from billing.models import Plan
            from billing.services import activate
            from workspaces.models import Workspace

            activate(Workspace.objects.get(pk=self.person.ws), Plan.objects.get(code="personal"), 1, source="dev")
            res = self.person.client.post(f"{API}workspaces/{self.person.ws}/checkout", {"plan_code": "personal"}, format="json")
            self.assertEqual(res.status_code, 200, res.content)  # an existing customer renews
            other = self.signup("new@example.com", "New")
            self.assertEqual(other.client.post(f"{API}workspaces/{other.ws}/checkout", {"plan_code": "business"}, format="json").status_code, 400)


class CrossTenantTests(ExtrasCase):
    def test_nobody_can_use_the_extras_of_another_card_or_workspace(self):
        mine, my_id = self.bought(["products"])
        eve = self.signup("eve@example.com", "Eve")
        theirs, their_id = self.bought([], person=eve)
        # eve cannot write to my card, and her card gets nothing from my purchase
        res = eve.client.post(f"{API}cards/{my_id}/products", {"title": "A", "price": 1}, format="json")
        self.assertEqual(res.status_code, 404)
        res = eve.client.post(f"{API}cards/{their_id}/products", {"title": "A", "price": 1}, format="json")
        self.assertExtraRequired(res, "products")
        self.assertEqual(eve.client.get(f"{API}cards/{my_id}/entitlements").status_code, 404)
        self.assertEqual(Product.objects.count(), 0)

    def test_extras_of_one_card_are_not_on_the_workspaces_other_card(self):
        a, a_id = self.bought(["video"])
        b, b_id = self.bought([])
        self.assertTrue(ent.card_allows(a, "video"))
        self.assertFalse(ent.card_allows(b, "video"))
        self.assertExtraRequired(self.add_section(b_id, "video"), "video")
        self.assertEqual(self.add_section(a_id, "video").status_code, 201)
