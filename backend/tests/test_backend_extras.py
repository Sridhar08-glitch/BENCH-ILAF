"""Weekday-by-hour heatmap, the live event feed, monthly plan prices and switching the renewal off and on."""
from datetime import datetime, timedelta, timezone as dt_tz
from types import SimpleNamespace
from unittest import mock

import stripe
from django.test import override_settings

from analytics.models import Event
from billing.models import Plan, Subscription
from cards.models import Card

from .base import API
from .ops_base import OpsTestCase


def set_time(event, moment):
    Event.objects.filter(pk=event.pk).update(created_at=moment)


class HeatmapTests(OpsTestCase):
    def test_views_land_on_the_right_weekday_and_hour(self):
        card = Card.objects.get(pk=self.add("eve@example.com", "Eve Employee").card_id)
        monday = datetime.now(dt_tz.utc).replace(hour=9, minute=0, second=0, microsecond=0)
        monday -= timedelta(days=monday.weekday())  # Monday of this week
        monday -= timedelta(days=7)  # last week, so Wednesday is in the past whatever day the test runs
        for _ in range(3):
            set_time(Event.objects.create(card=card, type="view"), monday)
        set_time(Event.objects.create(card=card, type="view"), monday + timedelta(days=2, hours=5))  # Wednesday 14:00
        set_time(Event.objects.create(card=card, type="save"), monday)  # a save is not a view
        res = self.owner.client.get(self.url("analytics"), {"days": 30})
        self.assertEqual(res.status_code, 200, res.content)
        grid = res.data["heatmap"]
        self.assertEqual((len(grid), len(grid[0])), (7, 24))
        self.assertEqual(grid[0][9], 3)
        self.assertEqual(grid[2][14], 1)
        self.assertEqual(sum(map(sum, grid)), 4)


class LiveFeedTests(OpsTestCase):
    def feed(self, **params):
        res = self.owner.client.get(self.url("analytics/live"), params)
        self.assertEqual(res.status_code, 200, res.content)
        return res.data

    def test_newest_first_and_since_only_returns_newer(self):
        card = Card.objects.get(pk=self.add("eve@example.com", "Eve Employee").card_id)
        now = datetime.now(dt_tz.utc)
        old = Event.objects.create(card=card, type="view", country="QA")
        set_time(old, now - timedelta(minutes=10))
        new = Event.objects.create(card=card, type="link_click", kind="WhatsApp", country="AE")
        set_time(new, now - timedelta(minutes=1))
        data = self.feed()
        self.assertEqual([e["type"] for e in data["events"]], ["link_click", "view"])
        self.assertEqual(data["events"][0]["kind"], "WhatsApp")
        self.assertNotIn("visitor_hash", data["events"][0])
        newer = self.feed(since=(now - timedelta(minutes=5)).isoformat())
        self.assertEqual([e["id"] for e in newer["events"]], [new.id])

    def test_limit_and_bad_since(self):
        card = Card.objects.get(pk=self.add("eve@example.com", "Eve Employee").card_id)
        for _ in range(4):
            Event.objects.create(card=card, type="view")
        self.assertEqual(len(self.feed(limit=2)["events"]), 2)
        res = self.owner.client.get(self.url("analytics/live"), {"since": "yesterday"})
        self.assertEqual(res.status_code, 400)


class PlainCompanyCase(OpsTestCase):
    """The same owner, but on the plain Company plan (not Enterprise), which is what is sold monthly or yearly."""

    def setUp(self):
        super().setUp()
        self.ws = self.company(self.owner, "Plain Co", seats=5, plan="company")


class MonthlyPlanTests(PlainCompanyCase):
    def company_plan(self):
        plan = Plan.objects.get(code="company")
        plan.monthly_price_minor = 490
        plan.save()
        return plan

    def test_plans_list_shows_monthly_price_and_saving(self):
        self.company_plan()
        from billing.views import plan_json  # the Company plan is retired: it is not in the public list, but staff still see its numbers

        row = plan_json(Plan.objects.get(code="company"))
        self.assertEqual((row["monthly_price_minor"], row["price_month_minor"]), (490, 490))
        self.assertEqual(row["yearly_saving_percent"], round(100 * (1 - 3900 / (490 * 12))))
        free = plan_json(Plan.objects.get(code="free"))
        self.assertIsNone(free["monthly_price_minor"])
        self.assertIsNone(free["yearly_saving_percent"])

    def test_monthly_checkout_makes_a_one_month_period(self):
        self.company_plan()
        Subscription.objects.filter(workspace_id=self.ws).delete()
        res = self.owner.client.post(self.url("checkout"), {"plan_code": "company", "seats": 5, "interval": "month"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        sub = Subscription.objects.get(workspace_id=self.ws)
        self.assertLess(sub.ends_at - sub.starts_at, timedelta(days=32))
        invoices = self.owner.client.get(self.url("invoices")).data
        self.assertEqual(invoices[0]["amount_minor"], 490 * 5)  # newest first

    def test_monthly_is_refused_when_the_plan_has_no_monthly_price(self):
        Plan.objects.filter(code="company").update(monthly_price_minor=None, price_month_minor=None)
        res = self.owner.client.post(self.url("checkout"), {"plan_code": "company", "seats": 5, "interval": "month"}, format="json")
        self.assertEqual(res.status_code, 400)

    @override_settings(CARDS_DEV_ACTIVATE=False, STRIPE_SECRET_KEY="sk_test_123")
    def test_stripe_session_uses_the_monthly_price_and_interval(self):
        self.company_plan()
        fake = SimpleNamespace(url="https://checkout.stripe.test/pay/cs_1")
        with mock.patch.object(stripe.checkout.Session, "create", return_value=fake) as create:
            res = self.owner.client.post(self.url("checkout"), {"plan_code": "company", "seats": 5, "interval": "month"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        line = create.call_args.kwargs["line_items"][0]["price_data"]
        self.assertEqual(line["unit_amount"], 490)
        self.assertEqual(line["recurring"], {"interval": "month"})
        self.assertEqual(create.call_args.kwargs["metadata"]["interval"], "month")


class RenewalTests(PlainCompanyCase):
    def setUp(self):
        super().setUp()
        self.sub = Subscription.objects.get(workspace_id=self.ws)

    def post(self, value, client=None):
        return (client or self.owner.client).post(self.url("subscription/renewal"), {"auto_renew": value}, format="json")

    def test_needs_true_or_false(self):
        self.assertEqual(self.owner.client.post(self.url("subscription/renewal"), {}, format="json").status_code, 400)

    def test_only_the_owner_may_change_it(self):
        admin = self.add("admin@example.com", "Ada Admin", role="admin")
        self.assertEqual(self.post(False, admin.client).status_code, 403)

    def test_paid_once_plan_cannot_be_turned_on(self):
        res = self.post(True)
        self.assertEqual(res.status_code, 409)

    @override_settings(STRIPE_SECRET_KEY="sk_test_123")
    def test_cancel_and_resume_a_stripe_renewal(self):
        Subscription.objects.filter(pk=self.sub.pk).update(stripe_subscription_id="sub_1", auto_renew=True)
        with mock.patch.object(stripe.Subscription, "modify") as modify:
            off = self.post(False)
            self.assertEqual(off.status_code, 200, off.content)
            self.assertTrue(off.data["cancel_at_period_end"])
            self.assertIsNone(off.data["renews_at"])
            modify.assert_called_with("sub_1", cancel_at_period_end=True)
            on = self.post(True)
            self.assertFalse(on.data["cancel_at_period_end"])
            self.assertIsNotNone(on.data["renews_at"])
            modify.assert_called_with("sub_1", cancel_at_period_end=False)
        from operations.models import AuditEvent

        actions = set(AuditEvent.objects.filter(workspace_id=self.ws).values_list("action", flat=True))
        self.assertLessEqual({"subscription.auto_renew_off", "subscription.auto_renew_on"}, actions)

    def test_failed_payment_blocks_turning_it_back_on(self):
        from django.utils import timezone

        Subscription.objects.filter(pk=self.sub.pk).update(stripe_subscription_id="sub_1", auto_renew=True, cancel_at_period_end=True, payment_failed_at=timezone.now())
        self.assertEqual(self.post(True).status_code, 409)
