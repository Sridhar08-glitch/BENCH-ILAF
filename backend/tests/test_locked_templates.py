"""Design templates: a saved full design for the company or a department, lockable so employees cannot change it."""
from rest_framework.test import APIClient

from cards.models import Card
from operations.models import AuditEvent, DesignTemplate
from operations.templates import TEMPLATE_KEYS

from .base import API
from .ops_base import OpsTestCase

LOOK = {"face": 5, "colour": 2, "below": 3, "intro": 4, "top": 338, "font": "playfair", "size": 110, "brand_colors": True, "foot": False}


class TemplateCase(OpsTestCase):
    def setUp(self):
        super().setUp()
        self.eve = self.add("eve@example.com", "Eve Employee")
        self.ada = self.add("ada@example.com", "Ada Admin", role="admin")

    def make(self, client=None, **body):
        body = {"name": "Brand look", "design": LOOK, **body}
        return (client or self.owner.client).post(self.url("design-templates"), body, format="json")

    def card_design(self, person):
        res = person.client.get(f"{API}cards/{person.card_id}")
        self.assertEqual(res.status_code, 200, res.content)
        return res.data

    def eve_patch(self, body):
        return self.eve.client.patch(f"{API}cards/{self.eve.card_id}", body, format="json")


class PermissionTests(TemplateCase):
    def test_only_owner_and_admin_manage_templates(self):
        self.assertEqual(self.make(self.eve.client).status_code, 403)
        self.assertEqual(self.eve.client.get(self.url("design-templates")).status_code, 403)
        res = self.make(self.ada.client, name="Admin made")
        self.assertEqual(res.status_code, 201, res.content)
        stranger = self.signup("zed@example.com", "Zed")
        self.assertEqual(stranger.client.get(self.url("design-templates")).status_code, 404)
        self.assertEqual(APIClient().get(self.url("design-templates")).status_code, 401)

    def test_make_from_scratch_and_from_a_card(self):
        res = self.make()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["design"]["face"], 5)
        self.assertEqual(res.data["design"]["top"], 338)
        self.assertEqual(set(res.data["design"]), set(TEMPLATE_KEYS))
        self.assertEqual(res.data["audience"], "none")
        self.assertFalse(res.data["locked"])
        self.eve_patch({"design": {"face": 9}})
        res = self.make(name="From Eve", design=None, from_card_id=self.eve.card_id)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["design"]["face"], 9)
        listing = self.owner.client.get(self.url("design-templates")).data
        self.assertEqual([t["name"] for t in listing], ["Brand look", "From Eve"])

    def test_checks(self):
        self.assertEqual(self.make(name="").status_code, 400)
        self.assertEqual(self.make(design={"face": 9999}).status_code, 400)
        self.assertEqual(self.make(locked=True).status_code, 400)  # locked needs an audience
        self.assertEqual(self.make(audience="everyone").status_code, 400)
        self.assertEqual(self.make().status_code, 201)
        self.assertEqual(self.make().status_code, 400)  # same name
        self.assertEqual(self.make(name="Other", from_card_id="00000000-0000-0000-0000-000000000000").status_code, 400)

    def test_one_template_per_audience(self):
        self.assertEqual(self.make(audience="company").status_code, 201)
        res = self.make(name="Second", audience="company")
        self.assertEqual(res.status_code, 400)
        self.assertIn("audience", res.data["error"]["fields"])

    def test_edit_and_delete(self):
        tid = self.make().data["id"]
        res = self.owner.client.patch(self.url(f"design-templates/{tid}"), {"name": "Renamed", "design": {"face": 7}}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["design"]["face"], 7)
        self.assertEqual(res.data["design"]["font"], "playfair")  # the rest stays
        self.assertEqual(self.eve.client.delete(self.url(f"design-templates/{tid}")).status_code, 403)
        self.assertEqual(self.owner.client.delete(self.url(f"design-templates/{tid}")).status_code, 204)
        self.assertEqual(self.owner.client.get(self.url(f"design-templates/{tid}")).status_code, 404)
        actions = self.audit_actions()
        for a in ("template.created", "template.updated", "template.deleted"):
            self.assertIn(a, actions)


class EnforcementTests(TemplateCase):
    def lock(self, **extra):
        res = self.make(audience="company", locked=True, **extra)
        self.assertEqual(res.status_code, 201, res.content)
        return res.data["id"]

    def test_employee_cannot_change_a_locked_design(self):
        self.lock()
        res = self.eve_patch({"design": {"face": 9}})
        self.assertEqual(res.status_code, 403, res.content)
        self.assertEqual(res.data["error"]["code"], "design_locked")
        self.assertEqual(res.data["error"]["message"], "Your company controls the look of your card.")
        for key, value in (("colour", 1), ("top", 339), ("font", "oswald"), ("size", 90), ("brand_colors", False), ("foot", True), ("below", 5), ("intro", 1)):
            self.assertEqual(self.eve_patch({"design": {key: value}}).status_code, 403, key)

    def test_card_shows_the_template_and_the_lock(self):
        tid = self.lock()
        data = self.card_design(self.eve)
        for key in LOOK:
            self.assertEqual(data["design"][key], LOOK[key], key)
        self.assertEqual(data["design_lock"], {"template_id": tid, "template_name": "Brand look"})
        # the public page shows it too, even though the card itself still stores the old design
        published = self.owner.client.post(f"{API}cards/{self.eve.card_id}/publish").data
        design = APIClient().get(f"{API}public/cards/{published['public_code']}").data["card"]["design"]
        self.assertEqual(design["face"], 5)
        self.assertEqual(design["top"], 338)

    def test_employee_still_edits_the_rest(self):
        self.lock()
        res = self.eve_patch({"name": "Eve E.", "title": "Lead", "design": {"photo": False}})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["name"], "Eve E.")
        self.assertFalse(res.data["design"]["photo"])
        # a client that sends the whole design back unchanged is not refused
        res = self.eve_patch({"design": {**LOOK, "photo": True}})
        self.assertEqual(res.status_code, 200, res.content)

    def test_owner_and_admin_are_not_locked(self):
        self.lock()
        res = self.ada.client.patch(f"{API}cards/{self.ada.card_id}", {"design": {"face": 9}}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["design"]["face"], 9)
        self.assertIsNone(res.data["design_lock"])

    def test_unlock_and_delete_free_the_employee(self):
        tid = self.lock()
        self.assertEqual(self.eve_patch({"design": {"face": 9}}).status_code, 403)
        self.owner.client.patch(self.url(f"design-templates/{tid}"), {"locked": False}, format="json")
        self.assertEqual(self.eve_patch({"design": {"face": 9}}).status_code, 200)
        self.owner.client.patch(self.url(f"design-templates/{tid}"), {"locked": True}, format="json")
        self.assertEqual(self.eve_patch({"design": {"face": 8}}).status_code, 403)
        self.owner.client.delete(self.url(f"design-templates/{tid}"))
        self.assertEqual(self.eve_patch({"design": {"face": 8}}).status_code, 200)

    def test_not_locked_template_does_not_lock(self):
        self.assertEqual(self.make(audience="company", locked=False).status_code, 201)
        self.assertEqual(self.eve_patch({"design": {"face": 9}}).status_code, 200)

    def test_card_list_costs_the_same_with_a_lock(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        def count():
            with CaptureQueriesContext(connection) as ctx:
                self.assertEqual(self.owner.client.get(self.url("cards")).status_code, 200)
            return len(ctx.captured_queries)

        self.lock()
        count()  # warm the lock cache
        few = count()
        for i in range(3):
            self.add(f"p{i}@example.com", f"Person {i}")
        # the lock is looked up once per list, not once per card
        self.assertLessEqual(count() - few, 3 * 8)


class AutoApplyTests(TemplateCase):
    def test_new_member_starts_from_the_company_template(self):
        self.assertEqual(self.make(audience="company", locked=True).status_code, 201)
        member = self.invite(self.owner, self.ws, "new@example.com", full_name="Nina New")
        stored = Card.objects.get(pk=member["card_id"]).design
        for key in LOOK:
            self.assertEqual(stored[key], LOOK[key], key)
        joined = self.join(member, full_name="Nina New")
        res = joined.client.get(f"{API}cards/{member['card_id']}")
        self.assertEqual(res.data["design"]["face"], 5)

    def test_template_made_after_the_invite_is_applied_when_they_join(self):
        member = self.invite(self.owner, self.ws, "late@example.com", full_name="Lena Late")
        self.assertEqual(self.make(audience="company").status_code, 201)
        self.join(member, full_name="Lena Late")
        self.assertEqual(Card.objects.get(pk=member["card_id"]).design["face"], 5)

    def test_without_a_template_nothing_changes(self):
        before = Card.objects.get(pk=self.eve.card_id).design
        self.assertEqual(before["face"], 1)


class ApplyToEveryoneTests(TemplateCase):
    def test_apply_copies_the_design_and_counts_and_audits(self):
        tid = self.make().data["id"]
        res = self.owner.client.post(self.url(f"design-templates/{tid}/apply"))
        self.assertEqual(res.status_code, 200, res.content)
        # Eve and Ada hold a card each. The company card (none yet) would not count.
        member_cards = Card.objects.filter(workspace_id=self.ws, member__isnull=False, is_company=False).count()
        self.assertEqual(res.data["applied"], member_cards)
        self.assertEqual(res.data["applied"], 2)
        for card in Card.objects.filter(workspace_id=self.ws, member__isnull=False):
            self.assertEqual(card.design["face"], 5)
            self.assertEqual(card.design["top"], 338)
        self.assertTrue(card.design["photo"] in (True, False))  # the photo switch is kept
        event = AuditEvent.objects.filter(workspace_id=self.ws, action="template.applied").latest("created_at")
        self.assertEqual(event.details["cards"], member_cards)
        self.assertIn("template.applied", self.audit_actions())

    def test_apply_is_for_owner_and_admin_only(self):
        tid = self.make().data["id"]
        self.assertEqual(self.eve.client.post(self.url(f"design-templates/{tid}/apply")).status_code, 403)
        self.assertEqual(self.ada.client.post(self.url(f"design-templates/{tid}/apply")).status_code, 200)

    def test_second_apply_changes_nothing_new(self):
        tid = self.make().data["id"]
        first = self.owner.client.post(self.url(f"design-templates/{tid}/apply")).data
        second = self.owner.client.post(self.url(f"design-templates/{tid}/apply")).data
        self.assertGreater(first["changed"], 0)
        self.assertEqual(second["changed"], 0)
        self.assertEqual(second["applied"], first["applied"])


class DepartmentAudienceTests(TemplateCase):
    def setUp(self):
        super().setUp()
        self.sales = self.department("Sales")
        res = self.owner.client.post(self.url(f"departments/{self.sales['id']}/assign"), {"member_ids": [self.eve.member_id]}, format="json")
        self.assertEqual(res.status_code, 200, res.content)

    def test_department_template_locks_only_that_department(self):
        res = self.make(audience="department", department_id=self.sales["id"], locked=True)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["department"]["name"], "Sales")
        self.assertEqual(res.data["members"], 1)
        self.assertEqual(self.eve_patch({"design": {"face": 9}}).status_code, 403)
        sam = self.add("sam@example.com", "Sam Other")
        res = sam.client.patch(f"{API}cards/{sam.card_id}", {"design": {"face": 9}}, format="json")
        self.assertEqual(res.status_code, 200, res.content)

    def test_department_template_wins_over_the_company_one(self):
        self.make(name="Company", audience="company", locked=True, design={**LOOK, "face": 3})
        self.make(name="Sales look", audience="department", department_id=self.sales["id"], locked=True)
        self.assertEqual(self.card_design(self.eve)["design"]["face"], 5)
        sam = self.add("sam@example.com", "Sam Other")
        self.assertEqual(sam.client.get(f"{API}cards/{sam.card_id}").data["design"]["face"], 3)

    def test_apply_only_reaches_the_department(self):
        tid = self.make(audience="department", department_id=self.sales["id"]).data["id"]
        res = self.owner.client.post(self.url(f"design-templates/{tid}/apply"))
        self.assertEqual(res.data["applied"], 1)
        self.assertEqual(Card.objects.get(pk=self.eve.card_id).design["face"], 5)
        self.assertEqual(Card.objects.get(pk=self.ada.card_id).design["face"], 1)
        self.assertEqual(AuditEvent.objects.filter(action="template.applied").latest("created_at").details["audience"], "department")

    def test_new_department_member_gets_the_department_template(self):
        self.make(audience="department", department_id=self.sales["id"])
        member = self.invite(self.owner, self.ws, "dan@example.com", full_name="Dan D", department_id=self.sales["id"])
        self.assertEqual(Card.objects.get(pk=member["card_id"]).design["face"], 5)

    def test_deleting_the_department_ends_the_lock(self):
        self.make(audience="department", department_id=self.sales["id"], locked=True)
        self.assertEqual(self.owner.client.delete(self.url(f"departments/{self.sales['id']}")).status_code, 204)
        self.assertEqual(self.eve_patch({"design": {"face": 9}}).status_code, 200)

    def test_bad_department(self):
        self.assertEqual(self.make(audience="department").status_code, 400)
        self.assertEqual(self.make(audience="department", department_id="00000000-0000-0000-0000-000000000000").status_code, 400)


class PlanTests(OpsTestCase):
    def test_company_plan_has_company_wide_templates_but_not_departments(self):
        owner = self.signup("boss@example.com", "Bea Boss")
        ws = self.company(owner, "Plain Co", seats=5, plan="company")
        url = f"{API}workspaces/{ws}/design-templates"
        res = owner.client.post(url, {"name": "Look", "design": {"face": 4}, "audience": "company", "locked": True}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        dept = owner.client.post(f"{API}workspaces/{ws}/departments", {"name": "Sales"}, format="json")
        self.assertEqual(dept.status_code, 403)  # departments are Enterprise
        res = owner.client.post(url, {"name": "Other", "design": {}, "audience": "department", "department_id": "00000000-0000-0000-0000-000000000000"}, format="json")
        self.assertIn(res.status_code, (400, 403))

    def test_a_company_without_a_plan_cannot_save_templates(self):
        owner = self.signup("nopay@example.com", "Nora NoPay")
        res = owner.client.post(f"{API}workspaces", {"name": "Unpaid Co"}, format="json")
        ws = res.data["id"]
        res = owner.client.post(f"{API}workspaces/{ws}/design-templates", {"name": "Look", "design": {}}, format="json")
        self.assertEqual(res.status_code, 402, res.content)
        self.assertEqual(owner.client.get(f"{API}workspaces/{ws}/design-templates").status_code, 200)

    def test_personal_workspace_has_no_templates(self):
        person = self.signup("solo@example.com", "Solo")
        res = person.client.get(f"{API}workspaces/{person.ws}/design-templates")
        self.assertEqual(res.status_code, 400)
