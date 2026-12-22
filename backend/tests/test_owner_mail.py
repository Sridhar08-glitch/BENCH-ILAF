"""E-mails to the owner (new order, new event registration), to partnership proposals and to buyers on a status change."""
from django.core import mail
from rest_framework.test import APIClient

from notify.models import AlertPreference
from orders.models import Order

from .base import API
from .test_events import EventsBase
from .test_orders import OrderCase
from .test_partnerships import PartnershipCase


class OrderOwnerMailTests(OrderCase):
    def owner_mails(self):
        return [m for m in mail.outbox if m.to == ["owner@example.com"] and "New order" in m.subject]

    def test_owner_is_told_with_buyer_items_total_and_link(self):
        self.place()
        order = Order.objects.get()
        (m,) = self.owner_mails()
        self.assertIn(order.number, m.subject)
        for text in ("2 x Coffee", "1 x Tea", "QAR 33.00", "Visitor Vera", "+974 5555 1234", "/app/orders"):
            self.assertIn(text, m.body)
        self.assertIn("List-Unsubscribe", m.extra_headers)

    def test_switch_off_in_settings_stops_the_mail(self):
        res = self.person.client.patch(f"{API}workspaces/{self.person.ws}/notification-preferences", {"order_email": False}, format="json")
        self.assertEqual((res.status_code, res.data["order_email"]), (200, False))
        self.place()
        self.assertEqual(self.owner_mails(), [])
        self.assertEqual(Order.objects.count(), 1)

    def test_preference_must_be_a_boolean(self):
        res = self.person.client.patch(f"{API}workspaces/{self.person.ws}/notification-preferences", {"event_email": "no"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_arabic_owner_gets_arabic(self):
        from accounts.models import User

        User.objects.filter(email="owner@example.com").update(language="ar")
        self.place()
        self.assertEqual(len([m for m in mail.outbox if m.to == ["owner@example.com"] and "طلب جديد" in m.subject]), 1)


class StatusMailTests(OrderCase):
    def setStatus(self, status):
        order = Order.objects.get()
        mail.outbox.clear()
        return self.person.client.patch(f"{API}workspaces/{self.person.ws}/orders/{order.id}", {"status": status}, format="json")

    def test_buyer_gets_a_mail_for_each_step(self):
        self.place()
        for status, word in (("confirmed", "confirmed"), ("ready", "ready"), ("delivered", "delivered")):
            self.assertEqual(self.setStatus(status).status_code, 200)
            (m,) = mail.outbox
            self.assertEqual(m.to, ["vera@example.com"])
            self.assertIn(word, m.subject)
            self.assertIn("/order/" + Order.objects.get().number, m.body)

    def test_cancelled(self):
        self.place()
        self.setStatus("cancelled")
        (m,) = mail.outbox
        self.assertIn("cancelled", m.subject)

    def test_arabic_buyer_gets_arabic(self):
        self.place()
        order = Order.objects.get()
        Order.objects.filter(pk=order.pk).update(lang="ar")
        self.setStatus("confirmed")
        (m,) = mail.outbox
        self.assertIn("تم تأكيد الطلب", m.subject)

    def test_the_language_of_the_buyer_is_kept(self):
        APIClient().post(self.url, {"items": [{"product_id": self.coffee["id"], "qty": 1}], "name": "V", "phone": "+974 5555 1234", "consent": True},
                         format="json", HTTP_X_LANGUAGE="ar")
        self.assertEqual(Order.objects.get().lang, "ar")

    def test_no_mail_without_an_address(self):
        self.place(email="")
        self.setStatus("confirmed")
        self.assertEqual(mail.outbox, [])

    def test_no_mail_for_new_or_unchanged_status_or_note_only(self):
        self.place()
        self.setStatus("confirmed")
        order = Order.objects.get()
        mail.outbox.clear()
        url = f"{API}workspaces/{self.person.ws}/orders/{order.id}"
        self.person.client.patch(url, {"status": "confirmed"}, format="json")
        self.person.client.patch(url, {"note": "hello"}, format="json")
        self.person.client.patch(url, {"payment_status": "paid"}, format="json")
        self.assertEqual(mail.outbox, [])


class EventOwnerMailTests(EventsBase):
    def mails(self):
        return [m for m in mail.outbox if "New registration" in m.subject]

    def setUp(self):
        super().setUp()
        self.event = self.create(title="Expo").data["id"]
        mail.outbox.clear()

    def test_new_registration_tells_the_owner_once(self):
        self.assertEqual(self.register(self.event, company="Acme").status_code, 201)
        (m,) = self.mails()
        self.assertEqual(m.to, ["alice@x.test"])
        for text in ("Expo", "Bob", "bob@x.test", "Acme", "/app/events"):
            self.assertIn(text, m.body)
        self.assertEqual(self.register(self.event).status_code, 200)  # the same person again
        self.assertEqual(len(self.mails()), 1)

    def test_switched_off(self):
        self.alice.client.patch(f"{API}workspaces/{self.alice.ws}/notification-preferences", {"event_email": False}, format="json")
        self.register(self.event)
        self.assertEqual(self.mails(), [])
        self.assertTrue(AlertPreference.objects.filter(event_email=False).exists())


class PartnershipMailTests(PartnershipCase):
    def mails(self, to=None):
        return [m for m in mail.outbox if "proposal" in m.subject and (to is None or m.to == [to])]

    def test_recipient_is_mailed_then_proposer_on_accept_and_decline(self):
        mail.outbox.clear()
        res = self.send(self.a, self.b)
        (m,) = self.mails()
        self.assertEqual(m.to, ["b@x.test"])
        self.assertIn("/app/partnerships", m.body)
        self.assertIn("Let us work together", m.body)
        mail.outbox.clear()
        self.b.client.post(f"{API}partnerships/{res.data['id']}/respond", {"action": "accept"}, format="json")
        (m,) = self.mails()
        self.assertEqual(m.to, ["a@x.test"])
        self.assertIn("accepted", m.subject)
        res = self.send(self.a, self.b, kind="referral")
        mail.outbox.clear()
        self.b.client.post(f"{API}partnerships/{res.data['id']}/respond", {"action": "decline"}, format="json")
        (m,) = self.mails()
        self.assertIn("declined", m.subject)

    def test_opted_out_person_gets_no_mail(self):
        self.b.user_obj.network_requests = "nobody"
        self.b.user_obj.save(update_fields=["network_requests"])
        mail.outbox.clear()
        self.assertEqual(self.send(self.a, self.b).status_code, 201)
        self.assertEqual(self.mails(), [])

    def test_opted_out_proposer_gets_no_answer_mail(self):
        res = self.send(self.a, self.b)
        self.a.user_obj.network_requests = "nobody"
        self.a.user_obj.save(update_fields=["network_requests"])
        mail.outbox.clear()
        self.b.client.post(f"{API}partnerships/{res.data['id']}/respond", {"action": "accept"}, format="json")
        self.assertEqual(self.mails(), [])
