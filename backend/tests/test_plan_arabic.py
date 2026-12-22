"""Arabic plan names and feature lines: the public list, the staff editor and its audit, the seed, the fallback and the invoice."""
from django.core.management import call_command

from billing.models import Payment, Plan
from staff.models import StaffAuditEvent

from .base import API, ApiTestCase
from .bo_base import BackOfficeCase


class PlanArabicTests(ApiTestCase):
    def test_plans_list_carries_the_arabic_fields(self):
        call_command("seed_plans", verbosity=0)
        rows = {p["code"]: p for p in self.client_for().get(f"{API}plans").data}
        for row in rows.values():
            self.assertIn("name_ar", row)
            self.assertIn("features_ar", row)
        for code in ("professional", "starter", "team", "enterprise"):
            self.assertTrue(rows[code]["name_ar"], code)
            self.assertTrue(rows[code]["features_ar"], code)

    def test_seed_has_arabic_for_every_starting_plan(self):
        call_command("seed_plans", "--reset", verbosity=0)
        for code in ("free", "personal", "business", "company", "enterprise", "starter", "professional", "growth", "team"):
            plan = Plan.objects.get(code=code)
            self.assertTrue(plan.name_ar, code)
            self.assertEqual(len(plan.features_ar), len(plan.features), code)

    def test_fallback_to_english_when_empty(self):
        plan = Plan(code="x", name="Gold", name_ar="", features=["One"], features_ar=[])
        self.assertEqual(plan.name_for("ar"), "Gold")
        self.assertEqual(plan.features_for("ar"), ["One"])
        plan.name_ar, plan.features_ar = "ذهبي", ["واحد"]
        self.assertEqual(plan.name_for("ar"), "ذهبي")
        self.assertEqual(plan.features_for("ar"), ["واحد"])
        self.assertEqual(plan.name_for("en"), "Gold")
        self.assertEqual(plan.features_for("en"), ["One"])

    def test_invoice_uses_the_arabic_plan_name_for_an_arabic_account(self):
        person = self.signup()
        self.buy(person, "personal")
        Plan.objects.filter(code="personal").update(name_ar="الباقة الشخصية")
        p = Payment.objects.get(workspace_id=person.ws)
        url = f"{API}workspaces/{person.ws}/invoices/{p.id}/document"
        self.assertNotIn("الباقة الشخصية", person.client.get(url).content.decode())
        person.client.patch(f"{API}auth/me", {"language": "ar"}, format="json")
        self.assertIn("الباقة الشخصية", person.client.get(url).content.decode())


class StaffPlanArabicTests(BackOfficeCase):
    def url(self, code):
        return API + f"staff/plans/{code}"

    def test_admin_edits_arabic_and_it_is_audited(self):
        res = self.admin.client.patch(self.url("starter"), {"name_ar": " الانطلاقة ", "features_ar": ["أ", " ب "]}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data["name_ar"], "الانطلاقة")
        plan = Plan.objects.get(code="starter")
        self.assertEqual(plan.features_ar, ["أ", "ب"])
        event = StaffAuditEvent.objects.filter(action="plan.updated").latest("created_at")
        self.assertEqual(event.details["changes"]["name_ar"]["to"], "الانطلاقة")

    def test_bad_values_and_roles_are_refused(self):
        for body in ({"name_ar": "x" * 81}, {"name_ar": 5}, {"features_ar": "a"}, {"features_ar": [""]}, {"features_ar": ["x"] * 21}, {"features_ar": ["y" * 161]}):
            self.assertEqual(self.admin.client.patch(self.url("starter"), body, format="json").status_code, 400, body)
        self.assertEqual(self.admin.client.patch(self.url("starter"), {"name_ar": "", "features_ar": []}, format="json").status_code, 200)
        self.assertEqual(self.support.client.patch(self.url("starter"), {"name_ar": "x"}, format="json").status_code, 403)
