"""The public marketplace of shops: eligibility, the switch, no private fields, search (including Arabic), sort, pages, query count,
the owner opt-in (permissions, isolation, plan gate, audit) and the staff moderation."""
import json
from datetime import timedelta

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from cards.models import Card, Product, StoreSettings
from marketplace import categories
from marketplace.models import ShopListing
from operations.models import AuditEvent
from orders.models import Order, new_number
from reviews.models import Review
from staff import flags
from staff.models import FeatureFlag, StaffAuditEvent

from .base import API, ApiTestCase
from .bo_base import BackOfficeCase
from .test_plan_features import put_on, refused

URL = API + "public/marketplace"
PRIVATE = ("email", "phone", "address", "owner", "customer", "user_id", "card_id", "workspace", "order")


def set_flag(state):
    FeatureFlag.objects.update_or_create(key="marketplace", defaults={"state": state, "rollout_percent": 100, "company_ids": []})
    flags.clear_cache()


class ShopHelpers:
    def path(self, p, card_id, ws=None):
        return f"{API}workspaces/{ws or p.ws}/cards/{card_id}/marketplace"

    def stock(self, card_id, n=3, prefix="Item", **fields):
        for i in range(n):
            Product.objects.create(card_id=card_id, title=f"{prefix} {i}", price=5 + i, order=i, **fields)

    def shop(self, email, name, products=3, category="food", city="Doha", country="QA", tagline="Fresh daily", enable=True):
        p = self.signup(email, name)
        self.buy(p, "personal")  # selling needs a paid plan
        card = self.published_card(p, name=name, company=name)
        p.card = card["id"]
        self.stock(p.card, products, prefix=name.split()[0])
        res = p.client.put(self.path(p, p.card), {"enabled": enable, "category": category, "tagline": tagline, "city": city, "country": country}, format="json")
        assert res.status_code == 200, res.content
        return p

    def names(self, **params):
        res = APIClient().get(URL, params)
        assert res.status_code == 200, res.content
        return [r["name"] for r in res.data["results"]]


class MarketplaceCase(ShopHelpers, ApiTestCase):
    def setUp(self):
        super().setUp()
        set_flag("everyone")
        self.anon = APIClient()
        self.a = self.shop("a@x.test", "Alpha Bakery", category="sweets_bakery", city="Doha")
        self.b = self.shop("b@x.test", "Beta Fashion", category="fashion", city="Lusail", tagline="Abayas and more")


class EligibilityTests(MarketplaceCase):
    def test_listed_when_everything_holds(self):
        self.assertEqual(sorted(self.names()), ["Alpha Bakery", "Beta Fashion"])

    def test_off_by_default_and_404_while_off(self):
        FeatureFlag.objects.filter(key="marketplace").delete()
        flags.clear_cache()
        self.assertFalse(flags.flag_enabled("marketplace"))
        self.assertEqual(self.anon.get(URL).status_code, 404)
        set_flag("off")
        self.assertEqual(self.anon.get(URL).status_code, 404)

    def test_owner_opt_in_is_needed(self):
        ShopListing.objects.filter(card_id=self.a.card).update(enabled=False)
        self.assertEqual(self.names(), ["Beta Fashion"])

    def test_card_must_be_published_and_not_held(self):
        Card.objects.filter(pk=self.a.card).update(status="draft")
        self.assertEqual(self.names(), ["Beta Fashion"])
        Card.objects.filter(pk=self.a.card).update(status="published", staff_hold=True)
        self.assertEqual(self.names(), ["Beta Fashion"])

    def test_needs_three_active_products_and_sold_out_ones_count(self):
        c = self.shop("c@x.test", "Gamma Gifts", products=2, category="gifts_flowers")
        self.assertNotIn("Gamma Gifts", self.names())
        Product.objects.create(card_id=c.card, title="Sold out thing", price=3, stock=0, order=9)
        self.assertIn("Gamma Gifts", self.names())
        Product.objects.filter(card_id=c.card, title="Sold out thing").update(on=False)
        self.assertNotIn("Gamma Gifts", self.names())

    def test_closed_shop_is_not_listed(self):
        StoreSettings.objects.update_or_create(card_id=self.a.card, defaults={"closed": True})
        self.assertEqual(self.names(), ["Beta Fashion"])
        StoreSettings.objects.filter(card_id=self.a.card).update(closed=False)
        self.assertIn("Alpha Bakery", self.names())

    def test_plan_must_include_the_store(self):
        c = self.shop("c@x.test", "Gamma Gifts", category="gifts_flowers")
        put_on(c.ws, ["events"])
        from marketplace import services

        services.sweep()
        self.assertNotIn("Gamma Gifts", self.names())
        put_on(c.ws, ["store"])
        services.sweep()
        self.assertIn("Gamma Gifts", self.names())

    def test_staff_hidden_and_inactive_owner_are_out(self):
        ShopListing.objects.filter(card_id=self.a.card).update(hidden_by_staff=True)
        self.assertEqual(self.names(), ["Beta Fashion"])
        from accounts.models import User

        User.objects.filter(email="b@x.test").update(is_active=False)
        self.assertEqual(self.names(), [])

    def test_checklist_says_what_is_missing(self):
        c = self.shop("c@x.test", "Gamma Gifts", products=1, category="gifts_flowers")
        res = c.client.get(self.path(c, c.card))
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data["checklist"]["three_products"])
        self.assertTrue(res.data["checklist"]["published_card"])
        self.assertTrue(res.data["checklist"]["shop_open"])
        self.assertFalse(res.data["ready"])
        self.assertFalse(res.data["listed"])


class PublicJsonTests(MarketplaceCase):
    def test_no_private_fields(self):
        Order.objects.create(number=new_number(), card_id=self.a.card, workspace_id=self.a.ws, customer_name="Secret Buyer", customer_phone="+97455512345", address="Villa 9",
                             customer_email="buyer@secret.test", items=[], subtotal=5, total=5)
        res = self.anon.get(URL, {"combos": "1"})
        text = json.dumps(res.data)
        for word in ("a@x.test", "b@x.test", "Secret Buyer", "97455512345", "Villa 9", "buyer@secret.test"):
            self.assertNotIn(word, text)
        item = res.data["results"][0]
        for key in PRIVATE:
            self.assertNotIn(key, item)
        self.assertEqual(set(item), {
            "slug", "name", "tagline", "category", "city", "country", "cover_url", "photo_url", "rating", "product_count", "sample_products",
            "open_now", "order_options", "featured", "public_url", "report_url",
        })
        self.assertEqual(item["product_count"], 3)
        self.assertEqual(len(item["sample_products"]), 3)
        self.assertEqual(set(item["sample_products"][0]), {"title", "price", "currency", "image_url"})
        self.assertEqual(res["Cache-Control"], "public, max-age=300")

    def test_facets_and_combos(self):
        res = self.anon.get(URL, {"combos": "1"})
        self.assertEqual({c["category"]: c["count"] for c in res.data["facets"]["categories"]}, {"sweets_bakery": 1, "fashion": 1})
        self.assertEqual({c["city"] for c in res.data["facets"]["cities"]}, {"Doha", "Lusail"})
        self.assertEqual({(c["category"], c["city"]) for c in res.data["facets"]["combos"]}, {("sweets_bakery", "Doha"), ("fashion", "Lusail")})

    def test_order_options_default_to_delivery_and_pickup(self):
        item = next(r for r in self.anon.get(URL).data["results"] if r["name"] == "Alpha Bakery")
        self.assertTrue(item["order_options"]["delivery"])
        StoreSettings.objects.update_or_create(card_id=self.a.card, defaults={"pickup_only": True})
        item = next(r for r in self.anon.get(URL).data["results"] if r["name"] == "Alpha Bakery")
        self.assertFalse(item["order_options"]["delivery"])
        self.assertEqual(self.names(delivery="1"), ["Beta Fashion"])


class SearchAndFilterTests(MarketplaceCase):
    def test_filters(self):
        self.assertEqual(self.names(category="fashion"), ["Beta Fashion"])
        self.assertEqual(self.names(city="doha"), ["Alpha Bakery"])
        self.assertEqual(self.names(country="QA", category="sweets_bakery"), ["Alpha Bakery"])
        self.assertEqual(self.names(category="nonsense"), [])
        self.assertEqual(self.names(open="1").__len__(), 2)

    def test_search_matches_name_tagline_and_product_titles(self):
        self.assertEqual(self.names(q="alpha"), ["Alpha Bakery"])
        self.assertEqual(self.names(q="abayas"), ["Beta Fashion"])
        Product.objects.create(card_id=self.b.card, title="Saffron cake", description="with pistachio", price=9, order=7)
        self.assertEqual(self.names(q="saffron"), ["Beta Fashion"])
        self.assertEqual(self.names(q="pistachio"), ["Beta Fashion"])
        Product.objects.filter(title="Saffron cake").update(on=False)
        self.assertEqual(self.names(q="saffron"), [])

    def test_search_in_arabic_and_with_letter_variants(self):
        c = self.shop("c@x.test", "Gamma Sweets", category="sweets_bakery", tagline="حلويات عربية")
        Product.objects.create(card_id=c.card, title="كنافة", price=12, order=8)
        self.assertEqual(self.names(q="كنافة"), ["Gamma Sweets"])
        self.assertEqual(self.names(q="عربيه"), ["Gamma Sweets"])  # ة and ه are the same letter for the search
        self.assertEqual(self.names(q="zzz"), [])

    def test_min_rating_and_sorts(self):
        for card, rating, n in ((self.a, 5, 2), (self.b, 3, 1)):
            for i in range(n):
                order = Order.objects.create(number=new_number(), card_id=card.card, workspace_id=card.ws, customer_name="x", customer_phone=f"+9745550000{i}", items=[], subtotal=1, total=1)
                Review.objects.create(order=order, card_id=card.card, workspace_id=card.ws, rating=rating)
        self.assertEqual(self.names(min_rating="4"), ["Alpha Bakery"])
        self.assertEqual(self.names(sort="rating"), ["Alpha Bakery", "Beta Fashion"])
        ShopListing.objects.filter(card_id=self.b.card).update(created_at=timezone.now() + timedelta(hours=1))
        self.assertEqual(self.names(sort="new")[0], "Beta Fashion")
        res = self.anon.get(URL, {"sort": "rating"})
        self.assertEqual(res.data["results"][0]["rating"], {"average": 5.0, "count": 2})

    def test_popular_prefers_recent_orders(self):
        ShopListing.objects.update(created_at=timezone.now() - timedelta(days=200))
        for i in range(3):
            Order.objects.create(number=new_number(), card_id=self.b.card, workspace_id=self.b.ws, customer_name="x", customer_phone=f"+9745550001{i}", items=[], subtotal=1, total=1)
        old = Order.objects.create(number=new_number(), card_id=self.a.card, workspace_id=self.a.ws, customer_name="x", customer_phone="+97455500099", items=[], subtotal=1, total=1)
        Order.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=45))
        self.assertEqual(self.names(), ["Beta Fashion", "Alpha Bakery"])
        self.assertEqual(self.names(sort="popular")[0], "Beta Fashion")

    def test_pagination(self):
        for i in range(25):
            ShopListing.objects.create(card=self._extra_card(i), workspace_id=self.a.ws, enabled=True, category="other")
        res = self.anon.get(URL)
        self.assertEqual((len(res.data["results"]), res.data["total"], res.data["has_more"]), (24, 27, True))
        res = self.anon.get(URL, {"page": 2})
        self.assertEqual((len(res.data["results"]), res.data["has_more"]), (3, False))

    def _extra_card(self, i):
        card = Card.objects.get(pk=self.a.card)
        extra = Card.objects.create(workspace=card.workspace, owner=card.owner, name=f"Extra {i:02d}", status="published", public_code=f"ZZ{i:08d}")
        self.stock(extra.pk, 3, prefix=f"E{i}")
        return extra

    def test_query_count_is_bounded(self):
        for i in range(10):
            ShopListing.objects.create(card=self._extra_card(i), workspace_id=self.a.ws, enabled=True, category="other", city="Doha")
        from django.core.cache import cache

        cache.clear()
        with CaptureQueriesContext(connection) as ctx:
            res = self.anon.get(URL, {"q": "item", "combos": "1"})
        self.assertEqual(res.status_code, 200)
        self.assertLess(len(ctx), 14, [q["sql"][:80] for q in ctx])


class OwnerTests(MarketplaceCase):
    def test_get_and_put_with_audit_on_a_company(self):
        owner = self.signup("co@x.test", "Company Owner")
        ws = self.company(owner, "Corner Shop Ltd")
        card = self.published_card(owner, ws=ws, name="Corner Shop", company="Corner Shop")
        self.stock(card["id"])
        res = owner.client.put(f"{API}workspaces/{ws}/cards/{card['id']}/marketplace", {"enabled": True, "category": "food", "tagline": "Hot and fresh", "city": "Doha", "country": "qa"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["country"], res.data["listed"], res.data["ready"]), ("QA", True, True))
        self.assertTrue(AuditEvent.objects.filter(workspace_id=ws, action="marketplace.updated").exists())
        self.assertIn("Corner Shop", self.names())
        got = owner.client.get(f"{API}workspaces/{ws}/cards/{card['id']}/marketplace")
        self.assertEqual(got.data["tagline"], "Hot and fresh")
        self.assertEqual(len(got.data["categories"]), len(categories.CATEGORIES))

    def test_validation(self):
        url = self.path(self.a, self.a.card)
        for body in ({"category": "weapons"}, {"tagline": "x" * 81}, {"city": "y" * 61}, {"country": "QAT"}, {"enabled": "yes"}):
            self.assertEqual(self.a.client.put(url, body, format="json").status_code, 400, body)
        none = self.a.client.put(url, {"category": ""}, format="json")
        self.assertEqual(none.status_code, 400)  # still enabled, so a category is needed
        self.assertEqual(self.a.client.put(url, {"enabled": False, "category": ""}, format="json").status_code, 200)

    def test_other_workspace_cannot_read_or_write(self):
        self.assertEqual(self.b.client.get(self.path(self.a, self.a.card)).status_code, 404)
        self.assertEqual(self.b.client.put(self.path(self.a, self.a.card), {"enabled": False}, format="json").status_code, 404)
        # own workspace but somebody else's card
        self.assertEqual(self.b.client.get(self.path(self.b, self.a.card)).status_code, 404)
        self.assertEqual(self.anon.get(self.path(self.a, self.a.card)).status_code, 401)

    def test_employee_cannot_use_it(self):
        owner = self.signup("co2@x.test", "Company Owner")
        ws = self.company(owner, "Beta Co")
        invite = self.invite(owner, ws, "emp@x.test")
        emp = self.join(invite)
        card = self.published_card(owner, ws=ws, name="Beta Co Shop")
        res = emp.client.get(f"{API}workspaces/{ws}/cards/{card['id']}/marketplace")
        self.assertEqual(res.status_code, 403)

    def test_plan_gate_blocks_writes_but_not_reads(self):
        put_on(self.a.ws, ["events"])
        url = self.path(self.a, self.a.card)
        refused(self, self.a.client.put(url, {"enabled": False}, format="json"), "store")
        self.assertEqual(self.a.client.get(url).status_code, 200)


class StaffMarketplaceTests(ShopHelpers, BackOfficeCase):
    def setUp(self):
        super().setUp()
        set_flag("everyone")
        self.shop_person = self.shop("s@x.test", "Sigma Shop")

    def list_url(self):
        return self.url("marketplace/listings")

    def test_read_for_every_staff_role_and_write_for_admin_only(self):
        for role in ("admin", "support", "read_only"):
            self.assertEqual(self.person(role).client.get(self.list_url()).status_code, 200, role)
        target = self.url(f"marketplace/listings/{self.shop_person.card}/hide")
        for role in ("support", "read_only"):
            self.assertEqual(self.person(role).client.post(target, {}, format="json").status_code, 403, role)
        self.assertFalse(ShopListing.objects.get(card_id=self.shop_person.card).hidden_by_staff)
        self.assertEqual(self.shop_person.client.get(self.list_url()).status_code, 404)

    def test_hide_unhide_feature_unfeature_and_audit(self):
        card = self.shop_person.card
        res = self.admin.client.post(self.url(f"marketplace/listings/{card}/hide"), {"note": "spam"}, format="json")
        self.assertEqual((res.status_code, res.data["hidden_by_staff"]), (200, True))
        self.assertNotIn("Sigma Shop", self.names())
        self.admin.client.post(self.url(f"marketplace/listings/{card}/unhide"), {}, format="json")
        self.assertIn("Sigma Shop", self.names())
        res = self.admin.client.post(self.url(f"marketplace/listings/{card}/feature"), {}, format="json")
        self.assertTrue(res.data["featured"])
        data = APIClient().get(URL).data
        self.assertEqual([f["name"] for f in data["featured"]], ["Sigma Shop"])
        self.assertTrue(data["featured"][0]["featured"])
        self.admin.client.post(self.url(f"marketplace/listings/{card}/unfeature"), {}, format="json")
        self.assertEqual(APIClient().get(URL).data["featured"], [])
        self.assertEqual(
            [a for a in self.audit_actions() if a.startswith("marketplace.")],
            ["marketplace.hidden", "marketplace.unhidden", "marketplace.featured", "marketplace.unfeatured"],
        )
        self.assertEqual(StaffAuditEvent.objects.filter(action="marketplace.hidden").first().details["note"], "spam")

    def test_list_and_search(self):
        res = self.admin.client.get(self.list_url(), {"q": "sigma"})
        self.assertEqual([r["name"] for r in res.data["results"]], ["Sigma Shop"])
        self.assertEqual(self.admin.client.get(self.list_url(), {"q": "nomatch"}).data["count"], 0)
        self.assertEqual(self.admin.client.get(self.list_url(), {"state": "hidden"}).data["count"], 0)
        self.assertEqual(self.admin.client.get(self.list_url(), {"state": "listed"}).data["count"], 1)
        self.assertEqual(self.admin.client.post(self.url("marketplace/listings/00000000-0000-4000-8000-000000000000/hide"), {}, format="json").status_code, 404)
