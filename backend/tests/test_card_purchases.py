"""Buying a card on its own: the quote, the purchase (development shortcut and Stripe, mocked), the webhook, price snapshots,
renewal, adding and removing an extra, invoices per card, and who may do what."""
import json
from datetime import timedelta
from types import SimpleNamespace
from unittest import mock

from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from billing import purchase_checkout, purchases
from billing.models import CardExtra, CardPurchase, Extra, Payment, Subscription
from cards.models import Card

from .base import API, ApiTestCase
from .test_billing import signed

STRIPE = override_settings(CARDS_DEV_ACTIVATE=False, STRIPE_SECRET_KEY="sk_test_x", DEBUG=False)


def card_session(purchase, session_id="cs_card_1", amount=4900, invoice="in_1", subscription="sub_1"):
    return {
        "id": "evt_c1", "object": "event", "type": "checkout.session.completed",
        "data": {"object": {
            "id": session_id, "object": "checkout.session", "payment_status": "paid", "mode": "subscription", "amount_total": amount,
            "currency": "qar", "invoice": invoice, "subscription": subscription, "customer": "cus_1",
            "metadata": {"workspace_id": str(purchase.workspace_id), "card_purchase_id": str(purchase.id), "kind": "card_purchase"},
        }},
    }


def invoice_event(purchase, invoice_id="in_2", reason="subscription_cycle", amount=4900, start=None, end=None, sub="sub_1", kind="invoice.paid"):
    start = start or timezone.now()
    end = end or start + timedelta(days=365)
    return {
        "id": "evt_i", "object": "event", "type": kind,
        "data": {"object": {
            "id": invoice_id, "object": "invoice", "subscription": sub, "customer": "cus_1", "billing_reason": reason, "amount_paid": amount,
            "currency": "qar", "lines": {"data": [{"period": {"start": int(start.timestamp()), "end": int(end.timestamp())}}]},
            "subscription_details": {"metadata": {"workspace_id": str(purchase.workspace_id), "card_purchase_id": str(purchase.id)}},
        }},
    }


class PurchaseCase(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.person = self.signup("pat@example.com", "Pat Personal")
        self.base = f"{API}workspaces/{self.person.ws}/card-purchases"

    def post_hook(self, event):
        payload, sig = signed(event)
        return APIClient().post(API + "stripe/webhook", data=payload, content_type="application/json", HTTP_STRIPE_SIGNATURE=sig)


class QuoteTests(PurchaseCase):
    def test_quote_adds_the_base_and_every_extra_without_saving(self):
        res = self.person.client.post(self.base + "/quote", {"extras": ["video", {"code": "products"}, {"code": "products_pack", "quantity": 2}]}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual([l["code"] for l in res.data["lines"]], ["card", "video", "products", "products_pack"])
        self.assertEqual(res.data["total_minor"], 4900 + 3000 + 6000 + 2 * 4000)
        self.assertEqual((res.data["currency"], res.data["interval"]), ("QAR", "year"))
        self.assertFalse(CardPurchase.objects.exists())

    def test_quote_refuses_what_is_not_for_sale(self):
        Extra.objects.filter(code="gallery").update(active=False)
        for extras in (["nope"], ["gallery"], ["card"], ["video", "video"], [{"code": "video", "quantity": 2}], ["video_pack"], "video", [5]):
            res = self.person.client.post(self.base + "/quote", {"extras": extras}, format="json")
            self.assertEqual(res.status_code, 400, extras)

    def test_a_company_has_nothing_to_buy(self):
        ws = self.company(self.person, "Acme Ltd")
        for path in ("quote", ""):
            res = self.person.client.post(f"{API}workspaces/{ws}/card-purchases{'/' + path if path else ''}", {"extras": []}, format="json")
            self.assertEqual(res.status_code, 400, path)
            self.assertIn("workspace", res.data["error"]["fields"])

    def test_a_stranger_and_anonymous_are_refused(self):
        other = self.signup("eve@example.com", "Eve")
        self.assertEqual(other.client.post(self.base + "/quote", {"extras": []}, format="json").status_code, 404)
        self.assertEqual(other.client.get(self.base).status_code, 404)
        self.assertEqual(APIClient().post(self.base + "/quote", {"extras": []}, format="json").status_code, 401)


class DevPurchaseTests(PurchaseCase):
    def test_buying_a_new_card_with_extras_creates_the_card_and_pays_at_once(self):
        data = self.buy_card(self.person, ["video", "gallery"], name="Pat")
        self.assertTrue(data["created_card"])
        purchase = data["purchase"]
        self.assertEqual((purchase["status"], purchase["live"], purchase["total_minor"]), ("active", True, 4900 + 3000 + 2000))
        self.assertEqual([e["code"] for e in purchase["extras"]], ["video", "gallery"])
        self.assertTrue(all(e["live"] and not e["pending"] for e in purchase["extras"]))
        self.assertEqual(data["checkout_url"], f"https://web.test/app/billing?paid=1&card={data['card_id']}")
        card = Card.objects.get(pk=data["card_id"])
        self.assertEqual((card.name, card.status, card.workspace_id.hex, card.owner_id is not None), ("Pat", "draft", self.person.ws.replace("-", ""), True))
        paid_until = timezone.datetime.fromisoformat(purchase["paid_until"].replace("Z", "+00:00"))
        self.assertGreater((paid_until - timezone.now()).days, 360)
        # the invoice
        self.assertEqual(len(purchase["invoices"]), 1)
        self.assertEqual((purchase["invoices"][0]["amount_minor"], purchase["invoices"][0]["card_id"]), (9900, data["card_id"]))
        invoices = self.person.client.get(f"{API}workspaces/{self.person.ws}/invoices").data
        self.assertEqual(invoices[0]["card_id"], data["card_id"])
        self.assertEqual(self.person.client.get(f"{API}workspaces/{self.person.ws}/invoices", {"card_id": data["card_id"]}).data[0]["number"], invoices[0]["number"])
        self.assertEqual(self.person.client.get(f"{API}workspaces/{self.person.ws}/invoices", {"card_id": "00000000-0000-0000-0000-000000000000"}).data, [])
        # the workspace follows: a plan row, live
        sub = Subscription.objects.get(workspace_id=self.person.ws)
        self.assertEqual(sub.plan_id, "card")

    def test_a_published_card_goes_live_with_its_purchase_and_each_card_has_its_own_date(self):
        first = self.buy_card(self.person, [])
        second = self.buy_card(self.person, ["video"])
        for data in (first, second):
            res = self.person.client.post(f"{API}cards/{data['card_id']}/publish")
            self.assertEqual(res.status_code, 200, res.content)
        a = CardPurchase.objects.get(card_id=first["card_id"])
        CardPurchase.objects.filter(pk=a.pk).update(paid_until=timezone.now() - timedelta(days=30))  # this card lapses
        page_a = APIClient().get(f"{API}public/cards/{Card.objects.get(pk=first['card_id']).public_code}")
        page_b = APIClient().get(f"{API}public/cards/{Card.objects.get(pk=second['card_id']).public_code}")
        self.assertEqual(page_a.data["state"], "paused")
        self.assertEqual(page_b.data["state"], "live")

    def test_buying_an_existing_draft_does_not_create_another_card(self):
        card = self.make_card(self.person)
        data = self.buy_card(self.person, ["booking"], card_id=card["id"])
        self.assertFalse(data["created_card"])
        self.assertEqual(Card.objects.filter(workspace_id=self.person.ws).count(), 1)
        self.assertEqual(data["card_id"], card["id"])

    def test_buying_twice_is_refused_and_nothing_is_charged_twice(self):
        data = self.buy_card(self.person, [])
        res = self.person.client.post(self.base, {"card_id": data["card_id"], "extras": []}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Payment.objects.count(), 1)

    def test_somebody_elses_card_cannot_be_bought_into(self):
        other = self.signup("eve@example.com", "Eve")
        theirs = self.make_card(other)
        res = self.person.client.post(self.base, {"card_id": theirs["id"], "extras": []}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertFalse(CardPurchase.objects.exists())

    def test_the_card_limit_of_the_free_first_card_is_unchanged_and_bought_cards_do_not_count(self):
        self.make_card(self.person)
        self.assertEqual(self.person.client.post(f"{API}workspaces/{self.person.ws}/cards", {"name": "Two"}, format="json").status_code, 403)
        self.buy_card(self.person, [])
        self.buy_card(self.person, [])
        self.assertEqual(Card.objects.filter(workspace_id=self.person.ws).count(), 3)
        self.assertEqual(self.person.client.post(f"{API}workspaces/{self.person.ws}/cards", {"name": "Two"}, format="json").status_code, 403)

    @override_settings(CARDS_DEV_ACTIVATE=False, STRIPE_SECRET_KEY="", DEBUG=False)
    def test_without_stripe_keys_and_outside_development_nothing_can_be_bought(self):
        res = self.person.client.post(self.base, {"extras": []}, format="json")
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.data["error"]["code"], "payments_unavailable")
        self.assertFalse(Card.objects.exists())


class SnapshotAndRenewalTests(PurchaseCase):
    def test_a_price_change_reaches_an_existing_buyer_only_at_the_next_renewal(self):
        data = self.buy_card(self.person, ["video"])
        card_id = data["card_id"]
        Extra.objects.filter(code="video").update(price_minor=4000)
        Extra.objects.filter(code="card").update(price_minor=5900)
        purchase = self.person.client.get(f"{API}cards/{card_id}/purchase").data
        self.assertEqual(purchase["total_minor"], 7900)  # what this buyer pays now
        self.assertEqual(purchase["extras"][0]["unit_price_minor"], 3000)
        self.assertEqual((purchase["next_renewal_total_minor"], purchase["price_will_change"]), (9900, True))
        # a new buyer pays the new price at once
        fresh = self.signup("new@example.com", "New Buyer")
        self.assertEqual(self.buy_card(fresh, ["video"])["purchase"]["total_minor"], 9900)
        # the renewal charges the new prices and the invoice says so
        before = CardPurchase.objects.get(card_id=card_id).paid_until
        res = self.person.client.post(f"{API}cards/{card_id}/purchase/renew")
        self.assertEqual(res.status_code, 200, res.content)
        renewed = res.data["purchase"]
        self.assertEqual(renewed["total_minor"], 9900)
        self.assertEqual(renewed["invoices"][0]["amount_minor"], 9900)
        self.assertGreater(timezone.datetime.fromisoformat(renewed["paid_until"].replace("Z", "+00:00")), before + timedelta(days=360))
        self.assertFalse(renewed["price_will_change"])

    def test_complimentary_rows_stay_free_and_are_not_repriced(self):
        data = self.buy_card(self.person, ["video"])
        CardExtra.objects.filter(purchase__card_id=data["card_id"]).update(complimentary=True, price_minor=0)
        self.person.client.post(f"{API}cards/{data['card_id']}/purchase/renew")
        row = CardExtra.objects.get(purchase__card_id=data["card_id"])
        self.assertEqual(row.price_minor, 0)
        self.assertEqual(Payment.objects.order_by("-paid_at").first().amount_minor, 4900)

    def test_refresh_command_gives_cards_that_renew_soon_the_new_prices(self):
        data = self.buy_card(self.person, ["video"])
        CardPurchase.objects.filter(card_id=data["card_id"]).update(paid_until=timezone.now() + timedelta(days=3))
        Extra.objects.filter(code="video").update(price_minor=3300)
        call_command("refresh_card_prices", verbosity=0)
        self.assertEqual(CardExtra.objects.get().price_minor, 3300)

    def test_the_expire_command_ends_a_lapsed_card_and_it_loses_its_extras(self):
        data = self.buy_card(self.person, ["video"])
        card = Card.objects.get(pk=data["card_id"])
        CardPurchase.objects.filter(card=card).update(paid_until=timezone.now() - timedelta(days=30))
        call_command("expire_subscriptions", verbosity=0)
        self.assertEqual(CardPurchase.objects.get(card=card).status, "expired")
        from billing.entitlements import card_allows

        self.assertFalse(card_allows(card, "video"))


class ManageExtrasTests(PurchaseCase):
    def setUp(self):
        super().setUp()
        self.data = self.buy_card(self.person, ["products"])
        self.card_id = self.data["card_id"]
        self.url = f"{API}cards/{self.card_id}/extras"

    def half_year_left(self):
        CardPurchase.objects.filter(card_id=self.card_id).update(paid_until=timezone.now() + timedelta(days=182, hours=12))

    def test_adding_an_extra_charges_the_part_of_the_year_that_is_left(self):
        self.half_year_left()
        res = self.person.client.post(self.url, {"code": "video"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertAlmostEqual(res.data["charged_minor"], 1500, delta=15)
        self.assertEqual(res.data["added"]["unit_price_minor"], 3000)  # the yearly price is the snapshot
        self.assertEqual(res.data["invoice"]["amount_minor"], res.data["charged_minor"])
        self.assertIn("video", [e["code"] for e in res.data["purchase"]["extras"]])
        self.assertEqual(res.data["purchase"]["total_minor"], 4900 + 6000 + 3000)
        # the card's renewal date did not move
        self.assertAlmostEqual((timezone.now() + timedelta(days=182, hours=12) - CardPurchase.objects.get(card_id=self.card_id).paid_until).total_seconds(), 0, delta=5)

    def test_a_pack_needs_its_section_and_a_section_cannot_be_added_twice(self):
        self.assertEqual(self.person.client.post(self.url, {"code": "video_pack"}, format="json").status_code, 400)
        self.assertEqual(self.person.client.post(self.url, {"code": "products"}, format="json").status_code, 400)
        res = self.person.client.post(self.url, {"code": "products_pack", "quantity": 2}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        for bad in ({"code": "nope"}, {"code": "video", "quantity": 2}, {"code": "products_pack", "quantity": 21}, {"quantity": 1}, {"code": "card"}):
            self.assertEqual(self.person.client.post(self.url, bad, format="json").status_code, 400, bad)

    def test_removing_an_extra_credits_the_unused_part_and_removes_its_packs(self):
        self.person.client.post(self.url, {"code": "products_pack"}, format="json")
        self.half_year_left()
        res = self.person.client.delete(f"{self.url}/products")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["removed"], ["products", "products_pack"])
        self.assertAlmostEqual(res.data["credit_minor"], 3000 + 2000, delta=40)
        self.assertEqual(res.data["purchase"]["total_minor"], 4900)
        self.assertEqual(res.data["purchase"]["extras"], [])
        from billing.entitlements import card_allows

        self.assertFalse(card_allows(Card.objects.get(pk=self.card_id), "products"))
        # the credit is taken off the next renewal
        before = CardPurchase.objects.get(card_id=self.card_id).credit_minor
        self.assertGreater(before, 4900 - 100)
        res = self.person.client.post(f"{API}cards/{self.card_id}/purchase/renew")
        self.assertEqual(res.data["purchase"]["invoices"][0]["amount_minor"], 0)
        self.assertAlmostEqual(CardPurchase.objects.get(card_id=self.card_id).credit_minor, before - 4900, delta=1)

    def test_removing_what_the_card_does_not_have_is_refused(self):
        self.assertEqual(self.person.client.delete(f"{self.url}/gallery").status_code, 400)

    def test_an_unpaid_card_cannot_get_extras(self):
        card = self.make_card(self.person)
        self.assertEqual(self.person.client.post(f"{API}cards/{card['id']}/extras", {"code": "video"}, format="json").status_code, 404)  # no purchase yet
        purchase = purchases.create_purchase(Card.objects.get(pk=card["id"]).workspace, Card.objects.get(pk=card["id"]), [])
        res = self.person.client.post(f"{API}cards/{card['id']}/extras", {"code": "video"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(purchase.status, "pending")

    def test_only_the_owner_of_the_card_can_manage_it(self):
        stranger = self.signup("eve@example.com", "Eve")
        self.assertEqual(stranger.client.post(self.url, {"code": "video"}, format="json").status_code, 404)
        self.assertEqual(stranger.client.delete(f"{self.url}/products").status_code, 404)
        self.assertEqual(stranger.client.get(f"{API}cards/{self.card_id}/purchase").status_code, 404)
        self.assertEqual(APIClient().post(self.url, {"code": "video"}, format="json").status_code, 401)
        self.assertEqual(CardExtra.objects.count(), 1)

    def test_a_company_card_has_nothing_to_manage(self):
        ws = self.company(self.person, "Acme Ltd", plan="company")
        card = self.make_card(self.person, ws=ws)
        res = self.person.client.post(f"{API}cards/{card['id']}/extras", {"code": "video"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("card_id", res.data["error"]["fields"])

    def test_auto_renew_cannot_be_switched_on_a_card_without_a_stripe_subscription(self):
        res = self.person.client.patch(f"{API}cards/{self.card_id}/purchase", {"auto_renew": False}, format="json")
        self.assertEqual(res.status_code, 400)
        res = self.person.client.patch(f"{API}cards/{self.card_id}/purchase", {"auto_renew": "no"}, format="json")
        self.assertEqual(res.status_code, 400)


@STRIPE
class StripePurchaseTests(PurchaseCase):
    def test_checkout_url_comes_from_stripe_with_one_line_per_item_and_nothing_is_granted_yet(self):
        with mock.patch.object(purchase_checkout.stripe.checkout.Session, "create", return_value=SimpleNamespace(url="https://checkout.stripe.test/c1")) as create:
            res = self.person.client.post(self.base, {"extras": ["video", {"code": "products_pack", "quantity": 1}, "products"], "name": "Pat"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["checkout_url"], "https://checkout.stripe.test/c1")
        kwargs = create.call_args.kwargs
        self.assertEqual(kwargs["mode"], "subscription")
        amounts = [(i["price_data"]["unit_amount"], i["quantity"]) for i in kwargs["line_items"]]
        self.assertEqual(amounts[0], (4900, 1))  # the base card first
        self.assertEqual(sorted(amounts[1:]), [(3000, 1), (4000, 1), (6000, 1)])
        self.assertEqual(sum(a * q for a, q in amounts), 4900 + 3000 + 4000 + 6000)
        self.assertTrue(all(i["price_data"]["recurring"] == {"interval": "year"} for i in kwargs["line_items"]))
        self.assertEqual(kwargs["metadata"]["card_purchase_id"], res.data["purchase"]["id"])
        purchase = CardPurchase.objects.get()
        self.assertEqual((purchase.status, purchase.paid_until), ("pending", None))
        self.assertTrue(all(e.started_at is None for e in purchase.extras.all()))
        self.assertFalse(Payment.objects.exists())
        from billing.entitlements import card_allows

        self.assertFalse(card_allows(purchase.card, "video"))

    def test_a_failed_checkout_leaves_no_empty_card_behind(self):
        with mock.patch.object(purchase_checkout.stripe.checkout.Session, "create", side_effect=purchase_checkout.stripe.error.StripeError("boom")):
            res = self.person.client.post(self.base, {"extras": ["video"]}, format="json")
        self.assertEqual(res.status_code, 502)
        self.assertFalse(Card.objects.exists())
        self.assertFalse(CardPurchase.objects.exists())

    def make_pending(self, extras=("video",)):
        with mock.patch.object(purchase_checkout.stripe.checkout.Session, "create", return_value=SimpleNamespace(url="https://x.test/c")):
            res = self.person.client.post(self.base, {"extras": list(extras)}, format="json")
        return CardPurchase.objects.get(pk=res.data["purchase"]["id"])

    def test_the_webhook_activates_the_card_once_even_when_delivered_twice(self):
        purchase = self.make_pending()
        with mock.patch.object(purchase_checkout, "item_ids", return_value={"card": ["si_base"], "video": ["si_video"]}):
            self.assertEqual(self.post_hook(card_session(purchase, amount=7900)).status_code, 200)
            end_after_first = CardPurchase.objects.get(pk=purchase.pk).paid_until
            self.assertEqual(self.post_hook(card_session(purchase, amount=7900)).status_code, 200)
            # the invoice of the same payment arrives as well
            self.assertEqual(self.post_hook(invoice_event(purchase, invoice_id="in_1", reason="subscription_create", amount=7900)).status_code, 200)
        purchase.refresh_from_db()
        self.assertEqual((purchase.status, purchase.stripe_subscription_id, purchase.auto_renew), ("active", "sub_1", True))
        self.assertEqual(purchase.paid_until, end_after_first)
        self.assertEqual(Payment.objects.count(), 1)
        payment = Payment.objects.get()
        self.assertEqual((payment.amount_minor, payment.card_purchase_id, payment.source), (7900, purchase.id, "stripe"))
        self.assertEqual((purchase.stripe_item_id, purchase.extras.get().stripe_item_id), ("si_base", "si_video"))
        self.assertTrue(purchase.extras.get().started_at)
        from billing.entitlements import card_allows

        self.assertTrue(card_allows(purchase.card, "video"))

    def test_the_webhook_ignores_a_purchase_it_does_not_know(self):
        purchase = self.make_pending()
        event = card_session(purchase)
        event["data"]["object"]["metadata"]["card_purchase_id"] = "00000000-0000-0000-0000-000000000000"
        self.assertEqual(self.post_hook(event).status_code, 200)
        self.assertFalse(Payment.objects.exists())

    def test_a_renewal_extends_from_the_old_end_and_a_mid_period_invoice_does_not(self):
        purchase = self.make_pending()
        with mock.patch.object(purchase_checkout, "item_ids", return_value={}):
            self.post_hook(card_session(purchase, amount=7900))
            first_end = CardPurchase.objects.get(pk=purchase.pk).paid_until
            res = self.post_hook(invoice_event(purchase, invoice_id="in_renew", reason="subscription_cycle", amount=7900, start=first_end))
            self.assertEqual(res.status_code, 200)
            second_end = CardPurchase.objects.get(pk=purchase.pk).paid_until
            self.assertGreater((second_end - first_end).days, 360)
            self.post_hook(invoice_event(purchase, invoice_id="in_extra", reason="subscription_update", amount=1500))
        self.assertEqual(CardPurchase.objects.get(pk=purchase.pk).paid_until, second_end)
        self.assertEqual(Payment.objects.count(), 3)
        self.assertEqual(Payment.objects.get(stripe_invoice_id="in_extra").amount_minor, 1500)
        # the same invoice twice is still one payment
        self.post_hook(invoice_event(purchase, invoice_id="in_renew", reason="subscription_cycle", amount=7900, start=first_end))
        self.assertEqual(Payment.objects.count(), 3)

    def test_adding_and_removing_an_extra_goes_through_the_stripe_subscription(self):
        purchase = self.make_pending(extras=())
        with mock.patch.object(purchase_checkout, "item_ids", return_value={}):
            self.post_hook(card_session(purchase, amount=4900))
        card_id = str(CardPurchase.objects.get(pk=purchase.pk).card_id)
        with mock.patch.object(purchase_checkout, "add_item", return_value="si_new") as add:
            res = self.person.client.post(f"{API}cards/{card_id}/extras", {"code": "gallery"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        add.assert_called_once()
        self.assertEqual(add.call_args.args[1:], ("gallery", "Gallery", 2000, 1))
        self.assertIsNone(res.data["invoice"])  # the invoice comes with the webhook
        self.assertEqual(CardExtra.objects.get().stripe_item_id, "si_new")
        with mock.patch.object(purchase_checkout, "remove_item") as remove:
            res = self.person.client.delete(f"{API}cards/{card_id}/extras/gallery")
        self.assertEqual(res.status_code, 200)
        remove.assert_called_once_with("si_new")

    def test_a_charge_that_fails_adds_nothing(self):
        purchase = self.make_pending(extras=())
        with mock.patch.object(purchase_checkout, "item_ids", return_value={}):
            self.post_hook(card_session(purchase, amount=4900))
        card_id = str(CardPurchase.objects.get(pk=purchase.pk).card_id)
        from ilaf.errors import ApiError

        with mock.patch.object(purchase_checkout, "add_item", side_effect=ApiError("payments_unavailable", "We could not charge your card for this extra. Please check your card and try again.", 502)):
            res = self.person.client.post(f"{API}cards/{card_id}/extras", {"code": "gallery"}, format="json")
        self.assertEqual(res.status_code, 502)
        self.assertFalse(CardExtra.objects.exists())

    def test_the_upcoming_invoice_gives_the_card_the_new_prices(self):
        purchase = self.make_pending()
        with mock.patch.object(purchase_checkout, "item_ids", return_value={"card": ["si_base"], "video": ["si_video"]}):
            self.post_hook(card_session(purchase, amount=7900))
        Extra.objects.filter(code="video").update(price_minor=3600)
        Extra.objects.filter(code="card").update(price_minor=5400)
        with mock.patch.object(purchase_checkout, "update_item_price", return_value=True) as update:
            self.post_hook(invoice_event(purchase, invoice_id="in_up", kind="invoice.upcoming"))
        self.assertEqual({c.args[0]: c.args[1] for c in update.call_args_list}, {"si_base": 5400, "si_video": 3600})
        self.assertEqual(CardExtra.objects.get().price_minor, 3600)
        self.assertEqual(CardPurchase.objects.get(pk=purchase.pk).price_minor, 5400)
        self.assertFalse(Payment.objects.filter(stripe_invoice_id="in_up").exists())

    def test_a_failed_renewal_payment_marks_the_card_and_cancelling_keeps_what_was_paid(self):
        purchase = self.make_pending()
        with mock.patch.object(purchase_checkout, "item_ids", return_value={}):
            self.post_hook(card_session(purchase, amount=7900))
        self.post_hook(invoice_event(purchase, invoice_id="in_fail", kind="invoice.payment_failed"))
        self.assertTrue(CardPurchase.objects.get(pk=purchase.pk).payment_failed_at)
        end = CardPurchase.objects.get(pk=purchase.pk).paid_until
        self.post_hook({"id": "evt_d", "object": "event", "type": "customer.subscription.deleted", "data": {"object": {"id": "sub_1"}}})
        purchase.refresh_from_db()
        self.assertEqual((purchase.auto_renew, purchase.stripe_subscription_id, purchase.paid_until), (False, "", end))

    def test_renewal_and_auto_renew_use_stripe(self):
        purchase = self.make_pending()
        with mock.patch.object(purchase_checkout, "item_ids", return_value={}):
            self.post_hook(card_session(purchase, amount=7900))
        card_id = str(CardPurchase.objects.get(pk=purchase.pk).card_id)
        res = self.person.client.post(f"{API}cards/{card_id}/purchase/renew")
        self.assertEqual(res.status_code, 409)  # it renews by itself
        with mock.patch.object(purchase_checkout, "set_cancel_at_period_end") as cancel:
            res = self.person.client.patch(f"{API}cards/{card_id}/purchase", {"auto_renew": False}, format="json")
        self.assertEqual(res.status_code, 200)
        cancel.assert_called_once_with("sub_1", True)
        self.assertIsNone(res.data["renews_at"])
        self.assertTrue(res.data["cancel_at_period_end"])
