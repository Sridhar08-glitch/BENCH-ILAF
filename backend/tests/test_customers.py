"""Shop customers (grouped from orders), discount use given back on cancel, the discount columns of the export and the owner mail."""
from decimal import Decimal

from django.core import mail

from orders.models import DiscountCode, Order, phone_key

from .base import API, body
from .test_orders import OrderCase


class CustomerTests(OrderCase):
    def order(self, phone, name="Vera", total="10.00", status="new", currency="QAR", **extra):
        return Order.objects.create(
            number=f"B-{Order.objects.count():06d}", card_id=self.card["id"], workspace_id=self.person.ws, customer_name=name,
            customer_phone=phone, items=[], subtotal=total, total=total, currency=currency, status=status, **extra,
        )

    def curl(self, tail=""):
        return f"{API}workspaces/{self.person.ws}/customers{tail}"

    def test_phone_key_is_the_last_eight_digits(self):
        self.assertEqual(phone_key("+974 5555-1234"), "55551234")
        self.assertEqual(phone_key("0097455551234"), "55551234")
        self.assertEqual(phone_key("abc"), "")
        self.assertEqual(self.order("+974 5555 1234").phone_key, "55551234")

    def test_orders_group_by_phone_and_cancelled_is_not_spent(self):
        Order.objects.all().delete()
        self.order("+974 5555 1234", "Vera", "10.00")
        self.order("55551234", "Vera Q", "5.50")
        self.order("0097455551234", "Vera Z", "100.00", status="cancelled")
        self.order("66660000", "Other", "7.00")
        res = self.person.client.get(self.curl())
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["count"], 2)
        by_key = {r["phone_key"]: r for r in res.data["results"]}
        vera = by_key["55551234"]
        self.assertEqual((vera["orders"], vera["spent"], vera["currency"]), (3, "15.50", "QAR"))
        self.assertTrue(vera["first_order_at"] <= vera["last_order_at"])
        res = self.person.client.get(self.curl(), {"sort": "spent"})
        self.assertEqual([r["phone_key"] for r in res.data["results"]], ["55551234", "66660000"])
        res = self.person.client.get(self.curl(), {"sort": "orders"})
        self.assertEqual(res.data["results"][0]["phone_key"], "55551234")
        self.assertEqual(self.person.client.get(self.curl(), {"sort": "bogus"}).status_code, 400)

    def test_totals_are_kept_per_currency_and_sort_uses_the_primary_one(self):
        Order.objects.all().delete()
        self.order("55551234", "Vera", "120.00")
        self.order("55551234", "Vera", "30.00", currency="USD")  # latest order: USD is the primary currency
        self.order("66660000", "Bob", "50.00", currency="USD")
        res = self.person.client.get(self.curl(), {"sort": "spent"})
        by_key = {r["phone_key"]: r for r in res.data["results"]}
        self.assertEqual(by_key["55551234"]["totals"], [{"currency": "QAR", "total": "120.00"}, {"currency": "USD", "total": "30.00"}])
        self.assertEqual((by_key["55551234"]["currency"], by_key["55551234"]["spent"]), ("USD", "30.00"))
        self.assertEqual([r["phone_key"] for r in res.data["results"]], ["66660000", "55551234"])
        self.assertEqual(len(self.person.client.get(self.curl("/55551234")).data["totals"]), 2)
        line = body(self.person.client.get(self.curl("/export"))).decode("utf-8")
        self.assertIn("120.00 QAR + 30.00 USD", line)

    def test_search_and_detail_history(self):
        Order.objects.all().delete()
        self.order("55551234", "Vera")
        self.order("55551234", "Vera", "4.00")
        self.order("66660000", "Bob")
        self.assertEqual(self.person.client.get(self.curl(), {"q": "bob"}).data["count"], 1)
        self.assertEqual(self.person.client.get(self.curl(), {"q": "5555"}).data["count"], 1)
        res = self.person.client.get(self.curl("/55551234"))
        self.assertEqual(res.status_code, 200)
        self.assertEqual((res.data["orders"], len(res.data["history"])), (2, 2))
        self.assertEqual(self.person.client.get(self.curl("/00000000")).status_code, 404)

    def test_other_workspace_never_sees_these_customers(self):
        self.order("55551234")
        stranger = self.signup("stranger@example.com", "Stranger")
        self.assertEqual(stranger.client.get(f"{API}workspaces/{self.person.ws}/customers").status_code, 404)
        self.assertEqual(stranger.client.get(f"{API}workspaces/{stranger.ws}/customers").data["count"], 0)
        self.assertEqual(stranger.client.get(f"{API}workspaces/{stranger.ws}/customers/55551234").status_code, 404)

    def test_employee_cannot_open_customers(self):
        ws = self.company(self.person)
        member = self.invite(self.person, ws, "eve@example.com")
        eve = self.join(member)
        res = eve.client.get(f"{API}workspaces/{ws}/customers")
        self.assertIn(res.status_code, (403, 404))
        self.assertEqual(self.person.client.get(f"{API}workspaces/{ws}/customers").status_code, 200)

    def test_customers_csv(self):
        Order.objects.all().delete()
        self.order("55551234", "=Vera", "10.00")
        res = self.person.client.get(self.curl("/export"))
        self.assertEqual(res.status_code, 200)
        lines = body(res).decode("utf-8").splitlines()
        self.assertTrue(lines[0].startswith("﻿name,phone,email,orders,spent,currency,totals,first_order_at,last_order_at"))
        self.assertIn("'=Vera", lines[1])
        self.assertIn("10.00", lines[1])


class DiscountGiveBackTests(OrderCase):
    def make_code(self):
        res = self.person.client.post(f"{API}cards/{self.card['id']}/discount-codes", {"code": "TEN", "kind": "percent", "value": "10", "max_uses": 5}, format="json")
        self.assertEqual(res.status_code, 201, res.content)

    def test_cancel_gives_the_use_back_once_and_never_below_zero(self):
        self.make_code()
        self.place(discount_code="TEN")
        order = Order.objects.get()
        self.assertEqual(DiscountCode.objects.get(code="TEN").used, 1)
        url = f"{API}workspaces/{self.person.ws}/orders/{order.id}"
        self.assertEqual(self.person.client.patch(url, {"status": "cancelled"}, format="json").status_code, 200)
        self.assertEqual(DiscountCode.objects.get(code="TEN").used, 0)
        # Same status again is no change; a finished order cannot be re-opened.
        self.assertEqual(self.person.client.patch(url, {"status": "cancelled"}, format="json").status_code, 200)
        self.assertEqual(self.person.client.patch(url, {"status": "new"}, format="json").status_code, 400)
        self.assertEqual(DiscountCode.objects.get(code="TEN").used, 0)
        from orders import discounts

        self.assertFalse(discounts.give_back_use(order))  # already at zero: stays at zero
        self.assertEqual(DiscountCode.objects.get(code="TEN").used, 0)

    def test_cancelling_an_order_without_code_changes_nothing(self):
        self.make_code()
        self.place()
        order = Order.objects.get()
        self.person.client.patch(f"{API}workspaces/{self.person.ws}/orders/{order.id}", {"status": "cancelled"}, format="json")
        self.assertEqual(DiscountCode.objects.get(code="TEN").used, 0)

    def test_csv_has_discount_columns(self):
        self.make_code()
        self.place(discount_code="TEN")
        text = body(self.person.client.get(f"{API}workspaces/{self.person.ws}/orders/export")).decode("utf-8")
        header, row = text.splitlines()[:2]
        cols = header.lstrip("﻿").split(",")
        self.assertEqual(cols[cols.index("discount_code") + 1], "discount_amount")
        self.assertIn(",TEN,3.30,", row)

    def test_owner_mail_shows_discount_and_delivery_lines(self):
        self.make_code()
        from cards.models import StoreSettings

        StoreSettings.objects.update_or_create(card_id=self.card["id"], defaults={"delivery_fee": Decimal("5.00")})
        mail.outbox.clear()
        res = self.place(discount_code="TEN", address="Street 1")
        self.assertEqual(res.status_code, 201, res.content)
        m = next(m for m in mail.outbox if m.to == ["owner@example.com"] and "New order" in m.subject)
        self.assertIn("TEN", m.body)
        self.assertIn("-QAR 3.30", m.body)
        self.assertIn("QAR 5.00", m.body)
