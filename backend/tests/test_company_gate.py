"""The company payment gate: a company can be created for free, but creating a card or saving the brand needs a live plan.
Billing, the Enterprise request, the checkout and the team stay open. Personal workspaces are unchanged."""
from rest_framework.test import APIClient

from .base import API, ApiTestCase

GATE_MESSAGE = "Choose a plan to create cards and set up your brand."


class CompanyGateTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.owner = self.signup("owner@acme.test", "Olivia Owner")
        res = self.owner.client.post(API + "workspaces", {"name": "Acme Ltd"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.ws = res.data["id"]  # a company without any plan

    def assertGate(self, res):
        self.assertEqual(res.status_code, 402, res.content)
        self.assertEqual(res.data["error"]["code"], "subscription_required")
        self.assertEqual(res.data["error"]["message"], GATE_MESSAGE)

    def test_creating_a_card_needs_a_live_plan(self):
        res = self.owner.client.post(f"{API}workspaces/{self.ws}/cards", {"name": "Olivia"}, format="json")
        self.assertGate(res)

    def test_the_company_card_needs_a_live_plan(self):
        self.assertGate(self.owner.client.post(f"{API}workspaces/{self.ws}/company-card"))

    def test_saving_the_brand_needs_a_live_plan_but_the_name_does_not(self):
        self.assertGate(self.owner.client.patch(f"{API}workspaces/{self.ws}", {"brand": {"company_name": "Acme"}}, format="json"))
        res = self.owner.client.patch(f"{API}workspaces/{self.ws}", {"name": "Acme Holding"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)

    def test_billing_the_enterprise_request_and_the_checkout_stay_open(self):
        self.assertEqual(self.owner.client.get(f"{API}workspaces/{self.ws}/subscription").status_code, 200)
        self.assertEqual(self.owner.client.get(f"{API}workspaces/{self.ws}/invoices").status_code, 200)
        res = self.owner.client.post(f"{API}workspaces/{self.ws}/enterprise-request", {"seats_wanted": 20}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        res = self.owner.client.post(f"{API}workspaces/{self.ws}/checkout", {"plan_code": "company", "seats": 5}, format="json")
        self.assertEqual(res.status_code, 200, res.content)

    def test_after_paying_the_gate_opens(self):
        self.buy(self.owner, "company", ws=self.ws, seats=5)
        res = self.owner.client.post(f"{API}workspaces/{self.ws}/cards", {"name": "Olivia"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(self.owner.client.post(f"{API}workspaces/{self.ws}/company-card").status_code, 201)
        res = self.owner.client.patch(f"{API}workspaces/{self.ws}", {"brand": {"company_name": "Acme"}}, format="json")
        self.assertEqual(res.status_code, 200, res.content)

    def test_the_gate_message_is_answered_in_arabic(self):
        res = self.owner.client.post(
            f"{API}workspaces/{self.ws}/cards", {"name": "Olivia"}, format="json", HTTP_ACCEPT_LANGUAGE="ar",
        )
        self.assertEqual(res.status_code, 402)
        self.assertNotEqual(res.data["error"]["message"], GATE_MESSAGE)
        self.assertRegex(res.data["error"]["message"], "[؀-ۿ]")

    def test_an_expired_company_is_blocked_again(self):
        from datetime import timedelta

        from django.utils import timezone

        from billing.models import Subscription

        self.buy(self.owner, "company", ws=self.ws, seats=5)
        Subscription.objects.filter(workspace_id=self.ws).update(ends_at=timezone.now() - timedelta(days=30))
        self.assertGate(self.owner.client.post(f"{API}workspaces/{self.ws}/cards", {"name": "Olivia"}, format="json"))

    def test_another_company_cannot_use_it(self):
        stranger = self.signup("eve@example.com", "Eve")
        res = stranger.client.post(f"{API}workspaces/{self.ws}/cards", {"name": "Eve"}, format="json")
        self.assertEqual(res.status_code, 404)
        self.assertEqual(APIClient().post(f"{API}workspaces/{self.ws}/cards", {"name": "x"}, format="json").status_code, 401)

    def test_a_personal_workspace_is_unchanged(self):
        person = self.signup("pat@example.com", "Pat")
        res = person.client.post(f"{API}workspaces/{person.ws}/cards", {"name": "Pat"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
