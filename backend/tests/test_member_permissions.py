"""Extra access flags for one employee, and automatic lead assignment."""
from django.core import mail
from rest_framework.test import APIClient

from leads.models import Lead
from workspaces.models import Member

from .base import API
from .ops_base import OpsTestCase


class PermissionCase(OpsTestCase):
    def setUp(self):
        super().setUp()
        self.eve = self.add("eve@example.com", "Eve Employee")
        self.sam = self.add("sam@example.com", "Sam Seller")
        self.admin = self.add("ada@example.com", "Ada Admin", role="admin")

    def give(self, person, flags, client=None):
        res = (client or self.owner.client).patch(self.url(f"members/{person.member_id}"), {"permissions": flags}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        return res

    def brand(self, client):
        return client.patch(f"{API}workspaces/{self.ws}", {"brand": {"company_name": "Acme Renamed"}}, format="json")

    def team(self, client):
        return client.get(self.url("members"))

    def invites(self, client, email):
        return client.post(self.url("invites"), {"invites": [{"email": email}]}, format="json")

    def leads(self, client):
        return client.get(self.url("leads"))

    def invoices(self, client):
        return client.get(self.url("invoices"))


class FlagTests(PermissionCase):
    def test_without_flags_every_area_is_closed_to_an_employee(self):
        c = self.eve.client
        self.assertEqual(self.brand(c).status_code, 403)
        self.assertEqual(self.team(c).status_code, 403)
        self.assertEqual(self.invites(c, "new@example.com").status_code, 403)
        self.assertEqual(self.invoices(c).status_code, 403)
        self.assertEqual(self.client_get_assignees(c), 403)

    def client_get_assignees(self, client):
        return client.get(self.url("lead-assignees")).status_code

    def test_edit_brand_opens_only_the_brand(self):
        self.give(self.eve, ["edit_brand"])
        c = self.eve.client
        self.assertEqual(self.brand(c).status_code, 200)
        self.assertEqual(c.patch(f"{API}workspaces/{self.ws}", {"name": "Hacked"}, format="json").status_code, 403)
        self.assertEqual(c.patch(f"{API}workspaces/{self.ws}", {"brand": {"directory_enabled": True}}, format="json").status_code, 403)
        self.assertEqual(self.team(c).status_code, 403)
        self.assertEqual(self.invoices(c).status_code, 403)
        self.assertEqual(self.client_get_assignees(c), 403)

    def test_manage_team_opens_the_team_only(self):
        self.give(self.eve, ["manage_team"])
        c = self.eve.client
        self.assertEqual(self.team(c).status_code, 200)
        self.assertEqual(self.invites(c, "new@example.com").status_code, 201)
        res = c.post(self.url("invites"), {"invites": [{"email": "boss@example.com", "role": "admin"}]}, format="json")
        self.assertEqual(res.status_code, 403)  # only the owner invites admins
        self.assertEqual(c.patch(self.url(f"members/{self.sam.member_id}"), {"status": "suspended"}, format="json").status_code, 403)
        self.assertEqual(self.brand(c).status_code, 403)
        self.assertEqual(self.invoices(c).status_code, 403)

    def test_view_billing_is_read_only(self):
        self.give(self.eve, ["view_billing"])
        c = self.eve.client
        self.assertEqual(self.invoices(c).status_code, 200)
        self.assertEqual(c.get(self.url("billing-profile")).status_code, 200)
        self.assertEqual(c.put(self.url("billing-profile"), {"legal_name": "X"}, format="json").status_code, 403)
        self.assertEqual(c.post(self.url("checkout"), {"plan": "company", "seats": 5}, format="json").status_code, 403)
        self.assertEqual(self.team(c).status_code, 403)
        me = c.get(f"{API}workspaces/{self.ws}").data
        self.assertFalse(me["subscription"]["can_manage_billing"])

    def test_view_leads_shows_company_contacts_and_allows_assigning_but_not_private_ones(self):
        self.give(self.eve, ["view_leads"])
        co = self.owner.client.post(f"{API}workspaces/{self.ws}/company-card")
        code = self.owner.client.post(f"{API}cards/{co.data['id']}/publish").data["public_code"]
        sam_code = self.owner.client.post(f"{API}cards/{self.sam.card_id}/publish").data["public_code"]
        for c, name in ((code, "Company Visitor"), (sam_code, "Sam Visitor")):
            res = APIClient().post(f"{API}public/cards/{c}/leads", {"name": name, "email": f"{name.split()[0].lower()}@example.com", "consent": True}, format="json")
            self.assertEqual(res.status_code, 201, res.content)
        names = [r["name"] for r in self.leads(self.eve.client).data["results"]]
        self.assertIn("Company Visitor", names)
        self.assertNotIn("Sam Visitor", names)  # an employee's own contact stays private, even from a flag holder
        self.assertEqual(self.client_get_assignees(self.eve.client), 200)
        lead = Lead.objects.get(name="Company Visitor")
        res = self.eve.client.patch(f"{API}leads/{lead.id}", {"assignee_id": self.sam.member_id}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(self.eve.client.get(self.url("leads.csv")).status_code, 200)
        self.assertEqual(self.brand(self.eve.client).status_code, 403)
        self.assertEqual(self.team(self.eve.client).status_code, 403)

    def test_plain_employee_without_view_leads_cannot_see_company_contacts(self):
        co = self.owner.client.post(f"{API}workspaces/{self.ws}/company-card")
        code = self.owner.client.post(f"{API}cards/{co.data['id']}/publish").data["public_code"]
        APIClient().post(f"{API}public/cards/{code}/leads", {"name": "Company Visitor", "email": "c@example.com", "consent": True}, format="json")
        self.assertEqual([r for r in self.leads(self.eve.client).data["results"] if r["name"] == "Company Visitor"], [])

    def test_owner_and_admin_keep_everything(self):
        for c in (self.owner.client, self.admin.client):
            self.assertEqual(self.brand(c).status_code, 200)
            self.assertEqual(self.team(c).status_code, 200)
            self.assertEqual(self.invoices(c).status_code, 200)
            self.assertEqual(self.client_get_assignees(c), 200)
        me = self.admin.client.get(self.url("me"))
        self.assertEqual(self.admin.client.get(f"{API}workspaces/{self.ws}").data["permissions"], ["edit_brand", "view_leads", "manage_team", "view_billing"])
        self.assertEqual(me.status_code, 200)

    def test_flags_show_in_the_member_list_and_the_employees_own_workspace(self):
        self.give(self.eve, ["manage_team", "view_leads"])
        rows = {m["id"]: m for m in self.team(self.owner.client).data}
        self.assertEqual(rows[self.eve.member_id]["permissions"], ["view_leads", "manage_team"])
        self.assertEqual(rows[self.sam.member_id]["permissions"], [])
        self.assertEqual(self.eve.client.get(f"{API}workspaces/{self.ws}").data["permissions"], ["view_leads", "manage_team"])
        self.assertEqual(self.sam.client.get(f"{API}workspaces/{self.ws}").data["permissions"], [])

    def test_only_owner_and_admin_can_change_flags_and_only_for_employees(self):
        res = self.eve.client.patch(self.url(f"members/{self.sam.member_id}"), {"permissions": ["view_leads"]}, format="json")
        self.assertEqual(res.status_code, 403)
        self.give(self.eve, ["manage_team"])
        res = self.eve.client.patch(self.url(f"members/{self.sam.member_id}"), {"permissions": ["view_leads"]}, format="json")
        self.assertEqual(res.status_code, 403)  # manage_team does not include changing access
        self.give(self.sam, ["view_leads"], client=self.admin.client)  # an admin may tick the boxes
        res = self.owner.client.patch(self.url(f"members/{self.admin.member_id}"), {"permissions": ["view_leads"]}, format="json")
        self.assertEqual(res.status_code, 400)
        res = self.owner.client.patch(self.url(f"members/{self.sam.member_id}"), {"permissions": ["root"]}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_changes_are_written_to_the_activity_log_once(self):
        self.give(self.eve, ["view_leads"])
        self.give(self.eve, ["view_leads"])  # no change, no second line
        self.give(self.eve, [])
        self.assertEqual(self.audit_actions().count("member.permissions_changed"), 2)

    def test_changing_the_role_clears_the_flags(self):
        self.give(self.eve, ["view_leads"])
        res = self.owner.client.patch(self.url(f"members/{self.eve.member_id}"), {"role": "admin"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(Member.objects.get(pk=self.eve.member_id).permissions, [])


class AutoAssignTests(PermissionCase):
    def setUp(self):
        super().setUp()
        self.owner.client.post(f"{API}cards/{self.eve.card_id}/publish")
        self.eve_code = self.owner.client.post(f"{API}cards/{self.eve.card_id}/publish").data["public_code"]
        self.sam_code = self.owner.client.post(f"{API}cards/{self.sam.card_id}/publish").data["public_code"]
        co = self.owner.client.post(f"{API}workspaces/{self.ws}/company-card")
        self.co_code = self.owner.client.post(f"{API}cards/{co.data['id']}/publish").data["public_code"]

    def lead(self, code, name):
        res = APIClient().post(f"{API}public/cards/{code}/leads", {"name": name, "email": f"{name.lower()}@example.com", "consent": True}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return Lead.objects.get(name=name)

    def mode(self, value):
        res = self.owner.client.patch(self.url("lead-settings"), {"auto_assign": value}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["auto_assign"], value)

    def test_default_gives_a_lead_to_the_card_holder_and_leaves_the_company_card_alone(self):
        self.assertEqual(self.owner.client.get(self.url("lead-settings")).data["auto_assign"], "card_owner")
        mail.outbox.clear()
        lead = self.lead(self.eve_code, "Alpha")
        self.assertEqual(str(lead.assignee_id), self.eve.member_id)
        self.assertFalse([m for m in mail.outbox if "assigned to you" in m.subject])  # the holder already got the new-contact mail
        self.assertIsNone(self.lead(self.co_code, "Beta").assignee_id)
        mine = self.eve.client.get(self.url("leads"), {"assignee": "me"}).data["results"]
        self.assertEqual([r["name"] for r in mine], ["Alpha"])

    def test_off_assigns_nobody(self):
        self.mode("off")
        self.assertIsNone(self.lead(self.eve_code, "Alpha").assignee_id)

    def test_round_robin_shares_company_contacts_among_employees_with_a_card_and_mails_them(self):
        self.mode("round_robin")
        mail.outbox.clear()
        first = self.lead(self.co_code, "Alpha")
        second = self.lead(self.co_code, "Beta")
        third = self.lead(self.co_code, "Gamma")
        got = [first.assignee_id, second.assignee_id, third.assignee_id]
        self.assertEqual({str(g) for g in got[:2]}, {self.eve.member_id, self.sam.member_id})
        self.assertEqual(got[2], got[0])
        assigned_mail = [m for m in mail.outbox if "A lead was assigned to you" in m.subject]
        self.assertEqual(len(assigned_mail), 3)
        # a private contact of an employee still goes to its holder only
        self.assertEqual(str(self.lead(self.eve_code, "Delta").assignee_id), self.eve.member_id)

    def test_round_robin_skips_suspended_people_and_people_without_a_card(self):
        self.mode("round_robin")
        Member.objects.filter(pk=self.sam.member_id).update(status="suspended")
        for name in ("Alpha", "Beta"):
            self.assertEqual(str(self.lead(self.co_code, name).assignee_id), self.eve.member_id)

    def test_assignment_mail_is_in_arabic_for_an_arabic_speaker(self):
        self.mode("round_robin")
        Member.objects.filter(pk__in=[self.eve.member_id, self.sam.member_id]).update(language="ar")
        mail.outbox.clear()
        self.lead(self.co_code, "Alpha")
        sent = [m for m in mail.outbox if m.to[0] in ("eve@example.com", "sam@example.com")]
        self.assertTrue(sent)
        self.assertNotIn("A lead was assigned", sent[0].subject)

    def test_only_managers_change_the_mode_and_it_must_be_valid(self):
        res = self.eve.client.patch(self.url("lead-settings"), {"auto_assign": "off"}, format="json")
        self.assertEqual(res.status_code, 403)
        res = self.owner.client.patch(self.url("lead-settings"), {"auto_assign": "random"}, format="json")
        self.assertEqual(res.status_code, 400)
