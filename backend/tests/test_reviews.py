"""Reviews: a buyer rates a delivered order, the public page shows the averages, the owner answers and hides."""
import time
import uuid
from datetime import timedelta

from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from orders.models import Order
from reviews.models import Review

from .base import API, BIG_RATES
from .test_orders import OrderCase


class ReviewCase(OrderCase):
    def setUp(self):
        super().setUp()
        self.number = self.place().data["number"]
        self.order = Order.objects.get(number=self.number)
        self.url = f"{API}public/orders/{self.number}/review"
        self.anon = APIClient()
        self.base = f"{API}workspaces/{self.person.ws}/reviews"

    def deliver(self):
        self.order.status = "delivered"
        self.order.save()
        mail.outbox.clear()

    def rate(self, **extra):
        payload = {"phone": "+974 5555 1234", "rating": 5, "text": "Lovely coffee", "opened_at": int(time.time() * 1000) - 10000, **extra}
        return self.anon.post(self.url, payload, format="json")

    def owner_mails(self):
        return [m for m in mail.outbox if "owner@example.com" in m.to]


class BuyerTests(ReviewCase):
    def test_only_delivered_orders_can_be_reviewed(self):
        res = self.rate()
        self.assertEqual(res.status_code, 400)
        self.assertIn("order", res.data["error"]["fields"])
        self.assertEqual(Review.objects.count(), 0)

    def test_phone_must_match(self):
        self.deliver()
        self.assertEqual(self.rate(phone="+974 1111 9999").status_code, 404)
        self.assertEqual(self.rate(phone=None).status_code, 404)
        self.assertEqual(self.anon.post(f"{API}public/orders/B-NOPE22/review", {"phone": "55551234", "rating": 5}, format="json").status_code, 404)

    def test_review_is_saved_with_first_name_only(self):
        self.deliver()
        res = self.rate(title="Great", product_ratings={self.coffee["id"]: 5, self.tea["id"]: 3})
        self.assertEqual(res.status_code, 201, res.content)
        review = Review.objects.get()
        self.assertEqual((review.rating, review.title, review.buyer_name, review.status), (5, "Great", "Visitor", "visible"))
        self.assertEqual(review.product_ratings, {self.coffee["id"]: 5, self.tea["id"]: 3})
        status = self.anon.get(f"{API}public/orders/{self.number}", {"phone": "55551234"}).data
        self.assertEqual(status["review"]["rating"], 5)
        self.assertTrue(status["review"]["can_edit"])

    def test_bad_values_are_refused(self):
        self.deliver()
        for extra in ({"rating": 0}, {"rating": 6}, {"rating": "5"}, {"rating": True}, {"text": "x" * 601}, {"title": "x" * 61},
                      {"product_ratings": {"not-in-order": 4}}, {"product_ratings": {self.coffee["id"]: 9}}, {"product_ratings": [1]}):
            self.assertEqual(self.rate(**extra).status_code, 400, extra)
        self.assertEqual(Review.objects.count(), 0)

    def test_one_per_order_and_seven_day_update_window(self):
        self.deliver()
        self.assertEqual(self.rate().status_code, 201)
        self.assertEqual(self.rate(rating=2, text="Changed my mind").status_code, 200)
        self.assertEqual(Review.objects.count(), 1)
        self.assertEqual(Review.objects.get().rating, 2)
        Review.objects.update(created_at=timezone.now() - timedelta(days=8))
        res = self.rate(rating=4)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Review.objects.get().rating, 2)
        self.assertFalse(self.anon.get(f"{API}public/orders/{self.number}", {"phone": "55551234"}).data["review"]["can_edit"])

    def test_owner_is_mailed_once(self):
        self.deliver()
        self.rate()
        sent = self.owner_mails()
        self.assertEqual(len(sent), 1)
        self.assertIn("Rating: 5 out of 5", sent[0].body)
        self.assertNotIn("+974", sent[0].body)
        self.assertNotIn("vera@example.com", sent[0].body)
        self.assertNotIn("Vera", sent[0].body)
        self.rate(rating=3)  # an update does not mail again
        self.assertEqual(len(self.owner_mails()), 1)

    def test_preference_switches_the_mail_off(self):
        url = f"{API}workspaces/{self.person.ws}/notification-preferences"
        self.assertTrue(self.person.client.get(url).data["review_email"])
        self.assertFalse(self.person.client.patch(url, {"review_email": False}, format="json").data["review_email"])
        self.deliver()
        self.rate()
        self.assertEqual(self.owner_mails(), [])

    def test_delivered_mail_has_the_rate_link(self):
        url = f"{API}workspaces/{self.person.ws}/orders/{self.order.id}"
        self.person.client.patch(url, {"status": "delivered"}, format="json")
        mailed = next(m for m in mail.outbox if "vera@example.com" in m.to and "delivered" in m.subject)
        self.assertIn(f"/order/{self.number}?phone=", mailed.body)
        self.assertIn("Rate your order", mailed.body)

    @override_settings(LEAD_MIN_FILL_SECONDS=3)
    def test_too_fast_is_refused(self):
        self.deliver()
        res = self.anon.post(self.url, {"phone": "55551234", "rating": 5}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["error"]["code"], "too_fast")

    def test_honeypot_pretends_success(self):
        self.deliver()
        self.assertEqual(self.rate(website_url="http://spam.example").status_code, 201)
        self.assertEqual(Review.objects.count(), 0)

    def test_throttle(self):
        self.deliver()
        with override_settings(ILAF_THROTTLE_RATES={**BIG_RATES, "public_review": "1/min"}):
            cache.clear()
            self.assertEqual(self.rate().status_code, 201)
            self.assertEqual(self.rate().status_code, 429)


class PublicDisplayTests(ReviewCase):
    def setUp(self):
        super().setUp()
        self.deliver()
        self.rate(product_ratings={self.coffee["id"]: 4})
        self.code = self.card["public_code"]

    def test_products_json_has_ratings(self):
        data = self.anon.get(f"{API}public/cards/{self.code}/products").data
        self.assertEqual(data["rating"], {"average": 5.0, "count": 1})
        by = {p["id"]: p["rating"] for p in data["products"]}
        self.assertEqual(by[self.coffee["id"]], {"average": 4.0, "count": 1})
        self.assertEqual(by[self.tea["id"]], {"average": 0, "count": 0})

    def test_hidden_reviews_are_left_out_of_averages(self):
        Review.objects.update(status="hidden")
        data = self.anon.get(f"{API}public/cards/{self.code}/products").data
        self.assertEqual(data["rating"]["count"], 0)
        self.assertEqual(next(p for p in data["products"] if p["id"] == self.coffee["id"])["rating"]["count"], 0)
        self.assertEqual(self.anon.get(f"{API}public/cards/{self.code}/reviews").data["reviews"], [])

    def test_public_list_shows_only_safe_fields(self):
        data = self.anon.get(f"{API}public/cards/{self.code}/reviews").data
        self.assertEqual(data["rating"], {"average": 5.0, "count": 1})
        row = data["reviews"][0]
        self.assertEqual(set(row), {"id", "name", "rating", "title", "text", "owner_reply", "replied_at", "created_at", "verified_purchase"})
        self.assertEqual(row["name"], "Visitor")
        self.assertTrue(row["verified_purchase"])
        text = str(data)
        for secret in ("Vera", "5555", "vera@example.com", self.number):
            self.assertNotIn(secret, text)

    def test_only_five_latest(self):
        for n in range(6):
            order = Order.objects.get(pk=self.order.pk)
            order.pk, order.id, order.number = None, uuid.uuid4(), f"B-TEST{n}2"
            order._state.adding = True
            order.save()
            Review.objects.create(order=order, card=order.card, workspace=order.workspace, rating=3, buyer_name="Z")
        self.assertEqual(len(self.anon.get(f"{API}public/cards/{self.code}/reviews").data["reviews"]), 5)


class OwnerTests(ReviewCase):
    def setUp(self):
        super().setUp()
        self.deliver()
        self.rate(rating=4)
        self.review = Review.objects.get()
        self.url_one = f"{self.base}/{self.review.id}"

    def test_list_summary_and_filters(self):
        res = self.person.client.get(self.base)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["count"], 1)
        self.assertEqual(res.data["summary"]["average"], 4.0)
        self.assertEqual(res.data["summary"]["distribution"], {"1": 0, "2": 0, "3": 0, "4": 1, "5": 0})
        row = res.data["results"][0]
        self.assertEqual((row["order_number"], row["name"], row["status"]), (self.number, "Visitor", "visible"))
        self.assertEqual(self.person.client.get(self.base, {"filter": "needs_reply"}).data["count"], 1)
        self.assertEqual(self.person.client.get(self.base, {"filter": "hidden"}).data["count"], 0)
        self.assertEqual(self.person.client.get(self.base, {"filter": "bogus"}).status_code, 400)

    def test_reply_and_hide(self):
        res = self.person.client.patch(self.url_one, {"reply": "Thank you!"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["owner_reply"], "Thank you!")
        self.assertIsNotNone(res.data["replied_at"])
        self.assertEqual(self.person.client.get(self.base, {"filter": "needs_reply"}).data["count"], 0)
        self.assertEqual(self.person.client.patch(self.url_one, {"reply": "x" * 401}, format="json").status_code, 400)
        self.assertEqual(self.person.client.patch(self.url_one, {"status": "hidden"}, format="json").data["status"], "hidden")
        self.assertEqual(self.person.client.get(self.base).data["summary"]["count"], 0)
        self.assertEqual(self.person.client.patch(self.url_one, {"status": "nope"}, format="json").status_code, 400)
        self.assertEqual(self.person.client.patch(self.url_one, {}, format="json").status_code, 400)
        self.assertIsNone(self.person.client.patch(self.url_one, {"reply": ""}, format="json").data["replied_at"])

    def test_reply_shows_on_the_public_page(self):
        self.person.client.patch(self.url_one, {"reply": "Thank you!"}, format="json")
        data = self.anon.get(f"{API}public/cards/{self.card['public_code']}/reviews").data
        self.assertEqual(data["reviews"][0]["owner_reply"], "Thank you!")

    def test_other_workspaces_and_strangers_are_shut_out(self):
        other = self.signup("other@example.com", "Other Owner")
        self.buy(other, "business")
        self.assertEqual(other.client.get(self.base).status_code, 404)
        self.assertEqual(other.client.get(f"{API}workspaces/{other.ws}/reviews").data["count"], 0)
        self.assertEqual(other.client.patch(f"{API}workspaces/{other.ws}/reviews/{self.review.id}", {"status": "hidden"}, format="json").status_code, 404)
        self.assertEqual(other.client.patch(self.url_one, {"status": "hidden"}, format="json").status_code, 404)
        self.assertEqual(APIClient().get(self.base).status_code, 401)
        self.assertEqual(Review.objects.get().status, "visible")
