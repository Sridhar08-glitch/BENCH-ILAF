"""Signing up as a Company or Enterprise makes the company in the same step; the other types do not."""
from rest_framework.test import APIClient

from accounts.models import User
from workspaces.models import Member, Workspace

from .base import API, ApiTestCase


class SignupCompanyTests(ApiTestCase):
    def register(self, **extra):
        body = {"email": "boss@example.com", "password": "Sup3r-secret-pass", "full_name": "Boss Person", **extra}
        return APIClient().post(f"{API}auth/register", body, format="json")

    def test_company_type_with_a_name_creates_the_company_and_returns_its_id(self):
        res = self.register(account_type="company", company_name="Desert Rose Hotels")
        self.assertEqual(res.status_code, 201, res.content)
        ws = Workspace.objects.get(pk=res.data["company_workspace_id"])
        self.assertEqual((ws.kind, ws.name), ("company", "Desert Rose Hotels"))
        self.assertEqual(ws.brand.get("company_name"), "Desert Rose Hotels")
        member = Member.objects.get(workspace=ws)
        self.assertEqual((member.role, member.status, member.user.email), ("owner", "active", "boss@example.com"))
        # the personal workspace is still there
        self.assertTrue(Workspace.objects.filter(kind="personal", created_by__email="boss@example.com").exists())
        self.assertEqual(User.objects.get(email="boss@example.com").account_type, "company")

    def test_enterprise_type_also_creates_the_company(self):
        res = self.register(account_type="enterprise", company_name="Pearl Logistics")
        self.assertEqual(Workspace.objects.get(pk=res.data["company_workspace_id"]).name, "Pearl Logistics")

    def test_other_types_ignore_the_company_name(self):
        for kind in ("individual", "home_business"):
            res = self.register(email=f"{kind}@example.com", account_type=kind, company_name="Not Used")
            self.assertEqual(res.status_code, 201, res.content)
            self.assertNotIn("company_workspace_id", res.data)
        self.assertFalse(Workspace.objects.filter(kind="company").exists())

    def test_company_type_without_a_name_makes_no_company(self):
        res = self.register(account_type="company")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertNotIn("company_workspace_id", res.data)
        self.assertFalse(Workspace.objects.filter(kind="company").exists())

    def test_the_new_company_form_still_works(self):
        person = self.signup("owner@example.com", "Owner Person")
        res = person.client.post(f"{API}workspaces", {"name": "Second Co"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["kind"], "company")
