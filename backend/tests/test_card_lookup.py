"""GET cards/lookup: the owner's answer when the public page says "not found" (a draft); everyone else gets the plain 404."""
from datetime import timedelta

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from billing.models import Subscription
from operations.actions import suspend_card
from cards.models import Card

from .base import API, ApiTestCase

URL = API + "cards/lookup"
KEYS = {"id", "workspace_id", "name", "status", "state", "can_publish", "publish_blocker", "public_url", "workspace_kind", "role"}


class CardLookupTests(ApiTestCase):
    def test_owner_of_a_draft_with_a_plan(self):
        person = self.signup()
        self.buy(person)
        card = self.make_card(person)
        res = person.client.get(URL, {"key": card["public_code"]})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(set(res.data), KEYS)
        self.assertEqual(res.data["id"], card["id"])
        self.assertEqual((res.data["status"], res.data["state"]), ("draft", "hidden"))
        self.assertTrue(res.data["can_publish"])
        self.assertIsNone(res.data["publish_blocker"])
        self.assertEqual(res.data["public_url"], card["public_url"])

    def test_first_card_without_a_plan_can_start_the_free_week_and_lookup_changes_nothing(self):
        person = self.signup()
        card = self.make_card(person)
        res = person.client.get(URL, {"key": card["public_code"]})
        self.assertTrue(res.data["can_publish"])
        self.assertFalse(Subscription.objects.filter(workspace_id=person.ws).exists())

    def test_free_week_over_blocks_publishing(self):
        person = self.signup()
        card = self.make_card(person)
        self.assertEqual(person.client.post(f"{API}cards/{card['id']}/publish").status_code, 200)
        person.client.post(f"{API}cards/{card['id']}/unpublish")
        Subscription.objects.filter(workspace_id=person.ws).update(
            starts_at=timezone.now() - timedelta(days=30), ends_at=timezone.now() - timedelta(days=20)
        )
        res = person.client.get(URL, {"key": card["public_code"]})
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data["can_publish"])
        self.assertEqual(res.data["publish_blocker"], "subscription_required")
        self.assertEqual(person.client.post(f"{API}cards/{card['id']}/publish").data["error"]["code"], "subscription_required")

    def test_published_card_is_not_publishable_again(self):
        person = self.signup()
        self.buy(person)
        card = self.published_card(person)
        res = person.client.get(URL, {"key": card["public_code"]})
        self.assertEqual((res.data["status"], res.data["state"], res.data["can_publish"]), ("published", "live", False))

    def test_paused_plan(self):
        person = self.signup()
        self.buy(person)
        card = self.published_card(person)
        Subscription.objects.filter(workspace_id=person.ws).update(ends_at=timezone.now() - timedelta(days=60))
        res = person.client.get(URL, {"key": card["public_code"]})
        self.assertEqual(res.data["state"], "paused")

    def test_suspended_card(self):
        person = self.signup()
        self.buy(person)
        card = self.make_card(person)
        suspend_card(Card.objects.get(pk=card["id"]))
        res = person.client.get(URL, {"key": card["public_code"]})
        self.assertEqual((res.data["status"], res.data["state"], res.data["can_publish"]), ("suspended", "suspended", False))

    def test_slug_and_old_slug_work_like_the_public_page(self):
        person = self.signup()
        self.buy(person)
        card = self.make_card(person)
        person.client.patch(f"{API}cards/{card['id']}", {"slug": "alice-one"}, format="json")
        person.client.patch(f"{API}cards/{card['id']}", {"slug": "alice-two"}, format="json")
        for key in ("alice-two", "ALICE-ONE", card["public_code"]):
            res = person.client.get(URL, {"key": key})
            self.assertEqual((res.status_code, res.data.get("id")), (200, card["id"]), key)

    def _company(self):
        owner = self.signup("owner@example.com", "Olivia Owner")
        ws = self.company(owner)
        admin = self.join(self.invite(owner, ws, "admin@example.com", role="admin"))
        emp = self.join(self.invite(owner, ws, "eve@example.com"))
        return owner, ws, admin, emp

    def test_company_owner_and_admin_may_look_up_a_card_of_the_company(self):
        owner, ws, admin, emp = self._company()
        card = self.make_card(owner, ws)
        for who in (owner, admin):
            res = who.client.get(URL, {"key": card["public_code"]})
            self.assertEqual(res.status_code, 200, res.content)
            self.assertEqual(res.data["workspace_kind"], "company")
        self.assertTrue(owner.client.get(URL, {"key": card["public_code"]}).data["can_publish"])
        # an admin may not publish the owner's card: the blocker says so
        self.assertEqual(admin.client.get(URL, {"key": card["public_code"]}).data["publish_blocker"], "forbidden")
        self.assertFalse(admin.client.get(URL, {"key": card["public_code"]}).data["can_publish"])

    def test_employee_only_on_their_own_card(self):
        owner, ws, admin, emp = self._company()
        card = self.make_card(owner, ws)
        res = emp.client.get(URL, {"key": card["public_code"]})
        self.assertEqual(res.status_code, 404)
        mine = emp.client.get(f"{API}workspaces/{ws}/cards").data
        mine = (mine["results"] if isinstance(mine, dict) else mine)[0]
        res = emp.client.get(URL, {"key": mine["public_code"]})
        self.assertEqual((res.status_code, res.data["role"]), (200, "employee"))

    def test_non_editors_get_exactly_the_answer_for_an_unknown_card(self):
        owner = self.signup()
        self.buy(owner)
        card = self.make_card(owner)
        stranger = self.signup("bob@example.com", "Bob Stranger")
        owner_ws_company, _, _, emp = self._company()
        unknown = APIClient().get(URL, {"key": "nosuchcard"})
        self.assertEqual(unknown.status_code, 404)
        answers = [
            APIClient().get(URL, {"key": card["public_code"]}),
            stranger.client.get(URL, {"key": card["public_code"]}),
            stranger.client.get(URL, {"key": "nosuchcard"}),
            emp.client.get(URL, {"key": card["public_code"]}),
            APIClient().get(URL),
            owner.client.get(URL),
            owner.client.get(URL, {"key": "nosuchcard"}),
        ]
        for res in answers:
            self.assertEqual(res.status_code, 404)
            self.assertEqual(res.content, unknown.content)

    def test_query_count_is_small(self):
        person = self.signup()
        self.buy(person)
        card = self.make_card(person)
        with CaptureQueriesContext(connection) as ctx:
            person.client.get(URL, {"key": card["public_code"]})
        self.assertLessEqual(len(ctx), 25, [q["sql"][:80] for q in ctx])
