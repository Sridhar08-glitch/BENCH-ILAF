"""Staff and the account type: shown on the people and company lists and details, a filter, a count on the overview, and the
admin-only change of a person's account type (audited)."""
from accounts.models import User
from staff.models import StaffAuditEvent

from .base import API
from .staff_base import StaffTestCase


class StaffAccountTypeTests(StaffTestCase):
    def setUp(self):
        super().setUp()
        self.admin = self.make_staff("boss@ilaf.test", "admin")
        self.support = self.make_staff("help@ilaf.test", "support")
        self.reader = self.make_staff("reader@ilaf.test", "read_only")
        self.alice = self.signup("alice@example.com", "Alice Anderson")
        self.bob = self.signup("bob@example.com", "Bob Baker")
        # signup() registers people as home businesses, so these tests set the type they mean.
        User.objects.filter(email="alice@example.com").update(account_type="individual")
        User.objects.filter(email="bob@example.com").update(account_type="home_business")

    def test_people_list_and_detail_show_the_type(self):
        rows = {r["email"]: r for r in self.reader.client.get(API + "staff/people").data["results"]}
        self.assertEqual(rows["alice@example.com"]["account_type"], "individual")
        self.assertEqual(rows["bob@example.com"]["account_type"], "home_business")
        detail = self.reader.client.get(f"{API}staff/users/{self.bob.user['id']}").data
        self.assertEqual(detail["account_type"], "home_business")

    def test_people_filter_by_account_type(self):
        body = self.reader.client.get(API + "staff/people", {"account_type": "home_business"}).data
        self.assertEqual([r["email"] for r in body["results"]], ["bob@example.com"])
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["account_types"], ["individual", "home_business", "company", "enterprise"])
        # An unknown type is ignored, not an error.
        self.assertGreaterEqual(self.reader.client.get(API + "staff/people", {"account_type": "x"}).data["count"], 2)

    def test_companies_show_and_filter_by_owner_type(self):
        owner = self.company_with_owner("owner@acme.test", "Acme Ltd")
        User.objects.filter(email="owner@acme.test").update(account_type="company")
        rows = self.reader.client.get(API + "staff/companies").data["results"]
        self.assertEqual(rows[0]["owner_account_type"], "company")
        one = self.reader.client.get(API + "staff/companies", {"account_type": "company"}).data
        self.assertEqual(len(one["results"]), 1)
        none = self.reader.client.get(API + "staff/companies", {"account_type": "enterprise"}).data
        self.assertEqual(none["results"], [])
        detail = self.reader.client.get(f"{API}staff/companies/{owner.company}").data
        self.assertEqual(detail["owner"]["account_type"], "company")

    def test_overview_counts_by_type(self):
        counts = self.reader.client.get(API + "staff/overview").data["account_types"]
        self.assertEqual(counts, {"individual": 1, "home_business": 1, "company": 0, "enterprise": 0})

    def test_admin_changes_the_type_and_it_is_audited(self):
        res = self.admin.client.post(
            f"{API}staff/users/{self.alice.user['id']}/account-type", {"account_type": "enterprise", "reason": "Asked by phone"}, format="json"
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["account_type"], "enterprise")
        self.assertEqual(User.objects.get(email="alice@example.com").account_type, "enterprise")
        row = StaffAuditEvent.objects.get(action="user.account_type_changed")
        self.assertEqual(row.actor, self.admin.user)
        self.assertEqual(row.target_label, "alice@example.com")
        self.assertEqual((row.details["from"], row.details["to"]), ("individual", "enterprise"))
        # The customer sees it on their own account.
        self.assertEqual(self.alice.client.get(API + "auth/me").data["account_type"], "enterprise")

    def test_same_value_is_not_logged_again(self):
        self.admin.client.post(f"{API}staff/users/{self.alice.user['id']}/account-type", {"account_type": "individual"}, format="json")
        self.assertFalse(StaffAuditEvent.objects.filter(action="user.account_type_changed").exists())

    def test_only_admin_may_change_it(self):
        for who in (self.support, self.reader):
            res = who.client.post(f"{API}staff/users/{self.alice.user['id']}/account-type", {"account_type": "company"}, format="json")
            self.assertEqual(res.status_code, 403)
        self.assertEqual(User.objects.get(email="alice@example.com").account_type, "individual")
        self.assertFalse(StaffAuditEvent.objects.filter(action="user.account_type_changed").exists())
        # A customer is not staff at all.
        res = self.alice.client.post(f"{API}staff/users/{self.bob.user['id']}/account-type", {"account_type": "company"}, format="json")
        self.assertIn(res.status_code, (401, 403, 404))

    def test_bad_value_and_unknown_person(self):
        res = self.admin.client.post(f"{API}staff/users/{self.alice.user['id']}/account-type", {"account_type": "nope"}, format="json")
        self.assertEqual(res.status_code, 400)
        res = self.admin.client.post(f"{API}staff/users/00000000-0000-0000-0000-000000000000/account-type", {"account_type": "company"}, format="json")
        self.assertEqual(res.status_code, 404)
