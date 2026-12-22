"""The extras catalogue: the public list for the pay screen, the seed, and the staff Catalogue (who may read and edit it, the audit log,
the price-change rule and the report)."""
from django.core.management import call_command
from rest_framework.test import APIClient

from billing import purchases
from billing.models import Extra

from .base import API, ApiTestCase
from .bo_base import BackOfficeCase


class PublicCatalogueTests(ApiTestCase):
    def test_the_pay_screen_list_is_public_with_prices_and_limits(self):
        res = APIClient().get(API + "extras")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["base"]["code"], "card")
        by = {e["code"]: e for e in res.data["extras"]}
        self.assertEqual(set(by), {
            "video", "video_pack", "products", "products_pack", "booking", "gallery", "event", "team", "page_styles", "analytics",
            "no_footer",
        })
        self.assertEqual((by["products"]["price_minor"], by["products"]["limit_value"], by["products"]["limit_unit"]), (6000, 5, "products"))
        self.assertEqual((by["video_pack"]["kind"], by["video_pack"]["limit_value"]), ("limit_pack", 4))
        self.assertEqual(by["products"]["name_ar"], "المنتجات")
        self.assertEqual(res.data["base"]["price_minor"], 4900)
        self.assertTrue(all(e["applies_to"] == "personal" for e in res.data["extras"]))

    def test_inactive_extras_are_not_for_sale(self):
        Extra.objects.filter(code="gallery").update(active=False)
        codes = {e["code"] for e in APIClient().get(API + "extras").data["extras"]}
        self.assertNotIn("gallery", codes)

    def test_the_seed_is_idempotent_and_keeps_edited_prices(self):
        Extra.objects.filter(code="video").update(price_minor=1234)
        call_command("seed_extras", verbosity=0)
        call_command("seed_plans", verbosity=0)
        self.assertEqual(Extra.objects.count(), 12)
        self.assertEqual(Extra.objects.get(code="video").price_minor, 1234)
        call_command("seed_extras", "--reset", verbosity=0)
        self.assertEqual(Extra.objects.get(code="video").price_minor, 3000)
        self.assertEqual(purchases.card_plan().code, "card")


class StaffCatalogueTests(BackOfficeCase):
    url_extras = API + "staff/extras"

    def test_everyone_on_staff_can_read_but_only_admin_writes(self):
        for who in (self.admin, self.support, self.ro):
            res = who.client.get(self.url_extras)
            self.assertEqual(res.status_code, 200, who.role)
            self.assertEqual(len(res.data["extras"]), 12)
        body = {"code": "banner", "name_en": "Banner", "price_minor": 500, "kind": "feature"}
        self.assertEqual(self.support.client.post(self.url_extras, body, format="json").status_code, 403)
        self.assertEqual(self.ro.client.post(self.url_extras, body, format="json").status_code, 403)
        self.assertEqual(self.support.client.patch(f"{self.url_extras}/video", {"price_minor": 1}, format="json").status_code, 403)
        self.assertFalse(Extra.objects.filter(code="banner").exists())

    def test_customers_and_anonymous_cannot_use_it(self):
        self.assertEqual(APIClient().get(self.url_extras).status_code, 401)
        self.assertEqual(self.owner.client.get(self.url_extras).status_code, 404)  # staff routes do not exist for customers
        self.assertEqual(self.owner.client.post(self.url_extras, {"code": "x1", "name_en": "X", "price_minor": 1}, format="json").status_code, 404)

    def test_create_validates_and_is_audited(self):
        res = self.admin.client.post(self.url_extras, {
            "code": "banner", "name_en": "Banner", "name_ar": "لافتة", "kind": "feature", "price_minor": 500, "sort_order": 40,
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual((res.data["code"], res.data["price_minor"], res.data["currency"], res.data["applies_to"]), ("banner", 500, "QAR", "personal"))
        self.assertIn("extra.created", self.audit_actions())
        for bad in (
            {"code": "Bad Code", "name_en": "x", "price_minor": 1},
            {"code": "banner", "name_en": "dup", "price_minor": 1},
            {"code": "neg", "name_en": "x", "price_minor": -5},
            {"code": "base2", "name_en": "x", "price_minor": 1, "kind": "base"},
            {"code": "co", "name_en": "x", "price_minor": 1, "applies_to": "company"},
            {"code": "co2", "name_en": "x", "price_minor": 1, "applies_to": "both"},
            {"code": "noname", "name_en": "", "price_minor": 1},
            {"code": "cur", "name_en": "x", "price_minor": 1, "currency": "Qatari"},
        ):
            self.assertEqual(self.admin.client.post(self.url_extras, bad, format="json").status_code, 400, bad)

    def test_a_price_change_is_logged_and_says_it_applies_at_the_next_renewal(self):
        person = self.signup("pat@example.com", "Pat")
        self.buy_card(person, ["video"])
        res = self.admin.client.patch(f"{self.url_extras}/video", {"price_minor": 3500, "limit_value": 2}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["price_minor"], 3500)
        self.assertEqual(res.data["price_change"], {"from": 3000, "to": 3500, "applies": "next_renewal", "existing_buyers": 1})
        self.assertIn("extra.updated", self.audit_actions())
        event = [e for e in __import__("staff.models", fromlist=["StaffAuditEvent"]).StaffAuditEvent.objects.filter(action="extra.updated")][0]
        self.assertEqual(event.details["changes"]["price_minor"], {"from": 3000, "to": 3500})
        # not a price change: no banner
        res = self.admin.client.patch(f"{self.url_extras}/video", {"name_ar": "فيديو"}, format="json")
        self.assertIsNone(res.data["price_change"])

    def test_edit_is_validated(self):
        for bad in ({"price_minor": "5"}, {"active": "yes"}, {"applies_to": "company"}, {"kind": "feature"}, {"limit_value": -1}, {"interval": "month"}):
            self.assertEqual(self.admin.client.patch(f"{self.url_extras}/video", bad, format="json").status_code, 400, bad)
        self.assertEqual(self.admin.client.patch(f"{self.url_extras}/card", {"active": False}, format="json").status_code, 400)
        self.assertEqual(self.admin.client.patch(f"{self.url_extras}/nope", {"price_minor": 1}, format="json").status_code, 404)

    def test_an_edited_price_is_what_new_buyers_pay_and_a_new_extra_is_listed(self):
        self.admin.client.patch(f"{self.url_extras}/products", {"price_minor": 9900}, format="json")
        self.admin.client.post(self.url_extras, {"code": "banner", "name_en": "Banner", "kind": "feature", "price_minor": 500}, format="json")
        listing = {e["code"]: e for e in APIClient().get(API + "extras").data["extras"]}
        self.assertEqual(listing["products"]["price_minor"], 9900)
        self.assertEqual(listing["banner"]["price_minor"], 500)

    def test_the_report_counts_cards_and_yearly_revenue_per_extra(self):
        a = self.signup("a@example.com", "A")
        b = self.signup("b@example.com", "B")
        self.buy_card(a, ["video", "products"])
        self.buy_card(b, ["products", {"code": "products_pack", "quantity": 2}])
        res = self.ro.client.get(self.url_extras + "/report")
        self.assertEqual(res.status_code, 200)
        rows = {r["code"]: r for r in res.data["rows"]}
        self.assertEqual((rows["card"]["cards"], rows["card"]["revenue_minor"]), (2, 9800))
        self.assertEqual((rows["products"]["cards"], rows["products"]["revenue_minor"]), (2, 12000))
        self.assertEqual((rows["video"]["cards"], rows["video"]["revenue_minor"]), (1, 3000))
        self.assertEqual((rows["products_pack"]["cards"], rows["products_pack"]["revenue_minor"]), (1, 8000))
        self.assertEqual(rows["gallery"]["cards"], 0)
        self.assertEqual(res.data["total_revenue_minor"], 9800 + 12000 + 3000 + 8000)
        self.assertEqual(APIClient().get(self.url_extras + "/report").status_code, 401)


class StaffPlanEditTests(BackOfficeCase):
    def url(self, code):
        return API + f"staff/plans/{code}"

    def test_the_plan_set_is_seeded(self):
        from billing.models import Plan

        for code, month, year, active in (
            ("professional", 1900, 19000, True), ("starter", 5000, 50000, True), ("team", 3500, 35000, True),
            ("growth", 10000, None, False), ("company", 490, 3900, False),
        ):
            plan = Plan.objects.get(code=code)
            self.assertEqual((plan.price_month_minor, plan.price_year_minor, plan.active), (month, year, active), code)
        codes = {p["code"] for p in APIClient().get(API + "plans").data}
        self.assertFalse({"growth", "company", "personal", "business", "card", "free"} & codes)

    def test_admin_edits_a_plan_and_it_is_logged(self):
        from billing.models import Plan

        res = self.admin.client.patch(self.url("professional"), {"price_minor": 25000, "features": ["One line", " Two "], "max_cards": 3}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        plan = Plan.objects.get(code="professional")
        self.assertEqual((plan.price_minor, plan.features, plan.max_cards), (25000, ["One line", "Two"], 3))
        self.assertEqual(res.data["price_change"]["from"], 19000)
        self.assertEqual(plan.price_year_minor, 25000)  # the old field and the yearly price stay in step
        self.assertIn("professional", {p["code"] for p in APIClient().get(API + "plans").data})

    def test_only_admin_writes_and_bad_values_are_refused(self):
        self.assertEqual(self.support.client.patch(self.url("starter"), {"price_minor": 1}, format="json").status_code, 403)
        self.assertEqual(self.ro.client.patch(self.url("starter"), {"price_minor": 1}, format="json").status_code, 403)
        self.assertEqual(self.admin.client.patch(self.url("starter"), {"price_minor": -1}, format="json").status_code, 400)
        self.assertEqual(self.admin.client.patch(self.url("starter"), {"features": [""]}, format="json").status_code, 400)
        self.assertEqual(self.admin.client.patch(self.url("free"), {"active": False}, format="json").status_code, 400)
        self.assertEqual(self.admin.client.patch(self.url("nope"), {"name": "X"}, format="json").status_code, 404)
