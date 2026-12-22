"""Product categories and discount codes: the owner's rules, the checkout check, and how they work with the delivery fee and minimum."""
from datetime import timedelta
from decimal import Decimal

from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from cards.models import Product, StoreSettings
from orders.discounts import discount_for, normalise_code
from orders.models import DiscountCode, Order

from .base import API
from .test_orders import OrderCase


class CategoryTests(OrderCase):
    def test_category_is_saved_cleaned_and_public(self):
        url = f"{API}cards/{self.card['id']}/products/{self.coffee['id']}"
        self.assertEqual(self.coffee["category"], "")  # a product made without one is uncategorised
        res = self.person.client.patch(url, {"category": "  Hot drinks "}, format="json")
        self.assertEqual((res.status_code, res.data["category"]), (200, "Hot drinks"))
        self.assertEqual(self.person.client.patch(url, {"category": "x" * 41}, format="json").status_code, 400)
        self.assertEqual(self.person.client.patch(url, {"category": 5}, format="json").status_code, 400)
        # Other fields leave it alone.
        self.assertEqual(self.person.client.patch(url, {"badge": "New"}, format="json").data["category"], "Hot drinks")
        public = APIClient().get(f"{API}public/cards/{self.card['public_code']}/products").data["products"]
        self.assertEqual({p["title"]: p["category"] for p in public}, {"Coffee": "Hot drinks", "Tea": ""})

    def test_old_products_default_to_uncategorised(self):
        self.assertEqual(Product.objects.get(pk=self.tea["id"]).category, "")


class DiscountMathTests(OrderCase):
    def row(self, **values):
        return DiscountCode(card_id=None, code="X", **values)

    def test_percent_rounds_to_cents_and_never_exceeds_subtotal(self):
        self.assertEqual(discount_for(self.row(kind="percent", value=Decimal("10")), Decimal("33.00")), Decimal("3.30"))
        self.assertEqual(discount_for(self.row(kind="percent", value=Decimal("15")), Decimal("10.10")), Decimal("1.52"))
        self.assertEqual(discount_for(self.row(kind="percent", value=Decimal("90")), Decimal("10.00")), Decimal("9.00"))

    def test_fixed_is_capped_at_the_subtotal(self):
        self.assertEqual(discount_for(self.row(kind="fixed", value=Decimal("5")), Decimal("33.00")), Decimal("5.00"))
        self.assertEqual(discount_for(self.row(kind="fixed", value=Decimal("50")), Decimal("33.00")), Decimal("33.00"))

    def test_code_spelling(self):
        self.assertEqual(normalise_code(" summer10 "), "SUMMER10")
        for bad in ("ab", "a" * 21, "SUM-MER", "سلام12", "A B C", None, 5, ""):
            self.assertIsNone(normalise_code(bad), bad)


class DiscountCase(OrderCase):
    def setUp(self):
        super().setUp()
        self.codes_url = f"{API}cards/{self.card['id']}/discount-codes"
        self.check_url = f"{API}public/cards/{self.card['public_code']}/discount-check"

    def make(self, code="SAVE10", **values):
        body = {"code": code, "kind": "percent", "value": "10", **values}
        res = self.person.client.post(self.codes_url, body, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def check(self, code, items=None):
        if items is None:
            items = [{"product_id": self.coffee["id"], "qty": 2}, {"product_id": self.tea["id"], "qty": 1}]  # 33.00
        return APIClient().post(self.check_url, {"code": code, "items": items}, format="json")


class OwnerCodeTests(DiscountCase):
    def test_create_list_switch_off_delete(self):
        made = self.make("summer10", expires_on=(timezone.localdate() + timedelta(days=3)).isoformat(), max_uses=5, min_order="20")
        self.assertEqual((made["code"], made["kind"], made["value"], made["min_order"], made["max_uses"], made["used"], made["on"]),
                         ("SUMMER10", "percent", "10.00", "20.00", 5, 0, True))
        self.assertEqual([r["code"] for r in self.person.client.get(self.codes_url).data], ["SUMMER10"])
        url = f"{self.codes_url}/{made['id']}"
        self.assertFalse(self.person.client.patch(url, {"on": False}, format="json").data["on"])
        self.assertEqual(self.person.client.delete(url).status_code, 204)
        self.assertEqual(self.person.client.get(self.codes_url).data, [])
        self.assertEqual(self.person.client.delete(url).status_code, 404)

    def test_rules(self):
        yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()
        for bad in (
            {"code": "ab"}, {"code": "has space"}, {"kind": "half"}, {"value": "0"}, {"value": "-3"}, {"value": "abc"}, {"value": "91"},
            {"value": "0.5"}, {"kind": "fixed", "value": "0"}, {"min_order": "-1"}, {"expires_on": yesterday}, {"expires_on": "soon"},
            {"max_uses": 0}, {"max_uses": "3"}, {"on": "yes"},
        ):
            self.assertEqual(self.person.client.post(self.codes_url, {"code": "OK123", "kind": "percent", "value": "10", **bad}, format="json").status_code, 400, bad)
        self.assertFalse(DiscountCode.objects.exists())
        self.make("OK123", kind="fixed", value="999")  # fixed amounts have no 90 limit
        self.make("PCT90", value="90")
        self.assertEqual(self.person.client.post(self.codes_url, {"code": "ok123", "kind": "percent", "value": "5"}, format="json").status_code, 400)  # same code twice

    def test_a_stranger_cannot_touch_the_codes(self):
        made = self.make()
        stranger = self.signup("stranger@example.com", "Stranger")
        self.assertIn(stranger.client.get(self.codes_url).status_code, (403, 404))
        self.assertIn(stranger.client.post(self.codes_url, {"code": "HACK", "kind": "percent", "value": "50"}, format="json").status_code, (403, 404))
        self.assertIn(stranger.client.delete(f"{self.codes_url}/{made['id']}").status_code, (403, 404))
        self.assertEqual(DiscountCode.objects.count(), 1)

    def test_a_free_plan_cannot_create_codes(self):
        free = self.signup("free@example.com", "Frida Free")
        card = self.published_card(free)
        res = free.client.post(f"{API}cards/{card['id']}/discount-codes", {"code": "FREE10", "kind": "percent", "value": "10"}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_code_limit(self):
        DiscountCode.objects.bulk_create([
            DiscountCode(card_id=self.card["id"], code=f"CODE{i:03d}", kind="percent", value=5) for i in range(50)
        ])
        res = self.person.client.post(self.codes_url, {"code": "ONEMORE", "kind": "percent", "value": "5"}, format="json")
        self.assertEqual(res.status_code, 400)


class CheckCodeTests(DiscountCase):
    def test_percent_and_fixed_on_the_basket(self):
        self.make("TEN", value="10")
        self.make("FIVE", kind="fixed", value="5")
        res = self.check("ten")
        self.assertEqual((res.status_code, res.data["discount"], res.data["subtotal"], res.data["currency"]), (200, "3.30", "33.00", "QAR"))
        self.assertEqual(self.check("FIVE").data["discount"], "5.00")
        self.assertEqual(DiscountCode.objects.get(code="TEN").used, 0)  # checking does not use it up

    def test_unknown_off_expired_and_used_up_give_the_same_answer(self):
        self.make("OFF1", on=False)
        DiscountCode.objects.create(card_id=self.card["id"], code="OLD", kind="percent", value=10, expires_on=timezone.localdate() - timedelta(days=1))
        DiscountCode.objects.create(card_id=self.card["id"], code="FULL", kind="percent", value=10, max_uses=2, used=2)
        answers = {self.check(code).content for code in ("NOPE99", "OFF1", "OLD", "FULL", "$$", "")}
        self.assertEqual(len(answers), 1)
        res = self.check("OLD")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (400, "invalid_discount_code"))

    def test_the_last_day_still_works(self):
        DiscountCode.objects.create(card_id=self.card["id"], code="TODAY", kind="percent", value=10, expires_on=timezone.localdate())
        self.assertEqual(self.check("TODAY").status_code, 200)

    def test_minimum_order_of_the_code(self):
        self.make("BIG", min_order="40")
        res = self.check("BIG")
        self.assertEqual((res.status_code, res.data["error"]["code"], res.data["error"]["data"]["min_order"]), (400, "discount_below_minimum", "40.00"))
        self.assertEqual(self.check("BIG", [{"product_id": self.coffee["id"], "qty": 4}]).status_code, 200)  # 50.00

    def test_a_code_of_another_card_is_unknown(self):
        other = self.published_card(self.person)
        DiscountCode.objects.create(card_id=other["id"], code="THEIRS", kind="percent", value=10)
        self.assertEqual(self.check("THEIRS").status_code, 400)

    def test_bad_baskets_are_refused(self):
        self.make()
        self.assertEqual(self.check("SAVE10", []).status_code, 400)
        self.assertEqual(self.check("SAVE10", [{"product_id": "7c0d3d3c-0000-4000-8000-000000000000", "qty": 1}]).status_code, 400)

    def test_the_check_is_throttled(self):
        from django.test import override_settings
        from tests.base import BIG_RATES

        with override_settings(ILAF_THROTTLE_RATES=dict(BIG_RATES, public_discount="2/min")):
            codes = [self.check("GUESS1").status_code for _ in range(3)]
        self.assertEqual(codes, [400, 400, 429])


class OrderWithCodeTests(DiscountCase):
    def test_percent_code_is_applied_and_stored(self):
        code = self.make("TEN", value="10")
        res = self.place(discount_code="ten")
        self.assertEqual((res.status_code, res.data["total"]), (201, "29.70"))
        order = Order.objects.get()
        self.assertEqual((order.discount_code, order.discount_amount, order.subtotal, order.total), ("TEN", Decimal("3.30"), Decimal("33.00"), Decimal("29.70")))
        self.assertEqual(DiscountCode.objects.get(pk=code["id"]).used, 1)

    def test_the_client_total_is_never_trusted(self):
        self.make("TEN", value="10")
        res = self.place(discount_code="TEN", total="1.00", discount_amount="30.00", subtotal="1.00")
        self.assertEqual(res.data["total"], "29.70")

    def test_fixed_code_with_delivery_fee_and_minimum(self):
        StoreSettings.objects.create(card_id=self.card["id"], delivery_fee=Decimal("4"), min_order=Decimal("30"))
        self.make("FIVE", kind="fixed", value="5")
        res = self.place(discount_code="FIVE")  # 33 - 5 + 4
        self.assertEqual(res.data["total"], "32.00")
        order = Order.objects.get()
        self.assertEqual((order.delivery_fee, order.discount_amount), (Decimal("4.00"), Decimal("5.00")))

    def test_shop_minimum_is_checked_before_the_discount(self):
        StoreSettings.objects.create(card_id=self.card["id"], min_order=Decimal("30"))
        self.make("HALF", value="50")
        res = self.place(discount_code="HALF")  # 33.00 items reach 30, although 16.50 would not
        self.assertEqual((res.status_code, res.data["total"]), (201, "16.50"))
        res = self.place([{"product_id": self.coffee["id"], "qty": 2}], discount_code="HALF")  # 25.00 items
        self.assertEqual(res.data["error"]["code"], "below_minimum_order")

    def test_fixed_code_bigger_than_the_items_makes_the_items_free_but_not_the_delivery(self):
        StoreSettings.objects.create(card_id=self.card["id"], delivery_fee=Decimal("3"))
        self.make("BIGFIX", kind="fixed", value="500")
        res = self.place(discount_code="BIGFIX")
        self.assertEqual(res.data["total"], "3.00")

    def test_bad_code_refuses_the_order_and_keeps_stock(self):
        res = self.place(discount_code="NOPE99")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (400, "invalid_discount_code"))
        self.assertFalse(Order.objects.exists())
        self.assertEqual(Product.objects.get(pk=self.tea["id"]).stock, 5)

    def test_code_below_its_own_minimum_does_not_use_up(self):
        made = self.make("BIG", min_order="100")
        self.assertEqual(self.place(discount_code="BIG").status_code, 400)
        self.assertEqual(DiscountCode.objects.get(pk=made["id"]).used, 0)

    def test_max_uses(self):
        self.make("TWICE", max_uses=2)
        self.assertEqual([self.place(discount_code="TWICE").status_code for _ in range(3)], [201, 201, 400])
        self.assertEqual(DiscountCode.objects.get(code="TWICE").used, 2)
        self.assertEqual(Order.objects.filter(discount_code="TWICE").count(), 2)

    def test_expired_and_switched_off_codes_refuse(self):
        DiscountCode.objects.create(card_id=self.card["id"], code="OLD", kind="percent", value=10, expires_on=timezone.localdate() - timedelta(days=1))
        DiscountCode.objects.create(card_id=self.card["id"], code="OFF", kind="percent", value=10, on=False)
        self.assertEqual(self.place(discount_code="OLD").status_code, 400)
        self.assertEqual(self.place(discount_code="OFF").status_code, 400)

    def test_orders_without_a_code_and_old_orders_are_unaffected(self):
        self.make("TEN")
        self.assertEqual(self.place().data["total"], "33.00")
        order = Order.objects.get()
        self.assertEqual((order.discount_code, order.discount_amount), ("", Decimal("0.00")))
        old = Order.objects.create(
            number="B-OLD111", card_id=self.card["id"], workspace_id=order.workspace_id, customer_name="Old", customer_phone="55551234",
            items=[], subtotal=10, total=10, currency="QAR",
        )
        public = APIClient().get(f"{API}public/orders/{old.number}", {"phone": "55551234"}).data
        self.assertEqual((public["discount_code"], public["discount_amount"], public["total"]), ("", "0.00", "10.00"))

    def test_discount_shows_in_receipt_status_page_and_owner_view(self):
        self.make("TEN", value="10")
        mail.outbox.clear()
        number = self.place(discount_code="TEN").data["number"]
        receipt = next(m for m in mail.outbox if "vera@example.com" in m.to)
        self.assertIn("TEN", receipt.body)
        self.assertIn("-QAR 3.30", receipt.body)
        public = APIClient().get(f"{API}public/orders/{number}", {"phone": "55551234"}).data
        self.assertEqual((public["discount_code"], public["discount_amount"], public["total"]), ("TEN", "3.30", "29.70"))
        order = Order.objects.get()
        row = self.person.client.get(f"{API}workspaces/{self.person.ws}/orders/{order.id}").data
        self.assertEqual((row["discount_code"], row["discount_amount"], row["total"]), ("TEN", "3.30", "29.70"))

    def test_the_use_cap_holds_when_two_buyers_race_for_the_last_use(self):
        # The cap is one UPDATE that only succeeds while there is room, so the second taker always fails.
        from orders import discounts

        self.make("LAST", max_uses=1)
        row = DiscountCode.objects.get(code="LAST")
        stale_copy = DiscountCode.objects.get(code="LAST")
        discounts.take_use(row)
        with self.assertRaises(Exception) as ctx:
            discounts.take_use(stale_copy)  # still believes used == 0
        self.assertEqual(ctx.exception.code, "invalid_discount_code")
        self.assertEqual(DiscountCode.objects.get(code="LAST").used, 1)
