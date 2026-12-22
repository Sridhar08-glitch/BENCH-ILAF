"""Per-plan feature switches (Plan.feature_keys): every key blocked and allowed per plan, old plans unchanged, the union rule for a
person, the staff editor and its audit, and the Arabic text of plan_feature."""
from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APIClient

from billing.features import FEATURE_KEYS, NEW_PLAN_KEYS, user_keys, workspace_keys
from billing.models import Plan, Subscription
from staff.models import StaffAuditEvent
from workspaces.models import Workspace

from .base import API, ApiTestCase
from .bo_base import BackOfficeCase
from .network_base import NetworkHelpers


def put_on(ws, keys, code="limited"):
    """Give a workspace a live subscription to a plan that includes only `keys`."""
    now = timezone.now()
    plan, _ = Plan.objects.update_or_create(
        code=code, defaults={"name": code, "kind": "company", "interval": "month", "price_minor": 1000, "per_seat": True,
                             "feature_keys": list(keys)},
    )
    Subscription.objects.update_or_create(
        workspace_id=ws, defaults={"plan": plan, "status": "active", "seats_total": 5, "starts_at": now - timedelta(days=1),
                                   "ends_at": now + timedelta(days=30)},
    )


def refused(case, res, key):
    case.assertEqual(res.status_code, 403, res.content)
    error = res.json()["error"]
    case.assertEqual(error["code"], "plan_feature")
    case.assertEqual(error["data"], {"feature": key})


def in_days(n):
    return (timezone.now() + timedelta(days=n)).isoformat()


class PlanFeatureCase(NetworkHelpers, ApiTestCase):
    def setUp(self):
        super().setUp()
        self.owner = self.signup("owner@acme.test", "Olivia Owner")
        self.ws = self.company(self.owner, "Acme Ltd")  # Enterprise: the Enterprise rules never get in the way
        self.card = self.published_card(self.owner, ws=self.ws, name="Olivia")
        self.url = f"{API}workspaces/{self.ws}/"

    def without(self, key):
        put_on(self.ws, [k for k in FEATURE_KEYS if k != key])


class CatalogueTests(ApiTestCase):
    def test_every_plan_has_its_keys(self):
        for code in ("personal", "business", "company", "card"):  # the retired plans keep every key
            plan = Plan.objects.filter(code=code).first()
            if plan:
                self.assertEqual(plan.feature_keys, FEATURE_KEYS, code)
        self.assertEqual(Plan.objects.get(code="free").feature_keys, [])  # the free week includes nothing paid
        for code, keys in NEW_PLAN_KEYS.items():
            self.assertEqual(Plan.objects.get(code=code).feature_keys, keys)
        self.assertEqual(NEW_PLAN_KEYS["enterprise"], FEATURE_KEYS)  # Enterprise absorbed Growth
        self.assertEqual(NEW_PLAN_KEYS["growth"], FEATURE_KEYS)
        for key in ("suggestions", "partnerships"):
            self.assertEqual([c for c, k in NEW_PLAN_KEYS.items() if key in k], ["growth", "enterprise"])
        self.assertEqual(NEW_PLAN_KEYS["professional"], ["events", "network", "analytics_full", "integrations_basic"])
        self.assertEqual(NEW_PLAN_KEYS["starter"], ["store", "events", "analytics_full"])
        self.assertEqual(NEW_PLAN_KEYS["team"], ["store", "events", "network", "analytics_full", "team", "brand", "integrations_basic"])
        for key in ("suggestions", "partnerships", "network", "team", "brand"):
            self.assertNotIn(key, NEW_PLAN_KEYS["starter"])

    def test_public_list_and_subscription_carry_the_keys(self):
        plans = {p["code"]: p for p in APIClient().get(API + "plans").data}
        self.assertEqual(plans["starter"]["feature_keys"], NEW_PLAN_KEYS["starter"])
        self.assertEqual(plans["enterprise"]["feature_keys"], FEATURE_KEYS)
        person = self.signup()
        self.assertEqual(person.client.get(f"{API}workspaces/{person.ws}/subscription").data["feature_keys"], [])  # no plan: nothing paid
        put_on(person.ws, ["events"])
        self.assertEqual(person.client.get(f"{API}workspaces/{person.ws}/subscription").data["feature_keys"], ["events"])


class WorkspaceGateTests(PlanFeatureCase):
    def test_no_subscription_row_behaves_like_the_free_plan(self):
        person = self.signup("old@x.test", "Old Timer")
        self.assertEqual(workspace_keys(Workspace.objects.get(pk=person.ws)), [])
        res = person.client.post(f"{API}workspaces/{person.ws}/events", {"title": "Meetup", "starts_at": in_days(3)}, format="json")
        refused(self, res, "events")
        # even when the free plan row is missing
        Plan.objects.filter(code="free").delete()
        self.assertEqual(workspace_keys(Workspace.objects.get(pk=person.ws)), [])

    def test_events(self):
        body = {"title": "Meetup", "starts_at": in_days(3)}
        self.without("events")
        refused(self, self.owner.client.post(self.url + "events", body, format="json"), "events")
        self.assertEqual(self.owner.client.get(self.url + "events").status_code, 200)  # reading stays possible
        put_on(self.ws, ["events"])
        self.assertEqual(self.owner.client.post(self.url + "events", body, format="json").status_code, 201)

    def test_store_owner_endpoints_blocked_but_public_store_still_works(self):
        url = f"{API}cards/{self.card['id']}/products"
        self.without("store")
        refused(self, self.owner.client.post(url, {"title": "Cake", "price": 5}, format="json"), "store")
        refused(self, self.owner.client.patch(f"{API}cards/{self.card['id']}/store-settings", {}, format="json"), "store")
        self.assertEqual(self.owner.client.get(url).status_code, 200)
        self.assertEqual(APIClient().get(f"{API}public/cards/{self.card['public_code']}/products").status_code, 200)
        put_on(self.ws, ["store"])
        res = self.owner.client.post(url, {"title": "Cake", "price": 5}, format="json")
        self.assertNotEqual((res.json().get("error") or {}).get("code"), "plan_feature")

    def test_team_invites_and_import(self):
        self.without("team")
        refused(self, self.owner.client.post(self.url + "invites", {"invites": [{"email": "e@x.test"}]}, format="json"), "team")
        refused(self, self.owner.client.post(self.url + "members/import", {}, format="json"), "team")
        put_on(self.ws, ["team"])
        self.assertEqual(self.owner.client.post(self.url + "invites", {"invites": [{"email": "e@x.test"}]}, format="json").status_code, 201)

    def test_brand_center(self):
        self.without("brand")
        refused(self, self.owner.client.patch(self.url[:-1], {"brand": {"company_name": "Acme"}}, format="json"), "brand")
        refused(self, self.owner.client.post(self.url + "logo", {}, format="json"), "brand")
        self.assertEqual(self.owner.client.patch(self.url[:-1], {"name": "Renamed"}, format="json").status_code, 200)  # not the brand
        put_on(self.ws, ["brand"])
        self.assertEqual(self.owner.client.patch(self.url[:-1], {"brand": {"company_name": "Acme"}}, format="json").status_code, 200)

    def test_integrations_basic_is_separate_from_the_enterprise_gate(self):
        self.without("integrations_basic")
        refused(self, self.owner.client.post(self.url + "webhooks", {"url": "https://x.test/h"}, format="json"), "integrations_basic")
        refused(self, self.owner.client.post(self.url + "api-keys", {"name": "k"}, format="json"), "integrations_basic")
        # With the key, a non-Enterprise plan still meets the Enterprise rule, unchanged.
        put_on(self.ws, ["integrations_basic"])
        res = self.owner.client.post(self.url + "api-keys", {"name": "k"}, format="json")
        self.assertEqual(res.json()["error"]["code"], "plan_limit")

    def test_analytics_full_only_gates_the_detail_views(self):
        self.without("analytics_full")
        for part in ("people", "departments", "links", "sources"):
            refused(self, self.owner.client.get(f"{self.url}analytics/{part}"), "analytics_full")
        self.assertEqual(self.owner.client.get(self.url + "analytics").status_code, 200)
        put_on(self.ws, ["analytics_full"])
        self.assertEqual(self.owner.client.get(self.url + "analytics/links").status_code, 200)

    def test_signed_out_call_is_still_401(self):
        self.without("events")
        self.assertEqual(APIClient().post(self.url + "events", {}, format="json").status_code, 401)

    def test_arabic_text(self):
        self.without("events")
        res = self.owner.client.post(self.url + "events", {}, format="json", HTTP_X_LANGUAGE="ar")
        self.assertEqual(res.json()["error"]["code"], "plan_feature")
        self.assertIn("خطتك", res.json()["error"]["message"])


class PersonGateTests(PlanFeatureCase):
    def setUp(self):
        super().setUp()
        self.switch("on")
        self.a = self.person("a@x.test", "Alpha")
        self.b = self.person("b@x.test", "Bravo")
        self.befriend(self.a, self.b)

    def test_network_suggestions_and_partnerships(self):
        put_on(self.a.ws, ["store"])
        refused(self, self.a.client.get(f"{API}network/suggestions"), "suggestions")
        refused(self, self.a.client.get(f"{API}discover"), "network")
        refused(self, self.a.client.post(f"{API}network/connections", {"card_id": self.b.card}, format="json"), "network")
        refused(self, self.a.client.get(f"{API}partnerships"), "partnerships")
        refused(self, self.a.client.post(f"{API}partnerships", {"to_user_id": self.b.uid, "title": "T", "message": "M", "kind": "partnership"}, format="json"), "partnerships")
        # Bravo is still on a workspace with every key.
        self.assertEqual(self.b.client.get(f"{API}network/suggestions").status_code, 200)
        self.assertEqual(self.b.client.get(f"{API}partnerships").status_code, 200)
        put_on(self.a.ws, ["network", "suggestions", "partnerships"])
        self.assertEqual(self.a.client.get(f"{API}network/suggestions").status_code, 200)
        self.assertEqual(self.a.client.get(f"{API}partnerships").status_code, 200)

    def test_a_person_gets_the_union_of_their_workspaces(self):
        put_on(self.a.ws, ["store"])
        user = self.a.user_obj
        self.assertEqual(user_keys(user), ["store"])
        ws2 = self.company(self.a, "Alpha Co")
        put_on(ws2, ["network", "partnerships"], code="limited2")
        self.assertEqual(user_keys(user), ["store", "network", "partnerships"])
        self.assertEqual(self.a.client.get(f"{API}partnerships").status_code, 200)
        refused(self, self.a.client.get(f"{API}network/suggestions"), "suggestions")


class StaffPlanKeysTests(BackOfficeCase):
    def url(self, code):
        return API + f"staff/plans/{code}"

    def test_admin_edits_the_keys_and_it_is_audited(self):
        res = self.admin.client.patch(self.url("starter"), {"feature_keys": ["events", "store"]}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data["feature_keys"], ["store", "events"])  # catalogue order
        self.assertEqual(Plan.objects.get(code="starter").feature_keys, ["store", "events"])
        event = StaffAuditEvent.objects.filter(action="plan.updated").latest("created_at")
        self.assertEqual(event.target_id, "starter")
        self.assertEqual(event.details["changes"]["feature_keys"]["to"], ["store", "events"])

    def test_bad_keys_and_roles_are_refused(self):
        for bad in (["nope"], "store", ["store", "store"], [1]):
            self.assertEqual(self.admin.client.patch(self.url("starter"), {"feature_keys": bad}, format="json").status_code, 400, bad)
        self.assertEqual(self.support.client.patch(self.url("starter"), {"feature_keys": []}, format="json").status_code, 403)

    def test_staff_plans_table_lists_keys_and_catalogue(self):
        res = self.admin.client.get(API + "staff/billing")
        self.assertEqual(res.status_code, 200)
        plans = {p["code"]: p for p in res.data["plans"]}
        self.assertEqual(plans["enterprise"]["feature_keys"], FEATURE_KEYS)
        self.assertEqual([c["key"] for c in res.data["feature_catalogue"]], FEATURE_KEYS)
