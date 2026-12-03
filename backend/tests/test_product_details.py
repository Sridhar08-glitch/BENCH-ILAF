"""The product details popup: long description, up to six pictures, options (colour, size, text) with price changes and stock, the
allowed quantity, what visitors see, and ordering with the chosen options (also the one-line "Buy now" order)."""
from rest_framework.test import APIClient

from cards.models import Product
from orders.models import Order

from .base import API, ApiTestCase, png_upload


class DetailsCase(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.person = self.signup("owner@example.com", "Olivia Owner")
        self.buy(self.person, "business")
        self.card = self.published_card(self.person)
        self.url = f"{API}cards/{self.card['id']}/products"
        self.public = f"{API}public/cards/{self.card['public_code']}"

    def make(self, **fields):
        body = {"title": "T-shirt", "price": "50", **fields}
        res = self.person.client.post(self.url, body, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def options(self):
        return [
            {"name": "Colour", "type": "colour", "values": [
                {"label": "Red", "hex": "#ff0000", "price_delta": 0, "stock": 3},
                {"label": "Blue", "hex": "#0000ff", "price_delta": "5", "stock": None},
            ]},
            {"name": "Size", "type": "size", "values": [
                {"label": "S", "price_delta": 0}, {"label": "L", "price_delta": "10.50"},
            ]},
        ]

    def order(self, items, **extra):
        payload = {"items": items, "name": "Vera", "phone": "+974 5555 1234", "consent": True, **extra}
        return APIClient().post(f"{self.public}/orders", payload, format="json")


class ProductFieldsTests(DetailsCase):
    def test_new_fields_have_defaults_and_are_saved(self):
        plain = self.make()
        self.assertEqual((plain["long_description"], plain["images"], plain["options"], plain["min_qty"], plain["max_qty"], plain["sku"]), ("", [], [], 1, None, ""))
        full = self.make(title="Hoodie", long_description="Soft.\nWarm.", options=self.options(), min_qty=2, max_qty=10, sku="HD-1")
        self.assertEqual((full["long_description"], full["min_qty"], full["max_qty"], full["sku"]), ("Soft.\nWarm.", 2, 10, "HD-1"))
        red = full["options"][0]["values"][0]
        self.assertEqual((red["label"], red["hex"], red["price_delta"], red["stock"]), ("Red", "#FF0000", "0.00", 3))
        self.assertTrue(red["id"])
        res = self.person.client.patch(f"{self.url}/{full['id']}", {"max_qty": None, "long_description": "New"}, format="json")
        self.assertEqual((res.data["max_qty"], res.data["long_description"], res.data["min_qty"]), (None, "New", 2))
        self.assertEqual(res.data["options"][0]["values"][0]["id"], red["id"])  # ids survive an edit

    def test_validation(self):
        bad = [
            {"long_description": "x" * 2001},
            {"options": "red"},
            {"options": [{"name": f"G{i}", "type": "text", "values": [{"label": "a"}]} for i in range(4)]},
            {"options": [{"name": "C", "type": "colour", "values": [{"label": "Red"}]}]},
            {"options": [{"name": "C", "type": "colour", "values": [{"label": "Red", "hex": "red"}]}]},
            {"options": [{"name": "S", "type": "size", "values": [{"label": "S", "hex": "#fff000"}]}]},
            {"options": [{"name": "S", "type": "size", "values": [{"label": "S", "price_delta": -1}]}]},
            {"options": [{"name": "S", "type": "size", "values": [{"label": "S"}, {"label": "s"}]}]},
            {"options": [{"name": "S", "type": "size", "values": [{"label": f"v{i}"} for i in range(13)]}]},
            {"options": [{"name": "S", "type": "weird", "values": [{"label": "S"}]}]},
            {"options": [{"name": "S", "type": "size", "values": [{"label": "S", "image_id": "nope"}]}]},
            {"min_qty": 0}, {"max_qty": 0}, {"min_qty": 5, "max_qty": 2}, {"sku": "x" * 41},
        ]
        for body in bad:
            res = self.person.client.post(self.url, {"title": "x", "price": 1, **body}, format="json")
            self.assertEqual(res.status_code, 400, body)

    def test_option_image_must_be_one_of_the_product_pictures(self):
        product = self.make()
        res = self.person.client.post(f"{self.url}/{product['id']}/images", {"file": png_upload()}, format="multipart")
        image_id = res.data["id"]
        opts = [{"name": "Colour", "type": "colour", "values": [{"label": "Red", "hex": "#ff0000", "image_id": image_id}]}]
        res = self.person.client.patch(f"{self.url}/{product['id']}", {"options": opts}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["options"][0]["values"][0]["image_id"], image_id)
        # removing the picture clears the link
        self.person.client.delete(f"{self.url}/{product['id']}/images/{image_id}")
        again = self.person.client.get(self.url).data[0]
        self.assertIsNone(again["options"][0]["values"][0]["image_id"])


class ProductImagesTests(DetailsCase):
    def upload(self, product):
        return self.person.client.post(f"{self.url}/{product['id']}/images", {"file": png_upload()}, format="multipart")

    def test_add_reorder_cover_and_remove(self):
        product = self.make()
        ids = []
        for _ in range(6):
            res = self.upload(product)
            self.assertEqual(res.status_code, 201, res.content)
            ids.append(res.data["id"])
        self.assertTrue(self.person.client.get(f"{self.url}/{product['id']}/images").data[0]["is_cover"])
        self.assertEqual(self.upload(product).status_code, 400)  # the seventh
        res = self.person.client.post(f"{self.url}/{product['id']}/images/reorder", {"ids": list(reversed(ids))}, format="json")
        self.assertEqual([i["id"] for i in res.data], list(reversed(ids)))
        res = self.person.client.patch(f"{self.url}/{product['id']}/images/{ids[2]}", {"cover": True}, format="json")
        self.assertEqual(res.data[0]["id"], ids[2])
        self.assertEqual([i["is_cover"] for i in res.data], [True] + [False] * 5)
        listing = self.person.client.get(self.url).data[0]
        self.assertEqual(listing["image_url"], listing["images"][0]["url"])
        res = self.person.client.delete(f"{self.url}/{product['id']}/images/{ids[2]}")
        self.assertEqual(len(res.data), 5)
        self.assertEqual([i["order"] for i in res.data], [0, 1, 2, 3, 4])
        bad = self.person.client.post(f"{self.url}/{product['id']}/images/reorder", {"ids": ids[:2]}, format="json")
        self.assertEqual(bad.status_code, 400)

    def test_the_old_single_image_call_still_works_as_the_cover(self):
        product = self.make()
        res = self.person.client.post(f"{self.url}/{product['id']}/image", {"file": png_upload()}, format="multipart")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data["image_url"])
        self.assertEqual(len(res.data["images"]), 1)
        again = self.person.client.post(f"{self.url}/{product['id']}/image", {"file": png_upload()}, format="multipart")
        self.assertEqual(len(again.data["images"]), 1)  # replaced, not added
        res = self.person.client.patch(f"{self.url}/{product['id']}", {"image": None}, format="json")
        self.assertIsNone(res.data["image_url"])
        self.assertEqual(res.data["images"], [])

    def test_a_stranger_and_anonymous_cannot_touch_pictures(self):
        product = self.make()
        stranger = self.signup("eve@example.com", "Eve")
        res = stranger.client.post(f"{self.url}/{product['id']}/images", {"file": png_upload()}, format="multipart")
        self.assertEqual(res.status_code, 404)
        res = APIClient().post(f"{self.url}/{product['id']}/images", {"file": png_upload()}, format="multipart")
        self.assertEqual(res.status_code, 401)


class PublicDetailsTests(DetailsCase):
    def test_visitors_see_every_detail_but_no_stock_numbers(self):
        product = self.make(long_description="Soft.", options=self.options(), min_qty=2, max_qty=10, sku="TS-1", stock=7)
        self.person.client.post(f"{self.url}/{product['id']}/images", {"file": png_upload()}, format="multipart")
        res = APIClient().get(f"{self.public}/products")
        item = res.data["products"][0]
        self.assertEqual((item["long_description"], item["min_qty"], item["sku"], item["sold_out"]), ("Soft.", 2, "TS-1", False))
        self.assertEqual(item["max_qty"], 10)  # the options have their own stock, so the product stock does not limit it
        plain = self.make(title="Mug", stock=7, max_qty=10)
        items = {p["id"]: p for p in APIClient().get(f"{self.public}/products").data["products"]}
        self.assertEqual(items[plain["id"]]["max_qty"], 7)  # the stock is lower than the limit set
        self.assertEqual(len(item["images"]), 1)
        self.assertTrue(item["images"][0]["is_cover"])
        value = item["options"][0]["values"][0]
        self.assertEqual(set(value), {"id", "label", "hex", "price_delta", "image_id", "sold_out"})
        self.assertNotIn("stock", item)
        # the public card JSON carries the same product
        self.person.client.post(f"{API}cards/{self.card['id']}/sections", {"kind": "products"}, format="json")
        page = APIClient().get(self.public).data["card"]
        section = next(s for s in page["sections"] if s["kind"] == "products")
        self.assertEqual(section["data"]["items"][0]["options"], item["options"])
        self.assertEqual(section["data"]["items"][0]["long_description"], "Soft.")

    def test_sold_out_follows_the_stock_of_the_product_or_of_a_whole_option(self):
        a = self.make(stock=0)
        b = self.make(options=[{"name": "Size", "type": "size", "values": [{"label": "S", "stock": 0}, {"label": "L", "stock": 0}]}])
        c = self.make(stock=0, options=[{"name": "Size", "type": "size", "values": [{"label": "S", "stock": 2}]}])
        flags = {p["id"]: p["sold_out"] for p in APIClient().get(f"{self.public}/products").data["products"]}
        self.assertEqual((flags[a["id"]], flags[b["id"]], flags[c["id"]]), (True, True, False))


class OptionOrderTests(DetailsCase):
    def test_price_includes_the_deltas_and_the_line_keeps_the_choice(self):
        product = self.make(options=self.options(), sku="TS-1")
        res = self.order([{"product_id": product["id"], "qty": 2, "options": {"Colour": "Blue", "Size": "L"}}])
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["total"], "131.00")  # (50 + 5 + 10.50) x 2
        order = Order.objects.get()
        self.assertEqual(order.items, [{
            "product_id": product["id"], "title": "T-shirt", "unit_price": "65.50", "currency": "QAR", "qty": 2,
            "options": {"Colour": "Blue", "Size": "L"}, "sku": "TS-1",
        }])
        # a later price change does not touch the order
        self.person.client.patch(f"{self.url}/{product['id']}", {"price": 80}, format="json")
        self.assertEqual(Order.objects.get().items[0]["unit_price"], "65.50")

    def test_stock_goes_down_on_the_chosen_value_when_it_has_its_own_stock(self):
        product = self.make(options=self.options(), stock=100)
        res = self.order([{"product_id": product["id"], "qty": 2, "options": {"Colour": "Red", "Size": "S"}}])
        self.assertEqual(res.status_code, 201, res.content)
        row = Product.objects.get(pk=product["id"])
        self.assertEqual(row.options[0]["values"][0]["stock"], 1)
        self.assertEqual(row.stock, 100)  # the value had its own stock: the product's stock is untouched
        res = self.order([{"product_id": product["id"], "qty": 2, "options": {"Colour": "Red", "Size": "S"}}])
        self.assertEqual(res.status_code, 400)  # only 1 red left
        self.assertEqual(Order.objects.count(), 1)

    def test_stock_goes_down_on_the_product_when_the_value_has_no_stock(self):
        product = self.make(options=self.options(), stock=4)
        self.assertEqual(self.order([{"product_id": product["id"], "qty": 3, "options": {"Colour": "Blue", "Size": "S"}}]).status_code, 201)
        self.assertEqual(Product.objects.get(pk=product["id"]).stock, 1)
        self.assertEqual(self.order([{"product_id": product["id"], "qty": 2, "options": {"Colour": "Blue", "Size": "S"}}]).status_code, 400)

    def test_two_lines_of_the_same_product_share_the_stock(self):
        product = self.make(stock=3)
        res = self.order([{"product_id": product["id"], "qty": 2}, {"product_id": product["id"], "qty": 2}])
        self.assertEqual(res.status_code, 400)  # merged into one line of 4
        self.assertEqual(Product.objects.get(pk=product["id"]).stock, 3)
        product = self.make(stock=3, options=[{"name": "Size", "type": "size", "values": [{"label": "S"}, {"label": "L"}]}])
        res = self.order([
            {"product_id": product["id"], "qty": 2, "options": {"Size": "S"}},
            {"product_id": product["id"], "qty": 2, "options": {"Size": "L"}},
        ])
        self.assertEqual(res.status_code, 400)  # two lines, one stock of 3

    def test_options_are_checked_on_the_server(self):
        product = self.make(options=self.options())
        plain = self.make(title="Mug")
        cases = [
            [{"product_id": product["id"], "qty": 1}],  # no choice
            [{"product_id": product["id"], "qty": 1, "options": {"Colour": "Blue"}}],  # a group missing
            [{"product_id": product["id"], "qty": 1, "options": {"Colour": "Green", "Size": "S"}}],  # unknown value
            [{"product_id": product["id"], "qty": 1, "options": {"Colour": "Blue", "Size": "S", "Extra": "x"}}],
            [{"product_id": plain["id"], "qty": 1, "options": {"Colour": "Blue"}}],  # product without options
            [{"product_id": plain["id"], "qty": 1, "options": "red"}],
        ]
        for items in cases:
            self.assertEqual(self.order(items).status_code, 400, items)
        self.assertEqual(Order.objects.count(), 0)

    def test_minimum_and_maximum_quantity(self):
        product = self.make(min_qty=2, max_qty=5)
        for qty, status in ((1, 400), (2, 201), (5, 201), (6, 400)):
            self.assertEqual(self.order([{"product_id": product["id"], "qty": qty}]).status_code, status, qty)

    def test_buy_now_is_a_one_line_order_and_the_other_methods_still_work(self):
        product = self.make(options=self.options())
        for method in ("cod", "whatsapp", "card_later"):
            res = self.order([{"product_id": product["id"], "qty": 1, "options": {"Colour": "Blue", "Size": "S"}}], payment_method=method)
            self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Order.objects.count(), 3)

    def test_a_product_of_another_card_cannot_be_ordered(self):
        other = self.signup("other@example.com", "Other Owner")
        self.buy(other, "business")
        other_card = self.published_card(other)
        theirs = other.client.post(f"{API}cards/{other_card['id']}/products", {"title": "Theirs", "price": 1}, format="json").data
        self.make(title="Mine")  # this card takes orders, but not for the other card's product
        res = self.order([{"product_id": theirs["id"], "qty": 1}])
        self.assertEqual(res.status_code, 400)

    def test_the_owner_sees_the_chosen_options_on_the_order(self):
        product = self.make(options=self.options())
        self.order([{"product_id": product["id"], "qty": 1, "options": {"Colour": "Blue", "Size": "S"}}])
        res = self.person.client.get(f"{API}workspaces/{self.person.ws}/orders")
        self.assertEqual(res.data["results"][0]["items"][0]["options"], {"Colour": "Blue", "Size": "S"})
