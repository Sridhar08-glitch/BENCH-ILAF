"""Store settings (delivery fee, minimum, pickup only, note, closed), the stock label and the sales report."""
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone
from rest_framework.test import APIClient

from cards.models import Product, StoreSettings
from orders.models import Order

from .base import API, body
from .test_orders import OrderCase


# What the restaurant-mode fields say for a shop that never switched them on.
SHOP_VENUE = {
    "venue_mode": "shop", "dine_in_enabled": False, "pickup_enabled": True, "delivery_enabled": True, "table_ordering": True,
    "call_waiter_enabled": False, "prep_time_minutes": 0, "service_note": "", "enforce_hours": False,
}


class StoreSettingsTests(OrderCase):
    def setUp(self):
        super().setUp()
        self.settings_url = f"{API}cards/{self.card['id']}/store-settings"

    def put(self, **values):
        return self.person.client.put(self.settings_url, values, format="json")

    def test_defaults_and_owner_update(self):
        res = self.person.client.get(self.settings_url)
        self.assertEqual(res.data, {"delivery_fee": "0.00", "min_order": "0.00", "pickup_only": False, "checkout_note": "", "closed": False, "closed_message": "", "instagram_posts": [], **SHOP_VENUE})
        res = self.put(delivery_fee="5", min_order="20.5", checkout_note="Ring twice", closed_message="Back Sunday")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["delivery_fee"], res.data["min_order"], res.data["checkout_note"]), ("5.00", "20.50", "Ring twice"))
        # Fields not sent keep their value.
        self.assertEqual(self.put(pickup_only=True).data["delivery_fee"], "5.00")

    def test_bad_values_are_refused(self):
        for bad in ({"delivery_fee": "-1"}, {"delivery_fee": "abc"}, {"min_order": True}, {"pickup_only": "yes"}, {"checkout_note": "x" * 201}, {"closed_message": 5}):
            self.assertEqual(self.put(**bad).status_code, 400, bad)
        self.assertFalse(StoreSettings.objects.exists())

    def test_a_stranger_cannot_read_or_write(self):
        stranger = self.signup("stranger@example.com", "Stranger")
        self.assertIn(stranger.client.get(self.settings_url).status_code, (403, 404))
        self.assertIn(stranger.client.put(self.settings_url, {"delivery_fee": "1"}, format="json").status_code, (403, 404))

    def test_instagram_posts_are_normalised_and_checked(self):
        res = self.put(instagram_posts=[
            "https://instagram.com/p/AbC_123-x/?igsh=zzz", "https://www.instagram.com/reel/REEL12345/", "https://www.instagram.com/shop.name/p/AbC_123-x/",
            "https://www.instagram.com/tv/TV12345/",
        ])
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["instagram_posts"], [
            "https://www.instagram.com/p/AbC_123-x/", "https://www.instagram.com/reel/REEL12345/", "https://www.instagram.com/p/TV12345/",
        ])
        self.assertEqual(self.person.client.get(self.settings_url).data["instagram_posts"], res.data["instagram_posts"])
        # Other fields leave the posts alone; null clears them.
        self.assertEqual(self.put(closed=True).data["instagram_posts"], res.data["instagram_posts"])
        self.assertEqual(self.put(instagram_posts=None).data["instagram_posts"], [])

    def test_bad_instagram_posts_are_refused(self):
        bad_links = [
            "http://www.instagram.com/p/ABCDE12/", "https://evil.com/p/ABCDE12/", "https://www.instagram.com.evil.com/p/ABCDE12/",
            "https://instagram.com@evil.com/p/ABCDE12/", "https://www.instagram.com/shop/", "https://www.instagram.com/p/AB/", 5, "",
            "javascript:alert(1)", "https://www.instagram.com/stories/x/12345678/",
        ]
        for link in bad_links:
            res = self.put(instagram_posts=[link])
            self.assertEqual(res.status_code, 400, link)
            self.assertIn("instagram_posts", res.data["fields"] if "fields" in res.data else res.content.decode())
        self.assertEqual(self.put(instagram_posts="https://www.instagram.com/p/ABCDE12/").status_code, 400)
        self.assertFalse(StoreSettings.objects.exists())

    def test_instagram_posts_limit_and_duplicates(self):
        codes = [f"https://www.instagram.com/p/POST{i}AAA/" for i in range(7)]
        self.assertEqual(self.put(instagram_posts=codes).status_code, 400)
        self.assertEqual(self.put(instagram_posts=codes[:6]).status_code, 200)
        # Duplicates do not count towards the limit.
        res = self.put(instagram_posts=codes[:6] + [codes[0], codes[1] + "?x=1"])
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(len(res.data["instagram_posts"]), 6)

    def test_instagram_posts_are_public_and_only_managers_write(self):
        link = "https://www.instagram.com/p/ABCDE12/"
        self.put(instagram_posts=[link])
        pub = APIClient().get(f"{API}public/cards/{self.card['public_code']}/products").data["store"]
        self.assertEqual(pub["instagram_posts"], [link])
        stranger = self.signup("stranger2@example.com", "Stranger")
        res = stranger.client.put(self.settings_url, {"instagram_posts": []}, format="json")
        self.assertIn(res.status_code, (403, 404))
        self.assertEqual(StoreSettings.objects.get().instagram_posts, [link])

    def test_public_info_has_the_settings(self):
        self.put(delivery_fee="4", min_order="10", checkout_note="Cash only", closed=True)
        data = APIClient().get(f"{API}public/cards/{self.card['public_code']}/products").data["store"]
        self.assertEqual(data["delivery_fee"], "4.00")
        self.assertEqual((data["min_order"], data["note"], data["closed"]), ("10.00", "Cash only", True))
        self.assertTrue(data["closed_message"])  # a default text when the owner wrote none

    def test_delivery_fee_is_added_and_stored(self):
        self.put(delivery_fee="7.50")
        res = self.place(address="Street 1")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["total"], "40.50")
        order = Order.objects.get()
        self.assertEqual((order.subtotal, order.delivery_fee, order.total), (Decimal("33.00"), Decimal("7.50"), Decimal("40.50")))
        owner_view = self.person.client.get(f"{API}workspaces/{self.person.ws}/orders").data["results"][0]
        self.assertEqual((owner_view["subtotal"], owner_view["delivery_fee"], owner_view["total"]), ("33.00", "7.50", "40.50"))
        status = APIClient().get(f"{API}public/orders/{order.number}", {"phone": "+974 5555 1234"}).data
        self.assertEqual((status["delivery_fee"], status["total"]), ("7.50", "40.50"))

    def test_free_delivery_and_old_orders(self):
        self.assertEqual(self.place().data["total"], "33.00")
        self.assertEqual(Order.objects.get().delivery_fee, Decimal("0"))
        # An order saved before this feature has fee 0 and total = subtotal; changing the settings later does not touch it.
        old = Order.objects.get()
        self.put(delivery_fee="9", min_order="500", closed=True)
        old.refresh_from_db()
        self.assertEqual((old.delivery_fee, old.total), (Decimal("0"), Decimal("33.00")))
        row = self.person.client.get(f"{API}workspaces/{self.person.ws}/orders/{old.id}").data
        self.assertEqual((row["delivery_fee"], row["total"]), ("0.00", "33.00"))

    def test_minimum_is_checked_on_the_items_without_the_fee(self):
        self.put(delivery_fee="50", min_order="34")
        res = self.place()  # 33.00 of items
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["error"]["code"], "below_minimum_order")
        self.assertEqual(Order.objects.count(), 0)
        self.assertEqual(Product.objects.get(pk=self.tea["id"]).stock, 5)  # nothing was taken
        self.assertEqual(self.place(items=[{"product_id": self.coffee["id"], "qty": 3}]).status_code, 201)  # 37.50

    def test_closed_shop_refuses(self):
        self.put(closed=True, closed_message="Closed for Eid")
        res = self.place()
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.data["error"]["code"], "store_closed")
        self.assertEqual(Order.objects.count(), 0)
        self.assertEqual(Product.objects.get(pk=self.tea["id"]).stock, 5)
        self.put(closed=False)
        self.assertEqual(self.place().status_code, 201)

    def test_pickup_only_has_no_fee_and_no_address(self):
        self.put(delivery_fee="9", pickup_only=True)
        res = self.place(address="Somewhere")
        self.assertEqual(res.status_code, 201, res.content)
        order = Order.objects.get()
        self.assertEqual((order.delivery_fee, order.total, order.address), (Decimal("0"), Decimal("33.00"), ""))
        public = APIClient().get(f"{API}public/cards/{self.card['public_code']}/products").data["store"]
        self.assertEqual((public["pickup_only"], public["delivery_fee"]), (True, "0.00"))

    def test_csv_has_the_fee_column(self):
        self.put(delivery_fee="2")
        self.place()
        text = body(self.person.client.get(f"{API}workspaces/{self.person.ws}/orders/export")).decode("utf-8")
        self.assertIn("subtotal,discount_code,discount_amount,delivery_fee,total", text.splitlines()[0])
        self.assertIn("33.00,,0.00,2.00,35.00", text.splitlines()[1])


class StockLabelTests(OrderCase):
    def public(self):
        items = APIClient().get(f"{API}public/cards/{self.card['public_code']}/products").data["products"]
        return {p["title"]: p for p in items}

    def test_low_stock_and_sold_out(self):
        items = self.public()
        self.assertEqual((items["Tea"]["stock_left"], items["Tea"]["sold_out"]), (5, False))
        self.assertIsNone(items["Coffee"]["stock_left"])  # unlimited
        Product.objects.filter(pk=self.tea["id"]).update(stock=6)
        self.assertIsNone(self.public()["Tea"]["stock_left"])
        Product.objects.filter(pk=self.tea["id"]).update(stock=0)
        tea = self.public()["Tea"]
        self.assertEqual((tea["stock_left"], tea["sold_out"]), (None, True))


class SalesReportTests(OrderCase):
    def setUp(self):
        super().setUp()
        self.report_url = f"{API}workspaces/{self.person.ws}/orders/report"

    def make(self, items, days=0, status="new"):
        res = self.place(items=items)
        self.assertEqual(res.status_code, 201, res.content)
        order = Order.objects.get(number=res.data["number"])
        Order.objects.filter(pk=order.pk).update(status=status, created_at=timezone.now() - timedelta(days=days, minutes=1))
        return order

    def test_numbers(self):
        coffee, tea = self.coffee["id"], self.tea["id"]
        self.make([{"product_id": coffee, "qty": 2}], days=0)  # 25.00
        self.make([{"product_id": coffee, "qty": 1}, {"product_id": tea, "qty": 2}], days=3)  # 28.50
        self.make([{"product_id": coffee, "qty": 4}], days=1, status="cancelled")  # 50.00, not in revenue
        self.make([{"product_id": coffee, "qty": 1}], days=20, status="delivered")  # 12.50, in 30 and 90 days
        self.make([{"product_id": coffee, "qty": 1}], days=60)  # 12.50, in 90 days only
        r7 = self.person.client.get(self.report_url, {"days": 7}).data
        self.assertEqual((r7["orders"], r7["counted_orders"], r7["revenue"], r7["average_order"]), (3, 2, "53.50", "26.75"))
        self.assertEqual(r7["by_status"], {"new": 2, "confirmed": 0, "ready": 0, "delivered": 0, "cancelled": 1})
        self.assertEqual(len(r7["per_day"]), 7)
        self.assertEqual(sum(Decimal(d["revenue"]) for d in r7["per_day"]), Decimal("53.50"))
        self.assertEqual([(p["title"], p["qty"], p["revenue"]) for p in r7["top_products"]], [("Coffee", 3, "37.50"), ("Tea", 2, "16.00")])
        self.assertEqual(r7["currency"], "QAR")
        r30 = self.person.client.get(self.report_url, {"days": 30}).data
        self.assertEqual((r30["orders"], r30["revenue"], len(r30["per_day"])), (4, "66.00", 30))
        self.assertEqual(r30["by_status"]["delivered"], 1)
        r90 = self.person.client.get(self.report_url, {"days": 90}).data
        self.assertEqual((r90["orders"], r90["revenue"], r90["average_order"]), (5, "78.50", "19.62"))

    def test_revenue_includes_the_delivery_fee(self):
        StoreSettings.objects.create(card_id=self.card["id"], delivery_fee=Decimal("3"))
        self.make([{"product_id": self.coffee["id"], "qty": 1}])
        self.assertEqual(self.person.client.get(self.report_url).data["revenue"], "15.50")

    def test_empty_and_bad_days(self):
        r = self.person.client.get(self.report_url).data  # 30 days by default
        self.assertEqual((r["days"], r["orders"], r["revenue"], r["average_order"], r["top_products"], r["currency"]), (30, 0, "0.00", "0.00", [], None))
        self.assertEqual(self.person.client.get(self.report_url, {"days": 14}).status_code, 400)
        self.assertEqual(self.person.client.get(self.report_url, {"days": "x"}).status_code, 400)

    def test_only_managers_and_never_other_companies(self):
        self.make([{"product_id": self.coffee["id"], "qty": 1}])
        stranger = self.signup("stranger@example.com", "Stranger")
        self.assertEqual(stranger.client.get(self.report_url).status_code, 404)
        own = stranger.client.get(f"{API}workspaces/{stranger.ws}/orders/report")
        self.assertEqual(own.data["orders"], 0)
        self.assertEqual(APIClient().get(self.report_url).status_code, 401)
