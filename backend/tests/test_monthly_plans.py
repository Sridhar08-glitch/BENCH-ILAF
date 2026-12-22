"""The plan set sold today: Professional and Starter (one account, flat), Team (per seat, 5 to 50) and Enterprise (by quote), each
bought monthly or yearly through the same checkout the web uses (development activation and a mocked Stripe); extra cards;
extras on one card (Professional); the retired plans; the free plan lock; staff editing of both prices; invoices and reminders."""
from datetime import timedelta
from io import StringIO
from types import SimpleNamespace
from unittest import mock

import stripe
from django.core import mail
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from billing import entitlements as ent
from billing.features import FEATURE_KEYS, free_keys, workspace_keys
from billing.models import EnterpriseRequest, Extra, Payment, Plan, Subscription, SubscriptionExtra
from billing.plan_data import PLANS
from billing.services import activate, add_period, ensure_trial, is_live
from cards.models import Card
from staff.models import StaffAuditEvent
from workspaces.models import Workspace

from .base import API, ApiTestCase
from .bo_base import BackOfficeCase
from .test_renewal import event, invoice, post


def checkout_url(person, ws=None):
    return f"{API}workspaces/{ws or person.ws}/checkout"


def billing_url(person, path, ws=None):
    return f"{API}workspaces/{ws or person.ws}/billing/{path}"


class Helpers:
    def team_workspace(self, owner, name="Acme Ltd"):
        return owner.client.post(API + "workspaces", {"name": name}, format="json").data["id"]

    def sub(self, ws):
        return Subscription.objects.get(workspace_id=ws)

    def money(self, ws):
        return list(Payment.objects.filter(workspace_id=ws).order_by("paid_at").values_list("amount_minor", flat=True))


class PlanListTests(ApiTestCase):
    def test_only_the_sold_plans_cheapest_first(self):
        Plan.objects.filter(code__in=["personal", "business", "company", "growth", "card"]).update(active=True)
        rows = APIClient().get(API + "plans").data
        self.assertEqual([p["code"] for p in rows], ["professional", "starter", "team", "enterprise"])

    def test_the_shape_and_the_numbers(self):
        plans = {p["code"]: p for p in APIClient().get(API + "plans").data}
        pro, starter, team, ent_ = plans["professional"], plans["starter"], plans["team"], plans["enterprise"]
        self.assertEqual((pro["price_month_minor"], pro["price_year_minor"], pro["yearly_saving_percent"]), (1900, 19000, 17))
        self.assertEqual((pro["extra_card_month_minor"], pro["extra_card_year_minor"]), (1000, 10000))
        self.assertEqual((pro["per_seat"], pro["max_cards"], pro["allow_extras"], pro["included_extras"], pro["kind"]), (False, 1, True, [], "personal"))
        self.assertEqual(pro["feature_keys"], ["events", "network", "analytics_full", "integrations_basic"])
        self.assertEqual((starter["price_month_minor"], starter["price_year_minor"]), (5000, 50000))
        self.assertEqual((starter["extra_card_month_minor"], starter["extra_card_year_minor"]), (2500, 25000))
        self.assertEqual((starter["allow_extras"], starter["included_extras"], starter["max_cards"]), (False, "all", 1))
        self.assertEqual(starter["feature_keys"], ["store", "events", "network", "analytics_full"])
        self.assertEqual((team["price_month_minor"], team["price_year_minor"], team["per_seat"]), (3500, 35000, True))
        self.assertEqual((team["min_seats"], team["max_seats"], team["kind"], team["included_extras"]), (5, 50, "company", "all"))
        self.assertEqual((team["extra_card_month_minor"], team["extra_card_year_minor"], team["allow_extras"]), (None, None, False))
        self.assertEqual(team["feature_keys"], ["store", "events", "network", "analytics_full", "team", "brand", "integrations_basic"])
        self.assertEqual((ent_["by_quote"], ent_["purchasable"], ent_["price_month_minor"], ent_["price_year_minor"]), (True, False, None, None))
        self.assertEqual(ent_["feature_keys"], FEATURE_KEYS)
        for plan in (pro, starter, team):
            self.assertTrue(plan["purchasable"])
            self.assertFalse(plan["by_quote"])
            self.assertEqual(plan["intervals"], ["month", "year"])
            self.assertTrue(plan["name_ar"] and plan["features_ar"])
            self.assertFalse(any("AI" in line for line in plan["features"]))

    def test_the_seed_data_has_matching_arabic(self):
        for row in PLANS:
            self.assertTrue(row["name_ar"], row["code"])
            self.assertEqual(len(row["features_ar"]), len(row["features"]), row["code"])
            self.assertFalse(any("AI" in line for line in row["features"]), row["code"])
        retired = {r["code"]: r for r in PLANS if not r.get("active", True)}
        self.assertEqual(set(retired), {"personal", "business", "company", "growth"})
        self.assertEqual([r["sort_order"] for r in PLANS if r["code"] in ("free", "professional", "starter", "team", "enterprise")], [0, 1, 2, 3, 4])


class CheckoutTests(Helpers, ApiTestCase):
    def test_professional_and_starter_month_and_year(self):
        for code, month, year in (("professional", 1900, 19000), ("starter", 5000, 50000)):
            for interval, price, months in (("month", month, 1), ("year", year, 12)):
                person = self.signup(f"{code}-{interval}@example.com")
                before = timezone.now()
                self.buy(person, code, interval=interval)
                sub = self.sub(person.ws)
                self.assertEqual((sub.plan_id, sub.interval, sub.seats_total, sub.extra_cards), (code, interval, 1, 0))
                self.assertEqual(sub.ends_at, add_period(sub.starts_at, interval))
                self.assertLess(abs((sub.ends_at - before) - timedelta(days=30 if months == 1 else 365)), timedelta(days=2))
                pay = Payment.objects.get(workspace_id=person.ws)
                self.assertEqual((pay.amount_minor, pay.period_end, pay.seats), (price, sub.ends_at, 1))
                data = person.client.get(f"{API}workspaces/{person.ws}/subscription").data
                self.assertEqual((data["interval"], data["plan_code"], data["live"], data["cards_allowed"]), (interval, code, True, 1))

    def test_the_default_is_yearly(self):
        person = self.signup()
        self.buy(person, "starter")
        self.assertEqual((self.sub(person.ws).interval, self.money(person.ws)), ("year", [50000]))

    def test_team_month_and_year_with_seats(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        self.buy(owner, "team", ws=ws, seats=5, interval="month")
        sub = self.sub(ws)
        self.assertEqual((sub.interval, sub.seats_total, sub.ends_at), ("month", 5, add_period(sub.starts_at, "month")))
        self.assertEqual(self.money(ws), [17500])
        self.assertEqual(owner.client.get(f"{API}workspaces/{ws}/subscription").data["cards_allowed"], 5)
        # a later payment of six seats, yearly
        self.buy(owner, "team", ws=ws, seats=6, interval="year")
        sub = self.sub(ws)
        self.assertEqual((sub.interval, sub.seats_total), ("year", 6))
        self.assertEqual(self.money(ws), [17500, 210000])

    def test_team_has_five_seats_at_least_and_fifty_at_most(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        self.buy(owner, "team", ws=ws, seats=2)
        self.assertEqual(self.sub(ws).seats_total, 5)
        res = owner.client.post(checkout_url(owner, ws), {"plan_code": "team", "seats": 51}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("seats", res.data["error"]["fields"])
        self.assertIn("Enterprise", res.data["error"]["fields"]["seats"][0])
        self.assertEqual(self.sub(ws).seats_total, 5)
        self.buy(owner, "team", ws=ws, seats=50, interval="month")
        self.assertEqual((self.sub(ws).seats_total, self.money(ws)[-1]), (50, 175000))

    def test_team_cap_follows_the_plan_row(self):
        Plan.objects.filter(code="team").update(max_seats=8)
        owner = self.signup()
        ws = self.team_workspace(owner)
        self.assertEqual(owner.client.post(checkout_url(owner, ws), {"plan_code": "team", "seats": 9}, format="json").status_code, 400)
        self.buy(owner, "team", ws=ws, seats=8)

    def test_an_interval_the_plan_does_not_offer_is_refused(self):
        Plan.objects.filter(code="professional").update(price_year_minor=None)
        person = self.signup()
        res = person.client.post(checkout_url(person), {"plan_code": "professional", "interval": "year"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("interval", res.data["error"]["fields"])
        self.buy(person, "professional")  # no interval: the monthly price, the only one left
        self.assertEqual((self.sub(person.ws).interval, self.money(person.ws)), ("month", [1900]))
        Plan.objects.filter(code="starter").update(price_month_minor=None)
        other = self.signup("o@example.com")
        self.assertEqual(other.client.post(checkout_url(other), {"plan_code": "starter", "interval": "month"}, format="json").status_code, 400)

    def test_plans_are_for_their_own_kind_of_workspace(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        self.assertEqual(owner.client.post(checkout_url(owner, ws), {"plan_code": "starter"}, format="json").status_code, 400)
        self.assertEqual(owner.client.post(checkout_url(owner), {"plan_code": "team"}, format="json").status_code, 400)
        self.assertEqual(owner.client.post(checkout_url(owner, ws), {"plan_code": "enterprise"}, format="json").status_code, 400)
        self.assertEqual(owner.client.post(checkout_url(owner), {"plan_code": "free"}, format="json").status_code, 400)

    def test_extra_cards_at_checkout(self):
        for code, month, year, extra_month, extra_year in (("professional", 1900, 19000, 1000, 10000), ("starter", 5000, 50000, 2500, 25000)):
            person = self.signup(f"{code}@example.com")
            self.buy(person, code, interval="month", extra_cards=2)
            sub = self.sub(person.ws)
            self.assertEqual((sub.extra_cards, self.money(person.ws)), (2, [month + 2 * extra_month]), code)
            self.assertEqual(person.client.get(f"{API}workspaces/{person.ws}/subscription").data["cards_allowed"], 3)
            other = self.signup(f"{code}-y@example.com")
            self.buy(other, code, extra_cards=1)
            self.assertEqual(self.money(other.ws), [year + extra_year], code)

    def test_extra_cards_are_refused_where_they_are_not_sold(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        res = owner.client.post(checkout_url(owner, ws), {"plan_code": "team", "extra_cards": 1}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("extra_cards", res.data["error"]["fields"])
        person = self.signup("p@example.com")
        self.assertEqual(person.client.post(checkout_url(person), {"plan_code": "professional", "extra_cards": -1}, format="json").status_code, 400)

    def test_a_second_payment_extends_from_the_old_end(self):
        person = self.signup()
        self.buy(person, "starter", interval="month")
        first = self.sub(person.ws).ends_at
        self.buy(person, "starter", interval="month")
        self.assertEqual(self.sub(person.ws).ends_at, add_period(first, "month"))
        self.assertEqual(len(self.money(person.ws)), 2)


class CardLimitTests(Helpers, ApiTestCase):
    def refused(self, person, ws=None):
        res = person.client.post(f"{API}workspaces/{ws or person.ws}/cards", {"name": "Another"}, format="json")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "plan_limit"))

    def test_one_card_without_extra_cards(self):
        for code in ("professional", "starter"):
            person = self.signup(f"{code}@example.com")
            self.buy(person, code)
            self.make_card(person)
            self.refused(person)

    def test_bought_extra_cards_raise_the_limit_and_it_is_enforced(self):
        for code in ("professional", "starter"):
            person = self.signup(f"{code}@example.com")
            self.buy(person, code, interval="month", extra_cards=1)
            self.make_card(person)
            self.make_card(person)
            self.refused(person)

    def test_team_is_one_card_per_seat(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        self.buy(owner, "team", ws=ws, seats=5)
        self.make_card(owner, ws=ws)
        self.refused(owner, ws)  # the owner's seat holds one card


class ExtraCardsEndpointTests(Helpers, ApiTestCase):
    def test_buying_more_cards_later(self):
        person = self.signup()
        self.buy(person, "professional", interval="month")
        sub = self.sub(person.ws)
        res = person.client.post(billing_url(person, "extra-cards"), {"quantity": 2}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["extra_cards"], res.data["cards_allowed"]), (2, 3))
        sub.refresh_from_db()
        self.assertEqual(sub.extra_cards, 2)
        pay = Payment.objects.filter(workspace_id=person.ws).order_by("paid_at").last()
        # charged in full for the current period; the period itself does not move
        self.assertEqual((pay.amount_minor, pay.period_start, pay.period_end), (2000, sub.starts_at, sub.ends_at))
        self.assertTrue(pay.number.startswith("BN-"))
        for _ in range(3):
            self.make_card(person)
        res = person.client.post(f"{API}workspaces/{person.ws}/cards", {"name": "Fourth"}, format="json")
        self.assertEqual(res.status_code, 403)
        # the next renewal charges them too
        res = person.client.post(billing_url(person, "extra-cards"), {"quantity": 1}, format="json")
        self.assertEqual(res.data["extra_cards"], 3)

    def test_yearly_price_for_a_yearly_plan(self):
        person = self.signup()
        self.buy(person, "starter")
        person.client.post(billing_url(person, "extra-cards"), {"quantity": 2}, format="json")
        self.assertEqual(self.money(person.ws)[-1], 50000)

    def test_lowering_them_applies_at_the_renewal(self):
        person = self.signup()
        self.buy(person, "professional", interval="month", extra_cards=3)
        for _ in range(3):
            self.make_card(person)
        res = person.client.put(billing_url(person, "extra-cards"), {"extra_cards": 1}, format="json")
        self.assertEqual(res.status_code, 400)  # three cards are in use: delete one first
        res = person.client.put(billing_url(person, "extra-cards"), {"extra_cards": 5}, format="json")
        self.assertEqual(res.status_code, 400)
        Card.objects.filter(workspace_id=person.ws).order_by("-created_at").first().delete()
        res = person.client.put(billing_url(person, "extra-cards"), {"extra_cards": 1}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["extra_cards"], res.data["extra_cards_next"]), (3, 1))
        self.assertEqual(res.data["cards_allowed"], 4)  # what is paid for runs to the end of the period
        sub = self.sub(person.ws)
        # the renewal payment starts the new period with the lower number
        activate(Workspace.objects.get(pk=person.ws), sub.plan, 1, source="dev", amount_minor=2900)
        sub.refresh_from_db()
        self.assertEqual((sub.extra_cards, sub.extra_cards_next, sub.interval), (1, None, "month"))

    def test_only_where_extra_cards_are_sold_and_paid(self):
        person = self.signup()
        self.assertEqual(person.client.post(billing_url(person, "extra-cards"), {"quantity": 1}, format="json").status_code, 409)
        owner = self.signup("o@example.com")
        ws = self.team_workspace(owner)
        self.buy(owner, "team", ws=ws)
        res = owner.client.post(billing_url(owner, "extra-cards", ws), {"quantity": 1}, format="json")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "plan_limit"))
        self.buy(person, "professional")
        for bad in (0, -1, "2", None, True, 1.5):
            res = person.client.post(billing_url(person, "extra-cards"), {"quantity": bad}, format="json")
            self.assertEqual(res.status_code, 400, bad)

    def test_signed_out_and_strangers_are_refused(self):
        person = self.signup()
        self.buy(person, "professional")
        self.assertEqual(APIClient().post(billing_url(person, "extra-cards"), {"quantity": 1}, format="json").status_code, 401)
        other = self.signup("o@example.com")
        self.assertEqual(other.client.post(billing_url(person, "extra-cards"), {"quantity": 1}, format="json").status_code, 404)

    @override_settings(CARDS_DEV_ACTIVATE=False, STRIPE_SECRET_KEY="sk_test_123")
    def test_with_stripe_it_is_a_one_off_payment_the_webhook_applies_once(self):
        person = self.signup()
        self.buy_with_webhook(person)
        fake = SimpleNamespace(url="https://checkout.stripe.test/pay/addon")
        with mock.patch.object(stripe.checkout.Session, "create", return_value=fake) as create:
            res = person.client.post(billing_url(person, "extra-cards"), {"quantity": 2}, format="json")
        self.assertEqual((res.status_code, res.data["checkout_url"]), (200, fake.url))
        kwargs = create.call_args.kwargs
        self.assertEqual(kwargs["mode"], "payment")
        self.assertEqual(kwargs["line_items"][0]["price_data"]["unit_amount"], 2000)
        self.assertEqual(kwargs["metadata"]["addon"], "extra_cards")
        self.assertEqual(self.sub(person.ws).extra_cards, 0)  # nothing is granted before the payment
        paid = event("checkout.session.completed", {
            "id": "cs_addon_1", "object": "checkout.session", "mode": "payment", "payment_status": "paid", "amount_total": 2000,
            "currency": "qar", "metadata": {**kwargs["metadata"]},
        })
        with mock.patch.object(stripe.SubscriptionItem, "create", return_value={"id": "si_cards"}) as item, \
                mock.patch.object(stripe.Product, "create", return_value={"id": "prod_1"}):
            self.assertEqual(post(paid).status_code, 200)
            self.assertEqual(post(paid).status_code, 200)  # delivered twice
        sub = self.sub(person.ws)
        self.assertEqual((sub.extra_cards, sub.stripe_extra_cards_item_id), (2, "si_cards"))
        self.assertEqual(item.call_count, 1)
        self.assertEqual(item.call_args.kwargs["quantity"], 2)
        self.assertEqual(item.call_args.kwargs["proration_behavior"], "none")
        self.assertEqual(Payment.objects.filter(stripe_session_id="cs_addon_1").count(), 1)
        # lowering them to zero removes the Stripe line for the next invoice
        with mock.patch.object(stripe.SubscriptionItem, "delete") as delete:
            res = person.client.put(billing_url(person, "extra-cards"), {"extra_cards": 0}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(delete.call_args.args, ("si_cards",))
        sub.refresh_from_db()
        self.assertEqual((sub.extra_cards, sub.extra_cards_next, sub.stripe_extra_cards_item_id), (2, 0, ""))

    def buy_with_webhook(self, person):
        """A Professional subscription that Stripe renews (so it has a Stripe subscription id)."""
        res = post(event("checkout.session.completed", {
            "id": "cs_first", "object": "checkout.session", "mode": "subscription", "payment_status": "paid", "amount_total": 1900,
            "currency": "qar", "customer": "cus_1", "subscription": "sub_1", "invoice": "in_first",
            "metadata": {"workspace_id": person.ws, "plan_code": "professional", "seats": "1", "interval": "month", "extra_cards": "0"},
        }))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.sub(person.ws).stripe_subscription_id, "sub_1")


class ExtrasOnOneCardTests(Helpers, ApiTestCase):
    def setUp(self):
        super().setUp()
        self.person = self.signup()
        self.buy(self.person, "professional", interval="month")
        self.card = self.make_card(self.person)
        self.products = f"{API}cards/{self.card['id']}/products"

    def add(self, code="products", **extra):
        return self.person.client.post(billing_url(self.person, "extras"), {"card_id": self.card["id"], "extra_code": code, **extra}, format="json")

    def card_obj(self):
        return Card.objects.get(pk=self.card["id"])

    def test_without_the_products_extra_there_is_no_store(self):
        self.assertIn("store", Plan.objects.get(code="starter").feature_keys)
        self.assertNotIn("store", workspace_keys(Workspace.objects.get(pk=self.person.ws)))
        res = self.person.client.post(self.products, {"title": "Cake", "price": 5}, format="json")
        self.assertEqual((res.status_code, res.json()["error"]["code"]), (403, "plan_feature"))

    def test_with_the_products_extra_the_store_opens(self):
        res = self.add()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual((res.data["extra_code"], res.data["interval"], res.data["price_minor"]), ("products", "month", Extra.objects.get(code="products").price_month_minor))
        self.assertIn("store", workspace_keys(Workspace.objects.get(pk=self.person.ws)))
        res = self.person.client.post(self.products, {"title": "Cake", "price": 5}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        # the extra's limit: five products
        for i in range(4):
            self.assertEqual(self.person.client.post(self.products, {"title": f"P{i}", "price": 5}, format="json").status_code, 201)
        res = self.person.client.post(self.products, {"title": "Six", "price": 5}, format="json")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "extra_limit"))
        # events still need the plan key and are there already
        self.assertEqual(self.person.client.get(f"{API}workspaces/{self.person.ws}/subscription").data["feature_keys"].count("store"), 1)

    def test_the_payment_and_the_snapshot(self):
        self.add()
        row = SubscriptionExtra.objects.get()
        pay = Payment.objects.filter(workspace_id=self.person.ws).order_by("paid_at").last()
        sub = self.sub(self.person.ws)
        self.assertEqual((pay.amount_minor, pay.period_start, pay.period_end), (row.price_minor, sub.starts_at, sub.ends_at))
        paid = row.price_minor
        Extra.objects.filter(code="products").update(price_month_minor=9999)
        row.refresh_from_db()
        self.assertEqual(row.price_minor, paid)  # a later price change does not touch what was bought

    def test_the_card_entitlements_in_plan_mode(self):
        before = self.person.client.get(f"{API}cards/{self.card['id']}/entitlements").data
        self.assertEqual((before["mode"], before["extras"]["products"], before["plan"]["allow_extras"]), ("plan", False, True))
        codes = {x["code"] for x in before["plan"]["purchasable"]}
        self.assertIn("products", codes)
        self.assertTrue(all(x["unit_price_minor"] == x["price_month_minor"] for x in before["plan"]["purchasable"]))
        self.add()
        after = self.person.client.get(f"{API}cards/{self.card['id']}/entitlements").data
        self.assertEqual((after["extras"]["products"], after["limits"]["products"]["limit"]), (True, 5))
        self.assertEqual([b["code"] for b in after["plan"]["bought"]], ["products"])
        self.assertNotIn("products", {x["code"] for x in after["plan"]["purchasable"]})

    def test_a_limit_pack_needs_its_section(self):
        res = self.add("products_pack")
        self.assertEqual(res.status_code, 400)
        self.add()
        self.assertEqual(self.add("products_pack").status_code, 201)
        self.assertEqual(ent.limit_for(self.card_obj(), "products"), 25)

    def test_bad_requests(self):
        self.add()
        self.assertEqual(self.add().status_code, 400)  # already on this card
        self.assertEqual(self.add("nope").status_code, 400)
        self.assertEqual(self.add("card").status_code, 400)  # the base card is not an extra
        self.assertEqual(self.add("video", interval="year").status_code, 400)  # billed with the plan: same period
        self.assertEqual(self.add("video", interval="week").status_code, 400)
        other = self.signup("o@example.com")
        mine = self.make_card(other)
        res = other.client.post(billing_url(other, "extras"), {"card_id": mine["id"], "extra_code": "video"}, format="json")
        self.assertEqual(res.status_code, 409)  # no plan of its own
        self.buy(other, "professional")
        res = other.client.post(billing_url(other, "extras"), {"card_id": self.card["id"], "extra_code": "video"}, format="json")
        self.assertEqual(res.status_code, 400)  # not a card of this workspace
        self.assertEqual(self.person.client.post(billing_url(self.person, "extras"), {"extra_code": "video"}, format="json").status_code, 400)

    def test_starter_includes_everything_and_sells_nothing(self):
        starter = self.signup("s@example.com")
        self.buy(starter, "starter")
        card = self.make_card(starter)
        res = starter.client.post(billing_url(starter, "extras"), {"card_id": card["id"], "extra_code": "video"}, format="json")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "plan_limit"))
        data = starter.client.get(f"{API}cards/{card['id']}/entitlements").data
        self.assertEqual((data["mode"], data["unlimited"], data["plan"]["included"]), ("plan", True, "all"))
        self.assertTrue(all(data["extras"].values()))
        self.assertTrue(all(v["limit"] is None for v in data["limits"].values()))
        self.assertEqual(self.sub(starter.ws).plan.allow_extras, False)
        self.assertEqual(starter.client.post(f"{API}cards/{card['id']}/products", {"title": "Cake", "price": 5}, format="json").status_code, 201)

    def test_removing_an_extra_keeps_it_until_the_period_ends(self):
        self.add()
        row = SubscriptionExtra.objects.get()
        res = self.person.client.delete(billing_url(self.person, f"extras/{row.id}"))
        self.assertEqual(res.status_code, 200, res.content)
        row.refresh_from_db()
        sub = self.sub(self.person.ws)
        self.assertEqual((row.cancelled_at is not None, row.ends_at), (True, sub.ends_at))
        self.assertTrue(ent.card_allows(self.card_obj(), "products"))
        self.assertEqual(self.person.client.delete(billing_url(self.person, f"extras/{row.id}")).status_code, 200)  # again: nothing changes
        SubscriptionExtra.objects.filter(pk=row.pk).update(ends_at=timezone.now() - timedelta(minutes=1))
        self.assertFalse(ent.card_allows(self.card_obj(), "products"))
        self.assertNotIn("store", workspace_keys(Workspace.objects.get(pk=self.person.ws)))
        self.assertEqual(self.person.client.post(self.products, {"title": "Cake", "price": 5}, format="json").status_code, 403)
        other = self.signup("o@example.com")
        self.assertEqual(other.client.delete(billing_url(other, f"extras/{row.id}")).status_code, 404)

    def test_an_expired_plan_has_no_extras(self):
        self.add()
        Subscription.objects.filter(workspace_id=self.person.ws).update(ends_at=timezone.now() - timedelta(days=30))
        self.assertEqual(ent.card_mode(self.card_obj()), "none")
        self.assertNotIn("store", workspace_keys(Workspace.objects.get(pk=self.person.ws)))

    def test_options_say_what_can_be_bought(self):
        res = self.person.client.get(billing_url(self.person, "options"))
        self.assertEqual(res.status_code, 200, res.content)
        data = res.data
        self.assertEqual((data["live"], data["interval"], data["intervals"], data["plan"]["code"]), (True, "month", ["month", "year"], "professional"))
        self.assertEqual((data["extra_cards"]["offered"], data["extra_cards"]["unit_price_minor"], data["extra_cards"]["bought"]), (True, 1000, 0))
        self.assertEqual((data["cards"]["allowed"], data["cards"]["used"]), (1, 1))
        self.assertTrue(data["extras"]["allowed"])
        card = data["extras"]["cards"][0]
        self.assertEqual(card["card_id"], self.card["id"])
        self.assertIn("products", {x["code"] for x in card["purchasable"]})
        starter = self.signup("s@example.com")
        self.buy(starter, "starter")
        data = starter.client.get(billing_url(starter, "options")).data
        self.assertEqual((data["extras"]["allowed"], data["extras"]["included"], data["extra_cards"]["unit_price_minor"]), (False, "all", 25000))
        free = self.signup("f@example.com")
        self.assertEqual(free.client.get(billing_url(free, "options")).data["live"], False)

    def test_team_options(self):
        owner = self.signup("t@example.com")
        ws = self.team_workspace(owner)
        self.buy(owner, "team", ws=ws, seats=6)
        data = owner.client.get(billing_url(owner, "options", ws)).data
        self.assertEqual((data["seats"], data["extra_cards"]["offered"], data["cards"]["allowed"]), ({"per_seat": True, "min": 5, "max": 50, "current": 6}, False, 6))


class FreeAndNoPlanTests(Helpers, ApiTestCase):
    def test_free_plan_has_nothing(self):
        free = Plan.objects.get(code="free")
        self.assertEqual((free.feature_keys, free.included_extras, free.allow_extras), ([], [], False))
        self.assertEqual(free_keys(), [])

    def test_an_account_without_a_subscription_is_like_the_free_plan(self):
        person = self.signup()
        ws = Workspace.objects.get(pk=person.ws)
        self.assertEqual(workspace_keys(ws), [])
        card = self.make_card(person)
        data = person.client.get(f"{API}cards/{card['id']}/entitlements").data
        self.assertEqual((data["mode"], data["paid"], data["plan"]), ("none", False, None))
        self.assertFalse(any(data["extras"].values()))
        Plan.objects.filter(code="free").delete()
        self.assertEqual(workspace_keys(ws), [])

    def test_the_trial_has_no_extras_and_no_features(self):
        person = self.signup()
        card = self.published_card(person)
        ws = Workspace.objects.get(pk=person.ws)
        self.assertEqual(self.sub(person.ws).plan_id, "free")
        self.assertEqual(workspace_keys(ws), [])
        data = person.client.get(f"{API}cards/{card['id']}/entitlements").data
        self.assertEqual(data["mode"], "trial")
        self.assertFalse(any(data["extras"].values()))
        for path, body in (("events", {"title": "X", "starts_at": timezone.now().isoformat()}), ("webhooks", {"url": "https://x.test/h"})):
            res = person.client.post(f"{API}workspaces/{person.ws}/{path}", body, format="json")
            self.assertEqual((res.status_code, res.json()["error"]["code"]), (403, "plan_feature"))
        self.assertEqual(person.client.get(f"{API}workspaces/{person.ws}/subscription").data["feature_keys"], [])

    def test_a_person_with_only_free_workspaces_has_no_network(self):
        from billing.features import user_keys

        person = self.signup()
        from accounts.models import User

        self.assertEqual(user_keys(User.objects.get(email="alice@example.com")), [])
        self.buy(person, "professional")
        self.assertEqual(user_keys(User.objects.get(email="alice@example.com")), ["events", "network", "analytics_full", "integrations_basic"])


class PlanModeTests(Helpers, ApiTestCase):
    def test_team_and_enterprise_cards_have_everything_included(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        self.buy(owner, "team", ws=ws)
        card = self.make_card(owner, ws=ws)
        data = owner.client.get(f"{API}cards/{card['id']}/entitlements").data
        self.assertEqual((data["mode"], data["paid"], data["unlimited"], data["live"]), ("plan", True, True, True))
        self.assertTrue(all(data["extras"].values()))
        self.assertEqual(data["plan"]["code"], "team")
        # a team that stopped paying has nothing
        Subscription.objects.filter(workspace_id=ws).update(ends_at=timezone.now() - timedelta(days=30))
        self.assertEqual(owner.client.get(f"{API}cards/{card['id']}/entitlements").data["mode"], "none")

    def test_enterprise_cards(self):
        owner = self.signup()
        ws = self.company(owner, "Big Co")
        card = self.make_card(owner, ws=ws)
        data = owner.client.get(f"{API}cards/{card['id']}/entitlements").data
        self.assertEqual((data["mode"], data["unlimited"]), ("plan", True))
        self.assertEqual(workspace_keys(Workspace.objects.get(pk=ws)), FEATURE_KEYS)


class RetiredPlanTests(Helpers, ApiTestCase):
    @override_settings(LEGACY_PLANS_SELLABLE=False)
    def test_new_buyers_cannot_buy_a_retired_plan(self):
        person = self.signup()
        for code in ("personal", "business", "card", "growth"):
            res = person.client.post(checkout_url(person), {"plan_code": code}, format="json")
            self.assertEqual(res.status_code, 400, code)
        owner = self.signup("o@example.com")
        ws = self.team_workspace(owner)
        res = owner.client.post(checkout_url(owner, ws), {"plan_code": "company", "seats": 5}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertFalse(Subscription.objects.exists())

    @override_settings(LEGACY_PLANS_SELLABLE=False)
    def test_existing_subscribers_keep_working_and_can_renew(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        workspace = Workspace.objects.get(pk=ws)
        activate(workspace, Plan.objects.get(code="company"), 6, source="dev")
        self.assertTrue(is_live(workspace))
        card = self.make_card(owner, ws=ws)
        data = owner.client.get(f"{API}cards/{card['id']}/entitlements").data
        self.assertEqual((data["mode"], data["unlimited"]), ("company", True))  # today's behaviour for the old Company plan
        self.assertEqual(workspace_keys(workspace), FEATURE_KEYS)
        res = owner.client.post(checkout_url(owner, ws), {"plan_code": "company", "seats": 6}, format="json")
        self.assertEqual(res.status_code, 200, res.content)  # an existing customer renews
        self.assertEqual(len(self.money(ws)), 2)
        person = self.signup("p@example.com")
        activate(Workspace.objects.get(pk=person.ws), Plan.objects.get(code="personal"), 1, source="dev")
        pcard = self.make_card(person)
        self.assertEqual(person.client.get(f"{API}cards/{pcard['id']}/entitlements").data["mode"], "legacy")
        self.assertEqual(person.client.post(checkout_url(person), {"plan_code": "personal"}, format="json").status_code, 200)
        self.assertEqual(person.client.get(f"{API}workspaces/{person.ws}/subscription").data["interval"], "year")

    @override_settings(LEGACY_PLANS_SELLABLE=False)
    def test_buying_cards_one_by_one_is_for_existing_customers_only(self):
        person = self.signup()
        res = person.client.post(f"{API}workspaces/{person.ws}/card-purchases", {"name": "New"}, format="json")
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn("workspace", res.data["error"]["fields"])
        with override_settings(LEGACY_PLANS_SELLABLE=True):
            self.buy_card(person)
        res = person.client.post(f"{API}workspaces/{person.ws}/card-purchases", {"name": "Second"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)  # an existing per-card customer may buy another

    def test_retired_plans_are_inactive_and_never_listed(self):
        for code in ("personal", "business", "company", "growth"):
            self.assertFalse(Plan.objects.get(code=code).active, code)
        listed = {p["code"] for p in APIClient().get(API + "plans").data}
        self.assertFalse(listed & {"personal", "business", "company", "growth", "card", "free"})


class IndividualStoreTests(Helpers, ApiTestCase):
    MESSAGE = "Selling is for Home business, Company and Enterprise accounts. Change your account type in Settings."

    def setUp(self):
        super().setUp()
        self.person = self.signup("ind@example.com", account_type="individual")
        self.buy(self.person, "starter")
        self.card = self.published_card(self.person)

    def test_an_individual_cannot_add_or_change_products_or_the_store(self):
        base = f"{API}cards/{self.card['id']}/"
        res = self.person.client.post(base + "products", {"title": "Cake", "price": 5}, format="json")
        self.assertEqual((res.status_code, res.json()["error"]["code"], res.json()["error"]["message"]), (403, "store_not_for_individual", self.MESSAGE))
        for method, path in (("patch", "store-settings"), ("put", "store-settings"), ("post", "discount-codes")):
            res = getattr(self.person.client, method)(base + path, {}, format="json")
            self.assertEqual((res.status_code, res.json()["error"]["code"]), (403, "store_not_for_individual"), path)

    def test_the_message_is_in_arabic_too(self):
        res = self.person.client.post(f"{API}cards/{self.card['id']}/products", {"title": "Cake", "price": 5}, format="json", HTTP_X_LANGUAGE="ar")
        self.assertEqual(res.json()["error"]["code"], "store_not_for_individual")
        self.assertIn("البيع", res.json()["error"]["message"])

    def test_changing_the_account_type_unlocks_it_and_buyers_are_never_affected(self):
        seller = self.signup("seller@example.com")  # Home business
        self.buy(seller, "starter")
        card = self.published_card(seller)
        res = seller.client.post(f"{API}cards/{card['id']}/products", {"title": "Cake", "price": 5}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        product = res.data["id"]
        # an Individual customer buys from that shop: the public endpoints do not ask for an account type
        buyer = APIClient()
        self.assertEqual(buyer.get(f"{API}public/cards/{card['public_code']}/products").status_code, 200)
        order = buyer.post(
            f"{API}public/cards/{card['public_code']}/orders",
            {"items": [{"product_id": product, "qty": 1}], "name": "Vera", "phone": "+974 5555 1234", "email": "vera@example.com", "consent": True},
            format="json",
        )
        self.assertEqual(order.status_code, 201, order.content)
        # the seller switches to Individual: writes stop, the shop keeps selling
        seller.client.patch(API + "auth/me", {"account_type": "individual"}, format="json")
        self.assertEqual(seller.client.post(f"{API}cards/{card['id']}/products", {"title": "Tea", "price": 5}, format="json").status_code, 403)
        self.assertEqual(buyer.get(f"{API}public/cards/{card['public_code']}/products").status_code, 200)
        # and back
        self.person.client.patch(API + "auth/me", {"account_type": "home_business"}, format="json")
        res = self.person.client.post(f"{API}cards/{self.card['id']}/products", {"title": "Cake", "price": 5}, format="json")
        self.assertEqual(res.status_code, 201, res.content)

    def test_the_plan_gate_still_answers_first(self):
        free = self.signup("free@example.com", account_type="individual")
        card = self.published_card(free)
        res = free.client.post(f"{API}cards/{card['id']}/products", {"title": "Cake", "price": 5}, format="json")
        self.assertEqual(res.json()["error"]["code"], "plan_feature")


class StripeIntervalTests(Helpers, ApiTestCase):
    @override_settings(CARDS_DEV_ACTIVATE=False, STRIPE_SECRET_KEY="sk_test_123")
    def test_checkout_lines_follow_the_interval_the_seats_and_the_extra_cards(self):
        fake = SimpleNamespace(url="https://checkout.stripe.test/pay/cs_1")
        person = self.signup()
        with mock.patch.object(stripe.checkout.Session, "create", return_value=fake) as create:
            res = person.client.post(checkout_url(person), {"plan_code": "professional", "interval": "month", "extra_cards": 2}, format="json")
        self.assertEqual(res.status_code, 200)
        kwargs = create.call_args.kwargs
        plan_line, cards_line = kwargs["line_items"]
        self.assertEqual((plan_line["quantity"], plan_line["price_data"]["unit_amount"], plan_line["price_data"]["recurring"]), (1, 1900, {"interval": "month"}))
        self.assertEqual((cards_line["quantity"], cards_line["price_data"]["unit_amount"], cards_line["price_data"]["recurring"]), (2, 1000, {"interval": "month"}))
        self.assertEqual((kwargs["metadata"]["interval"], kwargs["metadata"]["extra_cards"]), ("month", "2"))
        self.assertFalse(Subscription.objects.exists())
        with mock.patch.object(stripe.checkout.Session, "create", return_value=fake) as create:
            person.client.post(checkout_url(person), {"plan_code": "starter"}, format="json")
        line = create.call_args.kwargs["line_items"][0]
        self.assertEqual((line["price_data"]["unit_amount"], line["price_data"]["recurring"], len(create.call_args.kwargs["line_items"])), (50000, {"interval": "year"}, 1))
        owner = self.signup("o@example.com")
        ws = self.team_workspace(owner)
        with mock.patch.object(stripe.checkout.Session, "create", return_value=fake) as create:
            owner.client.post(checkout_url(owner, ws), {"plan_code": "team", "seats": 7, "interval": "month"}, format="json")
        item = create.call_args.kwargs["line_items"][0]
        self.assertEqual((item["quantity"], item["price_data"]["unit_amount"], item["price_data"]["recurring"]), (7, 3500, {"interval": "month"}))

    def test_webhook_first_payment_and_renewal_of_a_monthly_team(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        res = post(event("checkout.session.completed", {
            "id": "cs_team", "object": "checkout.session", "mode": "subscription", "payment_status": "paid", "amount_total": 21000,
            "currency": "qar", "customer": "cus_t", "subscription": "sub_t", "invoice": "in_t1",
            "metadata": {"workspace_id": ws, "plan_code": "team", "seats": "6", "interval": "month", "extra_cards": "0"},
        }))
        self.assertEqual(res.status_code, 200)
        sub = self.sub(ws)
        self.assertEqual((sub.plan_id, sub.interval, sub.seats_total, sub.auto_renew), ("team", "month", 6, True))
        self.assertLess(sub.ends_at - timezone.now(), timedelta(days=32))
        start = sub.ends_at
        res = post(invoice(sub="sub_t", cust="cus_t", iid="in_t2", amount=21000, start=start, end=add_period(start, "month")))
        self.assertEqual(res.status_code, 200)
        sub.refresh_from_db()
        self.assertLess(abs(sub.ends_at - add_period(start, "month")), timedelta(seconds=2))
        self.assertEqual((sub.interval, sub.seats_total, self.money(ws)), ("month", 6, [21000, 21000]))

    def test_webhook_first_payment_and_renewal_of_a_yearly_starter(self):
        person = self.signup()
        res = post(event("checkout.session.completed", {
            "id": "cs_st", "object": "checkout.session", "mode": "subscription", "payment_status": "paid", "amount_total": 50000,
            "currency": "qar", "customer": "cus_s", "subscription": "sub_s", "invoice": "in_s1",
            "metadata": {"workspace_id": person.ws, "plan_code": "starter", "seats": "1", "interval": "year"},
        }))
        self.assertEqual(res.status_code, 200)
        sub = self.sub(person.ws)
        self.assertEqual((sub.interval, sub.extra_cards), ("year", 0))
        self.assertGreater(sub.ends_at - timezone.now(), timedelta(days=360))
        start = sub.ends_at
        post(invoice(sub="sub_s", cust="cus_s", iid="in_s2", amount=50000, start=start, end=add_period(start, "year")))
        sub.refresh_from_db()
        self.assertEqual((sub.interval, self.money(person.ws)), ("year", [50000, 50000]))
        self.assertGreater(sub.ends_at - start, timedelta(days=360))

    def test_the_first_invoice_alone_carries_the_interval_and_extra_cards(self):
        person = self.signup()
        start = timezone.now()
        res = post(invoice(
            sub="sub_p", cust="cus_p", iid="in_p1", amount=3900, start=start, end=add_period(start, "month"), reason="subscription_create",
            metadata={"workspace_id": person.ws, "plan_code": "professional", "seats": "1", "interval": "month", "extra_cards": "2"},
        ))
        self.assertEqual(res.status_code, 200)
        sub = self.sub(person.ws)
        self.assertEqual((sub.plan_id, sub.interval, sub.extra_cards), ("professional", "month", 2))


class EnterpriseIntervalTests(Helpers, ApiTestCase):
    def quote(self, ws, **data):
        from billing import enterprise

        owner_req = EnterpriseRequest.objects.get(workspace_id=ws)
        return enterprise.quote_request(owner_req, SimpleNamespace(email="staff@ilaf.test"), {"seats": 12, "price_per_seat_minor": 4000, **data})

    def test_a_monthly_quote_is_accepted_and_paid_monthly(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        self.buy(owner, "team", ws=ws, seats=5)
        res = owner.client.post(f"{API}workspaces/{ws}/enterprise-request", {"seats_wanted": 12, "message": "Hi"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        quoted = self.quote(ws, interval="month")
        self.assertEqual((quoted.interval, quoted.quoted_total_minor), ("month", 48000))
        self.assertIn("per month", mail.outbox[-1].body)
        res = owner.client.post(f"{API}workspaces/{ws}/enterprise-request/accept")
        self.assertEqual(res.status_code, 200, res.content)
        sub = self.sub(ws)
        self.assertEqual((sub.plan_id, sub.seats_total, sub.interval), ("enterprise", 12, "month"))
        self.assertEqual(sub.ends_at, add_period(sub.starts_at, "month"))
        self.assertEqual(self.money(ws)[-1], 48000)
        self.assertEqual(workspace_keys(Workspace.objects.get(pk=ws)), FEATURE_KEYS)

    def test_the_default_quote_is_yearly_and_the_interval_is_checked(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        owner.client.post(f"{API}workspaces/{ws}/enterprise-request", {"seats_wanted": 12, "message": "Hi"}, format="json")
        from ilaf.errors import ApiError

        with self.assertRaises(ApiError):
            self.quote(ws, interval="week")
        self.assertEqual(self.quote(ws).interval, "year")
        self.assertIn("per year", mail.outbox[-1].body)
        res = owner.client.post(f"{API}workspaces/{ws}/enterprise-request/accept")
        self.assertEqual(res.status_code, 200)
        sub = self.sub(ws)
        self.assertEqual((sub.interval, self.money(ws)[-1]), ("year", 48000))
        self.assertEqual(sub.ends_at, add_period(sub.starts_at, "year"))

    @override_settings(CARDS_DEV_ACTIVATE=False, STRIPE_SECRET_KEY="sk_test_123")
    def test_a_monthly_quote_goes_to_stripe_monthly(self):
        owner = self.signup()
        ws = self.team_workspace(owner)
        owner.client.post(f"{API}workspaces/{ws}/enterprise-request", {"seats_wanted": 12, "message": "Hi"}, format="json")
        self.quote(ws, interval="month")
        fake = SimpleNamespace(url="https://checkout.stripe.test/pay/ent")
        with mock.patch.object(stripe.checkout.Session, "create", return_value=fake) as create:
            res = owner.client.post(f"{API}workspaces/{ws}/enterprise-request/accept")
        self.assertEqual(res.status_code, 200, res.content)
        line = create.call_args.kwargs["line_items"][0]
        self.assertEqual((line["quantity"], line["price_data"]["unit_amount"], line["price_data"]["recurring"]), (12, 4000, {"interval": "month"}))
        self.assertEqual(create.call_args.kwargs["metadata"]["interval"], "month")


class InvoicesAndRemindersTests(Helpers, ApiTestCase):
    def test_invoices_for_both_intervals(self):
        for code, interval, price in (("starter", "year", 50000), ("starter", "month", 5000)):
            person = self.signup(f"{code}{interval}@example.com")
            self.buy(person, code, interval=interval)
            pay = Payment.objects.get(workspace_id=person.ws)
            self.assertEqual(pay.amount_minor, price)
            self.assertRegex(pay.number, r"^BN-\d{4}-\d{6}$")
            res = person.client.get(f"{API}workspaces/{person.ws}/invoices/{pay.id}/document")
            self.assertEqual(res.status_code, 200)
            self.assertIn(pay.number, res.content.decode())
            listed = person.client.get(f"{API}workspaces/{person.ws}/invoices").data
            self.assertEqual([r["amount_minor"] for r in listed], [price])

    def test_vat_is_part_of_the_price(self):
        with self.settings(INVOICE_VAT_RATE=5):
            person = self.signup()
            self.buy(person, "professional", interval="month")
            pay = Payment.objects.get(workspace_id=person.ws)
            self.assertEqual((pay.vat_rate_bp, pay.vat_minor), (500, 90))  # 1900 * 5 / 105

    def test_reminders_for_a_yearly_starter_and_an_auto_renewing_monthly_team(self):
        person = self.signup()
        self.buy(person, "starter")
        Subscription.objects.filter(workspace_id=person.ws).update(ends_at=timezone.now() + timedelta(days=6))
        owner = self.signup("o@example.com")
        ws = self.team_workspace(owner)
        self.buy(owner, "team", ws=ws, interval="month")
        Subscription.objects.filter(workspace_id=ws).update(
            ends_at=timezone.now() + timedelta(days=6), auto_renew=True, stripe_subscription_id="sub_x",
        )
        mail.outbox.clear()
        call_command("send_renewal_reminders", stdout=StringIO())
        by_to = {m.to[0]: m for m in mail.outbox}
        self.assertIn("ends", by_to[person.email].subject)  # a plan that is not renewed by itself: "ends in 7 days"
        self.assertIn("renews", by_to["o@example.com"].subject)
        self.assertIn("another month", by_to["o@example.com"].body)
        call_command("send_renewal_reminders", stdout=StringIO())
        self.assertEqual(len(mail.outbox), 2)  # each reminder is sent once

    def test_referral_reward_works_with_the_new_plans(self):
        from accounts import referrals

        referrer = self.signup("ref@example.com")
        self.buy(referrer, "starter")
        from accounts.models import User

        code = referrals.ensure_code(User.objects.get(email="ref@example.com"))
        res = self.client_for().post(API + "auth/register", {"email": "friend@example.com", "password": self.password, "full_name": "Fay", "ref": code}, format="json")
        self.assertEqual(res.status_code, 201)
        friend = self.signup_login("friend@example.com")
        before = self.sub(referrer.ws).ends_at
        self.buy(friend, "professional", interval="month")
        self.assertGreater(self.sub(referrer.ws).ends_at, before)

    def signup_login(self, email):
        res = APIClient().post(API + "auth/login", {"email": email, "password": self.password}, format="json")
        client = self.client_for(res.data["access"])
        ws = next(w for w in client.get(API + "me/workspaces").data if w["kind"] == "personal")
        return SimpleNamespace(client=client, ws=ws["id"], email=email)


class StaffEditingTests(BackOfficeCase):
    def plan_url(self, code):
        return API + f"staff/plans/{code}"

    def test_both_prices_of_a_plan_are_editable_and_audited(self):
        res = self.admin.client.patch(self.plan_url("professional"), {"price_month_minor": 2000, "price_year_minor": 20000}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        plan = Plan.objects.get(code="professional")
        self.assertEqual((plan.price_month_minor, plan.price_year_minor, plan.price_minor, plan.monthly_price_minor), (2000, 20000, 20000, 2000))
        self.assertEqual((res.data["price_month_minor"], res.data["price_year_minor"]), (2000, 20000))
        self.assertEqual(res.data["price_changes"]["price_month_minor"], {"from": 1900, "to": 2000})
        self.assertEqual(res.data["price_changes"]["price_year_minor"], {"from": 19000, "to": 20000})
        audit = StaffAuditEvent.objects.filter(action="plan.updated").latest("created_at")
        changes = audit.details["changes"]
        self.assertEqual(changes["price_month_minor"], {"from": 1900, "to": 2000})
        self.assertEqual(changes["price_year_minor"], {"from": 19000, "to": 20000})
        # the checkout charges the new prices
        person = self.signup("buyer@example.com")
        self.buy(person, "professional", interval="month")
        self.assertEqual(self.money_of(person.ws), [2000])

    def money_of(self, ws):
        return list(Payment.objects.filter(workspace_id=ws).values_list("amount_minor", flat=True))

    def test_extra_card_prices_seats_and_included_extras(self):
        res = self.admin.client.patch(self.plan_url("starter"), {
            "extra_card_month_minor": 3000, "extra_card_year_minor": 30000, "included_extras": ["video", "gallery"], "allow_extras": True,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        plan = Plan.objects.get(code="starter")
        self.assertEqual((plan.extra_card_month_minor, plan.extra_card_year_minor, plan.included_extras, plan.allow_extras), (3000, 30000, ["video", "gallery"], True))
        self.assertEqual(self.admin.client.patch(self.plan_url("starter"), {"included_extras": "all", "allow_extras": False}, format="json").status_code, 200)
        self.assertEqual(Plan.objects.get(code="starter").included_extras, "all")
        res = self.admin.client.patch(self.plan_url("team"), {"max_seats": 60}, format="json")
        self.assertEqual((res.status_code, res.data["max_seats"]), (200, 60))
        self.assertEqual(self.admin.client.patch(self.plan_url("team"), {"max_seats": None}, format="json").data["max_seats"], None)
        audit = StaffAuditEvent.objects.filter(action="plan.updated").latest("created_at")
        self.assertEqual(audit.details["changes"]["max_seats"], {"from": 60, "to": None})

    def test_bad_values_are_refused(self):
        for body in (
            {"price_month_minor": -1}, {"price_year_minor": 1.5}, {"price_month_minor": "5"}, {"price_year_minor": True},
            {"max_seats": 3},  # below the fewest seats (5)
            {"max_seats": 0}, {"included_extras": ["nope"]}, {"included_extras": ["video", "video"]}, {"included_extras": "some"},
            {"included_extras": ["card"]},  # the base card is not an extra
            {"allow_extras": "yes"},
            {"extra_card_month_minor": 100},  # Team is per seat: no extra cards
        ):
            res = self.admin.client.patch(self.plan_url("team"), body, format="json")
            self.assertEqual(res.status_code, 400, body)
        res = self.admin.client.patch(self.plan_url("professional"), {"price_year_minor": None, "interval": "year"}, format="json")
        self.assertEqual(res.status_code, 400)  # the default period must be one it is sold for
        res = self.admin.client.patch(self.plan_url("professional"), {"price_year_minor": None}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual((Plan.objects.get(code="professional").interval, Plan.objects.get(code="professional").intervals()), ("month", ["month"]))
        res = self.admin.client.patch(self.plan_url("professional"), {"price_year_minor": None, "price_month_minor": None, "active": True}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.support.client.patch(self.plan_url("starter"), {"price_month_minor": 1}, format="json").status_code, 403)

    def test_the_old_price_fields_keep_the_new_ones_in_step(self):
        res = self.admin.client.patch(self.plan_url("starter"), {"price_minor": 60000}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Plan.objects.get(code="starter").price_year_minor, 60000)
        res = self.admin.client.patch(self.plan_url("starter"), {"monthly_price_minor": 6000}, format="json")
        self.assertEqual(Plan.objects.get(code="starter").price_month_minor, 6000)

    def test_the_billing_list_shows_the_new_fields(self):
        rows = {p["code"]: p for p in self.admin.client.get(self.url("billing")).data["plans"]}
        self.assertEqual({"team", "professional", "starter", "enterprise", "personal", "company"} - set(rows), set())
        for key in ("price_month_minor", "price_year_minor", "extra_card_month_minor", "extra_card_year_minor", "max_seats", "included_extras", "allow_extras"):
            self.assertIn(key, rows["team"])
        self.assertFalse(rows["company"]["active"])
        self.assertTrue(rows["company"]["legacy"])
        self.assertEqual((rows["team"]["max_seats"], rows["starter"]["included_extras"]), (50, "all"))

    def test_both_prices_of_an_extra_are_editable_and_audited(self):
        res = self.admin.client.patch(self.url("extras/video"), {"price_month_minor": 400, "price_year_minor": 4000}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        extra = Extra.objects.get(code="video")
        self.assertEqual((extra.price_month_minor, extra.price_year_minor, extra.price_minor), (400, 4000, 4000))
        self.assertEqual((res.data["price_month_minor"], res.data["price_year_minor"]), (400, 4000))
        audit = StaffAuditEvent.objects.filter(action="extra.updated").latest("created_at")
        self.assertEqual(audit.details["changes"]["price_month_minor"]["to"], 400)
        self.assertEqual(audit.details["changes"]["price_year_minor"], {"from": 3000, "to": 4000})
        # the old field still sets the yearly price
        res = self.admin.client.patch(self.url("extras/video"), {"price_minor": 3500}, format="json")
        self.assertEqual(Extra.objects.get(code="video").price_year_minor, 3500)
        # a new extra
        res = self.admin.client.post(self.url("extras"), {"code": "pdf_menu", "name_en": "PDF menu", "price_year_minor": 1200, "price_month_minor": 150}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual((res.data["price_minor"], res.data["price_year_minor"], res.data["price_month_minor"]), (1200, 1200, 150))
        for bad in ({"price_month_minor": -5}, {"price_year_minor": "x"}):
            self.assertEqual(self.admin.client.patch(self.url("extras/video"), bad, format="json").status_code, 400)
        self.assertEqual(self.admin.client.patch(self.url("extras/video"), {"price_month_minor": None}, format="json").status_code, 200)

    def test_the_price_a_card_pays_is_the_extras_monthly_price(self):
        self.admin.client.patch(self.url("extras/products"), {"price_month_minor": 700}, format="json")
        person = self.signup("pro@example.com")
        self.buy(person, "professional", interval="month")
        card = self.make_card(person)
        res = person.client.post(billing_url(person, "extras"), {"card_id": card["id"], "extra_code": "products"}, format="json")
        self.assertEqual((res.status_code, res.data["price_minor"]), (201, 700))
        self.assertEqual(self.admin.client.patch(self.url("extras/video"), {"price_month_minor": None}, format="json").status_code, 200)
        res = person.client.post(billing_url(person, "extras"), {"card_id": card["id"], "extra_code": "video"}, format="json")
        self.assertEqual(res.status_code, 400)  # not sold monthly any more


class DataMigrationTests(ApiTestCase):
    def test_the_data_migration_fills_old_rows_and_applies_the_decisions(self):
        from importlib import import_module

        from django.apps import apps

        migration = import_module("billing.migrations.0013_plan_set_and_prices")
        # an old database: yearly company plan with a monthly price, an old monthly Growth, a free plan, old extras, old subscriptions
        Plan.objects.filter(code__in=["company", "growth", "starter", "professional", "free", "team"]).delete()
        company = Plan.objects.create(code="company", name="Company", kind="company", interval="year", price_minor=3900, monthly_price_minor=490,
                                      per_seat=True, min_seats=5, active=True, sort_order=2)
        Plan.objects.create(code="growth", name="Growth", kind="company", interval="month", price_minor=10000, active=False, per_seat=True)
        Plan.objects.create(code="professional", name="Professional", kind="company", interval="month", price_minor=1900, per_seat=True, active=False)
        Plan.objects.create(code="starter", name="Starter", kind="personal", interval="month", price_minor=5000, max_cards=5, active=False)
        free = Plan.objects.create(code="free", name="Free", kind="personal", interval="month", price_minor=0)
        Extra.objects.filter(code="video").update(price_minor=3000, price_month_minor=None, price_year_minor=None)
        owner = self.signup()
        ws = owner.client.post(API + "workspaces", {"name": "Old Co"}, format="json").data["id"]
        now = timezone.now()
        Subscription.objects.create(workspace_id=ws, plan=company, status="active", seats_total=5, starts_at=now - timedelta(days=10), ends_at=now + timedelta(days=355))
        Subscription.objects.create(workspace_id=owner.ws, plan=free, status="active", seats_total=1, starts_at=now, ends_at=now + timedelta(days=7))
        migration.forwards(apps, None)
        company.refresh_from_db()
        self.assertEqual((company.price_year_minor, company.price_month_minor, company.active, company.sort_order), (3900, 490, False, 12))
        growth = Plan.objects.get(code="growth")
        self.assertEqual((growth.price_month_minor, growth.price_year_minor, growth.active), (10000, None, False))
        pro = Plan.objects.get(code="professional")
        self.assertEqual((pro.kind, pro.per_seat, pro.price_month_minor, pro.price_year_minor, pro.allow_extras, pro.included_extras, pro.active), ("personal", False, 1900, 19000, True, [], True))
        starter = Plan.objects.get(code="starter")
        self.assertEqual((starter.max_cards, starter.price_month_minor, starter.price_year_minor, starter.included_extras, starter.active), (1, 5000, 50000, "all", True))
        team = Plan.objects.get(code="team")
        self.assertEqual((team.min_seats, team.max_seats, team.per_seat, team.price_month_minor), (5, 50, True, 3500))
        free.refresh_from_db()
        self.assertEqual((free.feature_keys, free.price_month_minor, free.price_year_minor), ([], None, None))
        enterprise = Plan.objects.get(code="enterprise")
        self.assertEqual((enterprise.feature_keys, enterprise.included_extras, enterprise.price_month_minor), (FEATURE_KEYS, "all", None))
        self.assertEqual(Subscription.objects.get(workspace_id=ws).interval, "year")
        self.assertEqual(Subscription.objects.get(workspace_id=owner.ws).interval, "month")
        video = Extra.objects.get(code="video")
        self.assertEqual((video.price_year_minor, video.price_month_minor), (3000, 300))
        # nothing was deleted: the old customer still has a live plan
        self.assertTrue(is_live(Workspace.objects.get(pk=ws)))
