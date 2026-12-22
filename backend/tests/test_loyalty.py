"""Loyalty points, saved baskets, the after-delivery mail, labels, broadcasts and quick replies of a shop."""
import time
from datetime import timedelta
from decimal import Decimal

from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from orders import automation, loyalty
from orders.models import AbandonedBasket, Broadcast, CustomerLabel, DiscountCode, LoyaltyEntry, Order, QuickReply

from .base import API, BIG_RATES
from .test_orders import OrderCase


class ShopCase(OrderCase):
    def setUp(self):
        super().setUp()
        self.auto_url = f"{API}cards/{self.card['id']}/shop-automation"
        self.ws_url = f"{API}workspaces/{self.person.ws}/"
        self.code = self.card["public_code"]

    def turn_on(self, **values):
        body = {"loyalty_enabled": True, "points_per_unit": "1", "reward_points": 20, "reward_value": "5", **values}
        res = self.person.client.put(self.auto_url, body, format="json")
        self.assertEqual(res.status_code, 200, res.content)

    def set_status(self, order, status):
        res = self.person.client.patch(f"{self.ws_url}orders/{order.id}", {"status": status}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        order.refresh_from_db()

    def new_order(self, **extra):
        res = self.place(**extra)
        self.assertEqual(res.status_code, 201, res.content)
        return Order.objects.get(number=res.data["number"])

    def balance(self):
        return loyalty.balance(self.card["id"], "55551234")

    def check(self, phone, **extra):
        body = {"phone": phone, "opened_at": int(time.time() * 1000) - 10000, **extra}
        return APIClient().post(f"{API}public/cards/{self.code}/loyalty-check", body, format="json")

    def give(self, points):
        LoyaltyEntry.objects.create(
            workspace_id=self.person.ws, card_id=self.card["id"], phone_key="55551234", points=points, reason="adjust", note="test",
        )


class LoyaltyEarnTests(ShopCase):
    def test_settings_are_checked_and_default_off(self):
        self.assertFalse(self.person.client.get(self.auto_url).data["loyalty_enabled"])
        for bad in ({"points_per_unit": "0"}, {"reward_points": 0}, {"reward_value": "-1"}, {"loyalty_enabled": "yes"}, {"followup_discount_code": "NOPE"}):
            self.assertEqual(self.person.client.put(self.auto_url, bad, format="json").status_code, 400, bad)
        self.turn_on()
        self.assertEqual(self.person.client.get(self.auto_url).data["reward_points"], 20)

    def test_points_are_earned_once_when_delivered(self):
        self.turn_on()
        order = self.new_order()  # total 33.00
        self.assertEqual(self.balance(), 0)
        self.set_status(order, "confirmed")
        self.assertEqual(self.balance(), 0)
        self.set_status(order, "delivered")
        self.assertEqual(self.balance(), 33)
        self.assertEqual(loyalty.earn_for_order(order), 0)  # a second call adds nothing
        self.assertEqual(self.balance(), 33)
        status = APIClient().get(f"{API}public/orders/{order.number}", {"phone": "55551234"}).data
        self.assertEqual((status["points"]["earned"], status["points"]["balance"]), (33, 33))

    def test_cancelled_orders_earn_nothing_and_off_means_nothing(self):
        self.turn_on()
        order = self.new_order()
        self.set_status(order, "cancelled")
        self.assertEqual(self.balance(), 0)
        self.turn_on(loyalty_enabled=False)
        other = self.new_order()
        self.set_status(other, "delivered")
        self.assertEqual(self.balance(), 0)

    def test_delivered_mail_has_one_points_line(self):
        self.turn_on()
        order = self.new_order()
        mail.outbox.clear()
        self.set_status(order, "delivered")
        text = next(m for m in mail.outbox if m.to == ["vera@example.com"]).body
        self.assertIn("33 points", text)

    def test_points_per_unit_rounds_down(self):
        self.turn_on(points_per_unit="1.5")
        order = self.new_order()
        self.set_status(order, "delivered")
        self.assertEqual(self.balance(), 49)  # 33 x 1.5 = 49.5


class LoyaltyRedeemTests(ShopCase):
    def test_redeem_takes_points_and_discount(self):
        self.turn_on()
        self.give(50)
        order = self.new_order(use_points=True)
        self.assertEqual((order.points_used, order.discount_amount, order.total), (20, Decimal("5.00"), Decimal("28.00")))
        self.assertEqual(self.balance(), 30)
        self.assertEqual(order.discount_code, "POINTS")

    def test_not_enough_points_and_off_are_refused(self):
        self.turn_on()
        self.give(10)
        res = self.place(use_points=True)
        self.assertEqual(res.status_code, 400)
        self.assertIn("use_points", res.data["error"]["fields"])
        self.assertEqual(Order.objects.count(), 0)
        self.assertEqual(self.balance(), 10)
        self.turn_on(loyalty_enabled=False)
        self.assertEqual(self.place(use_points=True).status_code, 400)

    def test_balance_cannot_go_negative_when_two_orders_want_it(self):
        self.turn_on()
        self.give(25)
        self.assertEqual(self.place(use_points=True).status_code, 201)
        self.assertEqual(self.place(use_points=True).status_code, 400)  # 5 left, a reward costs 20
        self.assertEqual(self.balance(), 5)

    def test_not_together_with_a_discount_code(self):
        self.turn_on()
        self.give(50)
        DiscountCode.objects.create(card_id=self.card["id"], code="TEN", kind="percent", value=10)
        res = self.place(use_points=True, discount_code="TEN")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.balance(), 50)
        self.assertEqual(DiscountCode.objects.get(code="TEN").used, 0)  # the failed order did not use the code up

    def test_cancel_returns_points_once(self):
        self.turn_on()
        self.give(50)
        order = self.new_order(use_points=True)
        self.assertEqual(self.balance(), 30)
        self.set_status(order, "cancelled")
        self.assertEqual(self.balance(), 50)
        self.assertFalse(loyalty.give_back_points(order))
        self.assertEqual(self.balance(), 50)

    def test_delivered_order_that_used_points_earns_on_what_was_paid(self):
        self.turn_on()
        self.give(50)
        order = self.new_order(use_points=True)
        self.set_status(order, "delivered")
        self.assertEqual(self.balance(), 30 + 28)

    def test_owner_adjust_is_logged_and_never_below_zero(self):
        self.turn_on()
        self.give(10)
        url = f"{self.ws_url}customers/55551234/loyalty-adjust"
        self.new_order()
        res = self.person.client.post(url, {"card_id": self.card["id"], "points": -50, "note": "oops"}, format="json")
        self.assertEqual(res.status_code, 400)
        res = self.person.client.post(url, {"card_id": self.card["id"], "points": 15, "note": "Gift"}, format="json")
        self.assertEqual((res.status_code, res.data["balance"]), (201, 25))
        self.assertEqual(self.person.client.post(url, {"card_id": self.card["id"], "points": 5}, format="json").status_code, 400)  # needs a reason
        entry = LoyaltyEntry.objects.filter(reason="adjust").order_by("-created_at").first()
        self.assertEqual((entry.points, entry.note, entry.by_user.email), (15, "Gift", "owner@example.com"))
        detail = self.person.client.get(f"{self.ws_url}customers/55551234").data
        self.assertEqual(detail["loyalty"][0]["balance"], 25)
        self.assertEqual(detail["loyalty"][0]["history"][0]["note"], "Gift")


class LoyaltyCheckTests(ShopCase):
    def test_same_answer_for_unknown_and_known_phones_without_names(self):
        self.turn_on()
        self.give(30)
        self.new_order()
        known, unknown = self.check("+974 5555 1234"), self.check("+974 9999 0000")
        self.assertEqual(known.status_code, unknown.status_code)
        self.assertEqual(set(known.data), set(unknown.data))
        self.assertEqual((known.data["balance"], known.data["can_redeem"], known.data["reward_value"]), (30, True, "5.00"))
        self.assertEqual((unknown.data["balance"], unknown.data["can_redeem"]), (0, False))
        self.assertNotIn("Vera", str(known.data))
        self.assertEqual(self.check("12").data["balance"], 0)  # a number too short is not an error either

    @override_settings(LEAD_MIN_FILL_SECONDS=3)
    def test_protections(self):
        self.turn_on()
        url = f"{API}public/cards/{self.code}/loyalty-check"
        fast = APIClient().post(url, {"phone": "55551234", "opened_at": int(time.time() * 1000)}, format="json")
        self.assertEqual(fast.status_code, 400)
        self.assertEqual(APIClient().post(url, {"phone": "55551234"}, format="json").status_code, 400)
        bot = self.check("55551234", website_url="http://spam.example")
        self.assertEqual((bot.status_code, bot.data["balance"]), (200, 0))
        with override_settings(ILAF_THROTTLE_RATES={**BIG_RATES, "public_loyalty": "1/min"}):
            cache.clear()
            self.assertEqual(self.check("55551234").status_code, 200)
            self.assertEqual(self.check("55551234").status_code, 429)

    def test_off_card_answers_zero(self):
        res = self.check("55551234")
        self.assertEqual((res.status_code, res.data["enabled"], res.data["balance"]), (200, False, 0))


class BasketTests(ShopCase):
    def save(self, email="buyer@example.com", **extra):
        body = {
            "email": email, "items": [{"product_id": self.coffee["id"], "qty": 2}], "consent": True,
            "opened_at": int(time.time() * 1000) - 10000, **extra,
        }
        return APIClient().post(f"{API}public/cards/{self.code}/basket-reminder", body, format="json")

    def age(self, hours):
        AbandonedBasket.objects.update(created_at=timezone.now() - timedelta(hours=hours))

    def test_save_needs_consent_and_a_good_email_and_keeps_ids_only(self):
        self.assertEqual(self.save(consent=False).status_code, 400)
        self.assertEqual(self.save(email="nope").status_code, 400)
        self.assertEqual(self.save(website_url="x").status_code, 201)
        self.assertEqual(AbandonedBasket.objects.count(), 0)
        self.assertEqual(self.save().status_code, 201)
        basket = AbandonedBasket.objects.get()
        self.assertEqual(basket.items, [{"product_id": self.coffee["id"], "qty": 2}])

    def test_at_most_three_per_email_and_card(self):
        for _ in range(5):
            self.save()
        self.assertEqual(AbandonedBasket.objects.filter(email="buyer@example.com").count(), 3)

    def test_reminder_windows_and_once(self):
        self.save()
        self.assertEqual(automation.send_basket_reminders(), 0)  # too fresh
        self.age(3)
        mail.outbox.clear()
        self.assertEqual(automation.send_basket_reminders(), 1)
        self.assertEqual(automation.send_basket_reminders(), 0)  # once
        sent = mail.outbox[0]
        self.assertEqual(sent.to, ["buyer@example.com"])
        self.assertIn("?basket=", sent.body)
        self.assertIn("/shop/unsubscribe?token=", sent.body)
        self.assertIn("List-Unsubscribe", sent.extra_headers)
        self.save("late@example.com")
        self.age(30)  # past 24 hours: no reminder any more
        self.assertEqual(automation.send_basket_reminders(), 0)

    def test_old_baskets_are_deleted_after_14_days(self):
        self.save()
        self.age(24 * 15)
        automation.send_basket_reminders()
        self.assertEqual(AbandonedBasket.objects.count(), 0)

    def test_skipped_when_ordered_opted_out_or_switched_off(self):
        self.save("vera@example.com")
        self.save("out@example.com")
        self.save("off@example.com")
        self.age(3)
        self.new_order()  # vera@example.com orders after saving
        mail.outbox.clear()
        automation.set_optout(self.person.ws, "out@example.com", True)
        self.person.client.put(self.auto_url, {"basket_reminders_enabled": False}, format="json")
        self.assertEqual(automation.send_basket_reminders(), 0)
        self.person.client.put(self.auto_url, {"basket_reminders_enabled": True}, format="json")
        self.assertEqual(automation.send_basket_reminders(), 1)  # only off@example.com is left
        self.assertEqual(mail.outbox[0].to, ["off@example.com"])
        before = AbandonedBasket.objects.filter(email="out@example.com").count()
        self.assertEqual(self.save("out@example.com").status_code, 201)
        self.assertEqual(AbandonedBasket.objects.filter(email="out@example.com").count(), before)  # not stored again

    def test_arabic_reminder(self):
        self.save()
        AbandonedBasket.objects.update(locale="ar")
        self.age(3)
        mail.outbox.clear()
        automation.send_basket_reminders()
        self.assertRegex(mail.outbox[0].subject, "[؀-ۿ]")

    def test_restore_token(self):
        self.save()
        basket = AbandonedBasket.objects.get()
        url = f"{API}public/cards/{self.code}/basket"
        token = automation.basket_token(basket)
        res = APIClient().get(url, {"token": token})
        self.assertEqual((res.status_code, res.data["items"]), (200, [{"product_id": self.coffee["id"], "qty": 2}]))
        self.assertEqual(APIClient().get(url, {"token": token + "x"}).status_code, 404)
        self.assertEqual(APIClient().get(url, {"token": "junk"}).status_code, 404)
        self.assertEqual(APIClient().get(url).status_code, 404)

    def test_recovered_counts_for_the_owner_without_addresses(self):
        self.save("vera@example.com")
        self.age(3)
        automation.send_basket_reminders()
        self.new_order()
        self.assertIsNotNone(AbandonedBasket.objects.get().recovered_at)
        res = self.person.client.get(f"{self.ws_url}orders/report", {"days": 7})
        self.assertEqual(res.data["baskets"], {"sent": 1, "recovered": 1})
        self.assertNotIn("vera@example.com", str(res.data))

    def test_unsubscribe_link_works(self):
        url = automation.unsubscribe_url(self.person.ws, "Buyer@Example.com")
        path = url.split("/api/v1/", 1)[1]
        self.assertIn("unsubscribed", APIClient().get(f"{API}{path}").content.decode().lower())
        self.assertTrue(automation.opted_out(self.person.ws, "buyer@example.com"))
        self.assertIn("not valid", APIClient().get(f"{API}public/shop/unsubscribe?token=bad").content.decode())


class FollowupTests(ShopCase):
    def deliver(self, days_ago):
        order = self.new_order()
        self.set_status(order, "delivered")
        Order.objects.filter(pk=order.pk).update(delivered_at=timezone.now() - timedelta(days=days_ago))
        return order

    def test_after_three_days_once_with_rating_link_and_code(self):
        self.person.client.post(f"{API}cards/{self.card['id']}/discount-codes", {"code": "THANKS", "kind": "percent", "value": "10"}, format="json")
        body = {"followup_enabled": True, "followup_discount_code": "THANKS", "followup_text": "Thanks a lot!"}
        self.assertEqual(self.person.client.put(self.auto_url, body, format="json").status_code, 200)
        order = self.deliver(1)
        self.assertEqual(automation.send_order_followups(), 0)
        Order.objects.filter(pk=order.pk).update(delivered_at=timezone.now() - timedelta(days=3, minutes=1))
        mail.outbox.clear()
        self.assertEqual(automation.send_order_followups(), 1)
        self.assertEqual(automation.send_order_followups(), 0)
        text = mail.outbox[0].body
        self.assertIn("Thanks a lot!", text)
        self.assertIn("THANKS", text)
        self.assertIn(f"/order/{order.number}", text)
        self.assertIn("unsubscribe", text.lower())

    def test_off_by_default_and_respects_unsubscribe(self):
        self.deliver(4)
        self.assertEqual(automation.send_order_followups(), 0)
        self.person.client.put(self.auto_url, {"followup_enabled": True}, format="json")
        automation.set_optout(self.person.ws, "vera@example.com", True)
        mail.outbox.clear()
        self.assertEqual(automation.send_order_followups(), 0)
        self.assertEqual(len(mail.outbox), 0)


class LabelTests(ShopCase):
    def setUp(self):
        super().setUp()
        self.new_order()
        self.url = f"{self.ws_url}customers/55551234/labels"

    def test_limits_and_filter(self):
        res = self.person.client.post(self.url, {"label": "  VIP "}, format="json")
        self.assertEqual((res.status_code, res.data["labels"]), (201, ["VIP"]))
        self.assertEqual(self.person.client.post(self.url, {"label": "vip"}, format="json").status_code, 201)  # same label: no duplicate
        self.assertEqual(CustomerLabel.objects.count(), 1)
        self.assertEqual(self.person.client.post(self.url, {"label": "x" * 25}, format="json").status_code, 400)
        self.assertEqual(self.person.client.post(self.url, {"label": " "}, format="json").status_code, 400)
        for i in range(9):
            self.assertEqual(self.person.client.post(self.url, {"label": f"L{i}"}, format="json").status_code, 201)
        self.assertEqual(self.person.client.post(self.url, {"label": "eleventh"}, format="json").status_code, 400)
        listing = self.person.client.get(f"{self.ws_url}customers", {"label": "vip"}).data
        self.assertEqual(listing["count"], 1)
        self.assertEqual(len(listing["results"][0]["labels"]), 10)
        self.assertEqual(self.person.client.get(f"{self.ws_url}customers", {"label": "nobody"}).data["count"], 0)
        self.person.client.delete(self.url + "?label=VIP")
        self.assertEqual(self.person.client.get(f"{self.ws_url}customers", {"label": "vip"}).data["count"], 0)

    def test_unknown_customer_is_404(self):
        self.assertEqual(self.person.client.post(f"{self.ws_url}customers/99999999/labels", {"label": "a"}, format="json").status_code, 404)

    def test_other_people_cannot_label(self):
        other = self.signup("other@example.com", "Other")
        self.assertIn(other.client.post(self.url, {"label": "a"}, format="json").status_code, (403, 404))


class BroadcastTests(ShopCase):
    def setUp(self):
        super().setUp()
        self.bc_url = f"{self.ws_url}broadcasts"
        self.new_order(marketing_ok=True)
        self.place(name="No Offers", phone="+974 6666 7777", email="no@example.com")
        self.place(name="No Mail", phone="+974 7777 8888", email="", marketing_ok=True)

    def test_offers_checkbox_is_stored_and_listed(self):
        self.assertTrue(Order.objects.get(customer_name="Visitor Vera").marketing_ok)
        self.assertFalse(Order.objects.get(customer_name="No Offers").marketing_ok)
        rows = {r["name"]: r for r in self.person.client.get(f"{self.ws_url}customers").data["results"]}
        self.assertEqual((rows["Visitor Vera"]["marketing_ok"], rows["No Offers"]["marketing_ok"]), (True, False))
        self.assertEqual(self.person.client.get(f"{self.ws_url}customers", {"offers": 1}).data["count"], 2)

    def test_audience_lists_whatsapp_and_counts_emails(self):
        data = self.person.client.get(self.bc_url).data
        self.assertEqual((data["customers"], data["emails"]), (2, 1))
        self.assertEqual({w["name"] for w in data["whatsapp"]}, {"Visitor Vera", "No Mail"})
        self.assertNotIn("vera@example.com", str(data))

    def test_sends_only_to_consenting_with_unsubscribe_once_a_day(self):
        mail.outbox.clear()
        res = self.person.client.post(self.bc_url, {"subject": "Sale", "message": "Half price today"}, format="json")
        self.assertEqual((res.status_code, res.data["recipients"]), (201, 1))
        self.assertEqual([m.to for m in mail.outbox], [["vera@example.com"]])
        self.assertIn("/shop/unsubscribe?token=", mail.outbox[0].body)
        again = self.person.client.post(self.bc_url, {"subject": "Sale 2", "message": "More"}, format="json")
        self.assertEqual((again.status_code, again.data["error"]["code"]), (429, "broadcast_too_soon"))
        self.assertEqual(len(self.person.client.get(self.bc_url).data["history"]), 1)

    def test_opt_out_is_skipped_label_narrows_and_text_limits(self):
        for bad in ({"subject": "", "message": "x"}, {"subject": "s", "message": ""}, {"subject": "s", "message": "x" * 1001}, {"subject": "s" * 121, "message": "x"}):
            self.assertEqual(self.person.client.post(self.bc_url, bad, format="json").status_code, 400, bad)
        automation.set_optout(self.person.ws, "vera@example.com", True)
        res = self.person.client.post(self.bc_url, {"subject": "Hi", "message": "x"}, format="json")
        self.assertEqual(res.status_code, 400)  # nobody left to mail
        self.person.client.post(f"{self.ws_url}customers/77778888/labels", {"label": "VIP"}, format="json")
        data = self.person.client.get(self.bc_url, {"label": "VIP"}).data
        self.assertEqual((data["customers"], data["emails"]), (1, 0))

    def test_language_follows_the_text(self):
        self.assertEqual(automation.mail_language("عرض", "خصم"), "ar")
        self.assertEqual(automation.mail_language("Sale", "Half"), "en")

    def test_cap_on_recipients(self):
        original = automation.BROADCAST_MAX
        automation.BROADCAST_MAX = 0
        try:
            res = self.person.client.post(self.bc_url, {"subject": "a", "message": "b"}, format="json")
            self.assertEqual((res.status_code, res.data["error"]["code"]), (400, "broadcast_too_big"))
            self.assertEqual(Broadcast.objects.count(), 0)
        finally:
            automation.BROADCAST_MAX = original


class QuickReplyTests(ShopCase):
    def test_crud_and_placeholders(self):
        url = f"{self.ws_url}quick-replies"
        res = self.person.client.post(url, {"name": "Ready", "text": "Hi {name}, order {number} ({total}) is ready. {unknown}"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(self.person.client.post(url, {"name": "", "text": "x"}, format="json").status_code, 400)
        self.assertEqual(self.person.client.post(url, {"name": "x", "text": "y" * 601}, format="json").status_code, 400)
        order = self.new_order()
        text = automation.render_quick_reply(res.data["text"], order)
        self.assertEqual(text, f"Hi Visitor, order {order.number} (QAR 33.00) is ready. {{unknown}}")
        self.assertEqual(len(self.person.client.get(url).data), 1)
        detail = f"{url}/{res.data['id']}"
        self.assertEqual(self.person.client.patch(detail, {"name": "Done"}, format="json").data["name"], "Done")
        self.assertEqual(self.person.client.delete(detail).status_code, 204)
        self.assertEqual(QuickReply.objects.count(), 0)

    def test_limit_of_twenty(self):
        url = f"{self.ws_url}quick-replies"
        for i in range(20):
            self.assertEqual(self.person.client.post(url, {"name": f"n{i}", "text": "t"}, format="json").status_code, 201)
        self.assertEqual(self.person.client.post(url, {"name": "n", "text": "t"}, format="json").status_code, 400)
