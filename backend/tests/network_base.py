"""Shared set-up for the people network tests: the feature switch on, people with published cards, helpers for the common calls."""
from accounts.models import User
from staff import flags
from staff.models import FeatureFlag

from .base import API, ApiTestCase

LISTING = {"listed": True, "industry": "technology", "city": "Doha", "country": "QA", "headline": "Builds friendly software", "tags": ["saas", "ai"]}


class NetworkHelpers:
    """The calls the network tests share; mix into any ApiTestCase (the staff tests mix it into the back office case)."""

    def switch(self, state):
        FeatureFlag.objects.update_or_create(key="network", defaults={"state": state, "rollout_percent": 100, "company_ids": []})
        flags.clear_cache()

    def person(self, email, name=None, **card):
        """A signed-in person with one published personal card. `p.card` is the card id, `p.uid` the user id."""
        name = name or email.split("@")[0].title()
        p = self.signup(email, name)
        self.buy(p, "personal")  # a paid plan: the free week has no network
        data = self.published_card(p, name=name, **card)
        p.card = data["id"]
        p.user_obj = User.objects.get(email=email)
        p.uid = str(p.user_obj.id)
        return p

    def list_card(self, p, **changes):
        res = p.client.put(f"{API}cards/{p.card}/listing", {**LISTING, **changes}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        return res.data

    def connect(self, a, b, message="", **extra):
        return a.client.post(f"{API}network/connections", {"card_id": b.card, "message": message, **extra}, format="json")

    def befriend(self, a, b):
        """a asks, b accepts. Returns the accepted connection."""
        res = self.connect(a, b)
        self.assertEqual(res.status_code, 201, res.content)
        res = b.client.post(f"{API}network/connections/{res.data['id']}/accept")
        self.assertEqual(res.status_code, 200, res.content)
        return res.data

    def say(self, p, conversation_id, body):
        return p.client.post(f"{API}network/conversations/{conversation_id}/messages", {"body": body}, format="json")


class NetworkCase(NetworkHelpers, ApiTestCase):
    def setUp(self):
        super().setUp()
        self.switch("everyone")
