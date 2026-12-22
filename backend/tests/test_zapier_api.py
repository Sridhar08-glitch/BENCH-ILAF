"""The Zapier-ready public API: REST hooks (SSRF guard, limits, delivery), samples, polling lists, create contact, order status."""
from decimal import Decimal
from unittest import mock

from django.utils import timezone

from events.models import Event as CompanyEvent, EventRegistration
from leads import webhooks
from leads.models import Lead, WebhookDelivery, WebhookEndpoint
from orders.models import Order, new_number
from publicapi import hooks
from publicapi.models import HookSubscription
from workspaces.models import Workspace

from .test_public_api import PUB, PublicApiBase, api_client

PUBLIC_IP = mock.patch.object(webhooks, "resolve_host", return_value=["93.184.216.34"])
URL = "https://hooks.zapier.test/catch/1/abc"


def make_order(ws, **kw):
    values = dict(workspace=ws, number=new_number(), customer_name="Sara", customer_phone="+97455550100", currency="QAR",
                  subtotal=Decimal("240.00"), total=Decimal("255.00"), customer_email="sara@example.com")
    values.update(kw)
    return Order.objects.create(**values)


class HookBase(PublicApiBase):
    def subscribe(self, event="lead.created", url=URL, client=None):
        with PUBLIC_IP:
            return (client or self.api).post(PUB + "hooks", {"event": event, "target_url": url}, format="json")

    def deliveries(self, event):
        return WebhookDelivery.objects.filter(event_type=event).order_by("created_at")


class AuthTests(HookBase):
    def test_me_works_and_a_wrong_key_fails(self):
        self.assertEqual(self.api.get(PUB + "me").status_code, 200)
        self.assertEqual(api_client("bnch_live_" + "x" * 40).get(PUB + "me").status_code, 401)
        self.assertEqual(api_client("bnch_live_" + "x" * 40).post(PUB + "hooks", {}, format="json").status_code, 401)
        for path in ("orders", "event-registrations", "hooks", "hooks/sample/lead.created"):
            res = api_client("bnch_live_" + "y" * 40).get(PUB + path)
            self.assertEqual(res.status_code, 401, path)


class SubscribeTests(HookBase):
    def test_subscribe_returns_secret_once_and_unsubscribe_removes(self):
        res = self.subscribe()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertTrue(res.data["secret"].startswith("whsec_"))
        sub = HookSubscription.objects.get(pk=res.data["id"])
        self.assertEqual(sub.endpoint.events, ["lead.created"])
        self.assertEqual(sub.endpoint.workspace_id, self.key.workspace_id)
        listing = self.api.get(PUB + "hooks")
        self.assertEqual(len(listing.data["data"]), 1)
        self.assertNotIn("secret", listing.data["data"][0])
        self.assertEqual(self.api.delete(PUB + f"hooks/{res.data['id']}").status_code, 204)
        self.assertFalse(HookSubscription.objects.exists())
        self.assertFalse(WebhookEndpoint.objects.filter(url=URL).exists())

    def test_same_subscription_again_answers_the_first(self):
        first = self.subscribe()
        second = self.subscribe()
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.data["id"], first.data["id"])
        self.assertEqual(HookSubscription.objects.count(), 1)

    def test_unknown_event_is_refused(self):
        res = self.subscribe(event="review.created")
        self.assertEqual(res.status_code, 400)
        self.assertIn("event", res.data["error"]["fields"])

    def test_event_needs_its_read_scope(self):
        _, client, _ = self.make_key(scopes=["leads:read"], name="Narrow")
        self.assertEqual(self.subscribe("order.created", client=client).status_code, 403)
        self.assertEqual(self.subscribe("lead.created", client=client).status_code, 201)

    def test_limit_of_twenty_per_key(self):
        for i in range(hooks.MAX_SUBSCRIPTIONS_PER_KEY):
            self.assertEqual(self.subscribe(url=f"https://hooks.zapier.test/catch/{i}").status_code, 201)
        res = self.subscribe(url="https://hooks.zapier.test/catch/extra")
        self.assertEqual(res.status_code, 403)
        # another key of the same company has its own twenty
        _, other, _ = self.make_key(name="Second")
        self.assertEqual(self.subscribe(client=other).status_code, 201)

    def test_unsubscribe_only_own_hooks(self):
        sub = self.subscribe().data["id"]
        _, other, _ = self.make_key(name="Second")
        self.assertEqual(other.delete(PUB + f"hooks/{sub}").status_code, 404)
        self.assertTrue(HookSubscription.objects.filter(pk=sub).exists())

    def test_other_company_cannot_delete(self):
        sub = self.subscribe().data["id"]
        other_owner, other_ws, _, _, _ = self.other_company()
        _, client, _ = self.make_key(workspace=other_ws)
        self.assertEqual(client.delete(PUB + f"hooks/{sub}").status_code, 404)

    def test_revoking_the_key_stops_its_hooks(self):
        self.subscribe()
        res = self.owner.client.post(f"/api/v1/workspaces/{self.ws}/api-keys/{self.key.id}/revoke")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(HookSubscription.objects.exists())
        self.assertFalse(WebhookEndpoint.objects.filter(url=URL).exists())


class SsrfTests(HookBase):
    def test_refused_addresses(self):
        cases = [
            ("http://hooks.example.com/x", ["93.184.216.34"]),
            ("https://localhost/x", ["127.0.0.1"]),
            ("https://127.0.0.1/x", ["127.0.0.1"]),
            ("https://10.0.0.5/x", ["10.0.0.5"]),
            ("https://192.168.1.10/x", ["192.168.1.10"]),
            ("https://169.254.169.254/latest", ["169.254.169.254"]),
            ("https://[::1]/x", ["::1"]),
            ("https://rebind.example.com/x", ["93.184.216.34", "10.0.0.1"]),
            ("https://user:pass@hooks.example.com/x", ["93.184.216.34"]),
            ("ftp://hooks.example.com/x", ["93.184.216.34"]),
            ("not a url", []),
        ]
        for url, addresses in cases:
            with mock.patch.object(webhooks, "resolve_host", return_value=addresses):
                res = self.api.post(PUB + "hooks", {"event": "lead.created", "target_url": url}, format="json")
            self.assertEqual(res.status_code, 400, url)
            self.assertIn("target_url", res.data["error"]["fields"], url)
        self.assertFalse(HookSubscription.objects.exists())


class DeliveryTests(HookBase):
    def run_queue(self):
        sent = []

        def fake(url, body, headers):
            sent.append((url, body, headers))
            return 200, "ok"

        with mock.patch.object(webhooks, "send_request", fake):
            webhooks.process_queue()
        return sent

    def test_lead_created_is_delivered_signed(self):
        secret = self.subscribe("lead.created").data["secret"]
        res = self.api.post(PUB + "leads", {"name": "Zed Zapier", "email": "zed@example.com"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        sent = self.run_queue()
        self.assertEqual(len(sent), 1)
        url, body, headers = sent[0]
        self.assertEqual(url, URL)
        self.assertEqual(headers["X-BENCH-Event"], "lead.created")
        self.assertEqual(headers["X-BENCH-Signature"], webhooks.sign(secret, headers["X-BENCH-Timestamp"], body))
        import json

        self.assertEqual(json.loads(body)["data"]["lead"]["email"], "zed@example.com")

    def test_order_created_and_status_changed(self):
        ws = Workspace.objects.get(pk=self.ws)
        self.subscribe("order.created")
        self.subscribe("order.status_changed", url="https://hooks.zapier.test/catch/2")
        order = make_order(ws)
        self.assertEqual(self.deliveries("order.created").count(), 1)
        self.assertEqual(self.deliveries("order.status_changed").count(), 0)
        order.status = "confirmed"
        order.save(update_fields=["status", "updated_at"])
        change = self.deliveries("order.status_changed").get()
        self.assertEqual(change.payload["data"]["previous_status"], "new")
        self.assertEqual(change.payload["data"]["order"]["status"], "confirmed")
        order.note = "again"  # not a status change
        order.save()
        self.assertEqual(self.deliveries("order.status_changed").count(), 1)
        sent = self.run_queue()
        self.assertEqual({h["X-BENCH-Event"] for _, _, h in sent}, {"order.created", "order.status_changed"})

    def test_event_registered(self):
        ws = Workspace.objects.get(pk=self.ws)
        self.subscribe("event.registered")
        event = CompanyEvent.objects.create(workspace=ws, title="Meetup", starts_at=timezone.now())
        EventRegistration.objects.create(event=event, name="Omar", email="omar@example.com")
        sent = self.run_queue()
        self.assertEqual(len(sent), 1)
        self.assertEqual(sent[0][2]["X-BENCH-Event"], "event.registered")

    def test_nothing_is_sent_without_a_subscription_or_to_another_company(self):
        ws = Workspace.objects.get(pk=self.ws)
        other_owner, other_ws, _, _, _ = self.other_company()
        _, other_client, _ = self.make_key(workspace=other_ws)
        self.subscribe("order.created", client=other_client)
        make_order(ws)
        self.assertEqual(self.deliveries("order.created").count(), 0)
        make_order(Workspace.objects.get(pk=other_ws))
        self.assertEqual(self.deliveries("order.created").count(), 1)

    def test_hook_endpoints_are_not_in_the_webhook_list(self):
        self.subscribe("order.created")
        res = self.owner.client.get(self.url("webhooks"))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["results"], [])


class SampleTests(HookBase):
    def test_every_event_has_a_sample_with_the_delivery_shape(self):
        for event in hooks.HOOK_EVENTS:
            res = self.api.get(PUB + f"hooks/sample/{event}")
            self.assertEqual(res.status_code, 200, event)
            sample = res.data["sample"]
            self.assertEqual(sample["type"], event)
            self.assertEqual(set(sample), {"id", "type", "created_at", "workspace_id", "data"})
        data = lambda e: self.api.get(PUB + f"hooks/sample/{e}").data["sample"]["data"]  # noqa: E731
        self.assertEqual(data("lead.created")["lead"]["email"], "visitor@example.com")
        self.assertIn("previous_status", data("order.status_changed"))
        self.assertEqual(data("order.created")["order"]["items"][0]["qty"], 2)
        self.assertIn("event", data("event.registered")["registration"])
        self.assertEqual(self.api.get(PUB + "hooks/sample/review.created").status_code, 400)

    def test_real_payloads_have_the_keys_of_the_samples(self):
        ws = Workspace.objects.get(pk=self.ws)
        order = make_order(ws)
        self.assertEqual(set(hooks.order_payload(order)), set(hooks.sample_data("order.created")["order"]))
        event = CompanyEvent.objects.create(workspace=ws, title="Meetup", starts_at=timezone.now())
        row = EventRegistration.objects.create(event=event, name="Omar", email="omar@example.com")
        self.assertEqual(set(hooks.registration_payload(row)), set(hooks.sample_data("event.registered")["registration"]))
        lead = self.lead()
        self.assertEqual(set(webhooks.lead_payload(lead)), set(hooks.sample_data("lead.created")["lead"]))


class PollingTests(HookBase):
    def test_orders_newest_first_with_since_and_isolation(self):
        ws = Workspace.objects.get(pk=self.ws)
        first = make_order(ws)
        second = make_order(ws)
        other_owner, other_ws, _, _, _ = self.other_company()
        make_order(Workspace.objects.get(pk=other_ws), customer_name="Other")
        res = self.api.get(PUB + "orders?limit=100")
        self.assertEqual([o["id"] for o in res.data["data"]], [str(second.id), str(first.id)])
        since = res.data["data"][1]["created_at"]
        res = self.api.get(PUB + "orders", {"since": since})
        self.assertEqual([o["id"] for o in res.data["data"]], [str(second.id)])
        self.assertEqual(self.api.get(PUB + "orders?limit=101").status_code, 400)
        self.assertEqual(self.api.get(PUB + f"orders?number={first.number}").data["data"][0]["id"], str(first.id))

    def test_other_company_order_is_a_404(self):
        other_owner, other_ws, _, _, _ = self.other_company()
        theirs = make_order(Workspace.objects.get(pk=other_ws))
        self.assertEqual(self.api.get(PUB + f"orders/{theirs.id}").status_code, 404)
        self.assertEqual(self.api.post(PUB + f"orders/{theirs.id}/status", {"status": "confirmed"}, format="json").status_code, 404)
        theirs.refresh_from_db()
        self.assertEqual(theirs.status, "new")

    def test_registrations_list(self):
        ws = Workspace.objects.get(pk=self.ws)
        event = CompanyEvent.objects.create(workspace=ws, title="Meetup", starts_at=timezone.now())
        EventRegistration.objects.create(event=event, name="A", email="a@example.com", checkin_code="AAAA1")
        EventRegistration.objects.create(event=event, name="B", email="b@example.com", checkin_code="BBBB2")
        _, other_ws, _, _, _ = self.other_company()
        other_event = CompanyEvent.objects.create(workspace=Workspace.objects.get(pk=other_ws), title="Theirs", starts_at=timezone.now())
        EventRegistration.objects.create(event=other_event, name="C", email="c@example.com")
        res = self.api.get(PUB + "event-registrations?limit=100")
        self.assertEqual([r["name"] for r in res.data["data"]], ["B", "A"])

    def test_scopes_are_checked(self):
        _, client, _ = self.make_key(scopes=["cards:read"], name="Cards only")
        for path in ("orders", "event-registrations", "leads"):
            self.assertEqual(client.get(PUB + path).status_code, 403, path)
        self.assertEqual(client.post(PUB + "leads", {"name": "x"}, format="json").status_code, 403)


class ActionTests(HookBase):
    def test_create_lead(self):
        res = self.api.post(PUB + "leads", {"name": "Zed", "email": "zed@example.com", "phone": "+974 1", "company": "Z Co", "note": "Hi"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["source"], "zapier")
        lead = Lead.objects.get(pk=res.data["id"])
        self.assertEqual(str(lead.workspace_id), str(self.ws))
        self.assertIsNone(lead.card_id)
        self.assertEqual(self.api.get(PUB + f"leads/{lead.id}").status_code, 200)

    def test_create_lead_is_validated(self):
        for body, field in (({}, "name"), ({"name": "A", "email": "nope"}, "email"), ({"name": "A" * 200}, "name"), ({"name": "A", "note": "x" * 2001}, "note")):
            res = self.api.post(PUB + "leads", body, format="json")
            self.assertEqual(res.status_code, 400, body)
            self.assertIn(field, res.data["error"]["fields"])

    def test_create_lead_is_idempotent(self):
        before = Lead.objects.count()
        body = {"name": "Zed", "email": "zed@example.com"}
        first = self.api.post(PUB + "leads", body, format="json", HTTP_IDEMPOTENCY_KEY="zap-1")
        again = self.api.post(PUB + "leads", body, format="json", HTTP_IDEMPOTENCY_KEY="zap-1")
        self.assertEqual((first.status_code, again.status_code), (201, 201))
        self.assertEqual(again["Idempotent-Replayed"], "true")
        self.assertEqual(again.data["id"], first.data["id"])
        self.assertEqual(Lead.objects.count(), before + 1)
        other = self.api.post(PUB + "leads", {"name": "Different"}, format="json", HTTP_IDEMPOTENCY_KEY="zap-1")
        self.assertEqual(other.status_code, 422)

    def test_order_status(self):
        order = make_order(Workspace.objects.get(pk=self.ws))
        res = self.api.post(PUB + f"orders/{order.id}/status", {"status": "confirmed"}, format="json", HTTP_IDEMPOTENCY_KEY="s1")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["status"], "confirmed")
        again = self.api.post(PUB + f"orders/{order.id}/status", {"status": "confirmed"}, format="json", HTTP_IDEMPOTENCY_KEY="s1")
        self.assertEqual(again["Idempotent-Replayed"], "true")
        self.assertEqual(self.api.post(PUB + f"orders/{order.id}/status", {"status": "confirmed"}, format="json").status_code, 200)
        bad = self.api.post(PUB + f"orders/{order.id}/status", {"status": "flying"}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.api.post(PUB + f"orders/{order.id}/status", {"status": "cancelled"}, format="json")
        final = self.api.post(PUB + f"orders/{order.id}/status", {"status": "ready"}, format="json")
        self.assertEqual(final.status_code, 400)

    def test_order_status_needs_write_scope(self):
        order = make_order(Workspace.objects.get(pk=self.ws))
        _, client, _ = self.make_key(scopes=["orders:read"], name="Read")
        self.assertEqual(client.post(PUB + f"orders/{order.id}/status", {"status": "ready"}, format="json").status_code, 403)
