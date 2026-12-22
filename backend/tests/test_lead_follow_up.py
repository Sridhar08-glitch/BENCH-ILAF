"""Follow-up dates and reminders, categories, saving a BENCH profile as a contact, the funnel and "admins see every contact"."""
from datetime import timedelta

from django.core import mail
from django.utils import timezone

from leads.models import Lead
from leads.reminders import send_due_reminders

from .base import API
from .test_lead_workflow import LeadWorkflowCase


class OrganiseTests(LeadWorkflowCase):
    def test_category_interest_and_follow_up_are_saved_and_listed(self):
        lead = self.lead_for(self.co)
        when = (timezone.now() + timedelta(days=3)).isoformat()
        res = self.patch(self.owner.client, lead, {
            "category": "Potential client", "industry": "Interiors", "interest": "Office fit-out", "requirements": "50 desks",
            "follow_up_at": when,
        })
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["category"], "Potential client")
        self.assertEqual(res.data["requirements"], "50 desks")
        self.assertIsNotNone(res.data["follow_up_at"])
        self.assertIn("follow_up_set", [a["kind"] for a in res.data["activity"]])
        listing = self.owner.client.get(f"{API}workspaces/{self.ws}/leads?category=potential client&follow_up=pending")
        self.assertEqual(listing.data["count"], 1)
        none = self.owner.client.get(f"{API}workspaces/{self.ws}/leads?follow_up=overdue")
        self.assertEqual(none.data["count"], 0)
        facets = self.owner.client.get(f"{API}workspaces/{self.ws}/leads/facets")
        self.assertEqual(facets.data["categories"], [{"name": "Potential client", "count": 1}])

    def test_bad_follow_up_date_is_refused_and_null_clears_it(self):
        lead = self.lead_for(self.co)
        self.assertEqual(self.patch(self.owner.client, lead, {"follow_up_at": "next week"}).status_code, 400)
        self.patch(self.owner.client, lead, {"follow_up_at": "2030-01-05"})
        cleared = self.patch(self.owner.client, lead, {"follow_up_at": None})
        self.assertIsNone(cleared.data["follow_up_at"])

    def test_manual_contact_accepts_the_new_fields(self):
        res = self.owner.client.post(f"{API}workspaces/{self.ws}/leads", {
            "name": "Khalid Al-Naimi", "company": "ABC Trading", "category": "Potential client", "interest": "Office solutions",
            "event_name": "Project Qatar", "source": "event", "follow_up_at": "2030-02-01",
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["interest"], "Office solutions")


class ReminderTests(LeadWorkflowCase):
    def test_reminder_goes_out_once_and_again_after_a_new_date(self):
        lead = self.lead_for(self.co)
        self.patch(self.owner.client, lead, {"assignee_id": self.sam.member_id})
        Lead.objects.filter(pk=lead.pk).update(follow_up_at=timezone.now() - timedelta(minutes=5))
        mail.outbox.clear()
        self.assertEqual(send_due_reminders(), 1)
        self.assertEqual([m.to for m in mail.outbox], [["sam@example.com"]])
        self.assertEqual(send_due_reminders(), 0)
        self.patch(self.owner.client, lead, {"follow_up_at": (timezone.now() + timedelta(days=1)).isoformat()})
        lead.refresh_from_db()
        self.assertIsNone(lead.follow_up_reminded_at)

    def test_won_contacts_are_not_reminded(self):
        lead = self.lead_for(self.co)
        Lead.objects.filter(pk=lead.pk).update(follow_up_at=timezone.now() - timedelta(minutes=5), status="won")
        mail.outbox.clear()
        self.assertEqual(send_due_reminders(), 0)
        self.assertEqual(mail.outbox, [])


class SaveProfileTests(LeadWorkflowCase):
    def test_save_a_profile_once(self):
        url = f"{API}workspaces/{self.ws}/leads/from-profile"
        res = self.owner.client.post(url, {"card": self.sam.code, "category": "Partner", "follow_up_at": "2030-03-01"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["source"], "bench_profile")
        self.assertEqual(res.data["category"], "Partner")
        again = self.owner.client.post(url, {"card": f"https://x.test/c/{self.sam.code}"}, format="json")
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.data["id"], res.data["id"])

    def test_unknown_profile_is_refused(self):
        res = self.owner.client.post(f"{API}workspaces/{self.ws}/leads/from-profile", {"card": "nope-nope"}, format="json")
        self.assertEqual(res.status_code, 400)


class AdminSeesAllTests(LeadWorkflowCase):
    def test_setting_lets_admin_see_an_employees_unshared_contact(self):
        lead = self.lead_for(self.eve, name="Private Person")
        self.assertEqual(self.admin.client.get(f"{API}leads/{lead.id}").status_code, 404)
        res = self.owner.client.patch(f"{API}workspaces/{self.ws}/lead-settings", {"admin_sees_all": True}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data["admin_sees_all"])
        self.assertEqual(self.admin.client.get(f"{API}leads/{lead.id}").status_code, 200)
        listing = self.admin.client.get(f"{API}workspaces/{self.ws}/leads")
        self.assertIn(str(lead.id), [r["id"] for r in listing.data["results"]])
        # Another employee still does not see it.
        self.assertEqual(self.sam.client.get(f"{API}leads/{lead.id}").status_code, 404)


class AnalyticsTests(LeadWorkflowCase):
    def test_follow_ups_and_funnel(self):
        a = self.lead_for(self.co, name="Alpha One")
        b = self.lead_for(self.co, name="Beta Two")
        self.patch(self.owner.client, a, {"status": "won"})
        self.patch(self.owner.client, b, {"follow_up_at": (timezone.now() - timedelta(days=1)).isoformat()})
        res = self.owner.client.get(f"{API}workspaces/{self.ws}/analytics")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["follow_ups"]["pending"], 1)
        self.assertEqual(res.data["follow_ups"]["overdue"], 1)
        stages = {s["key"]: s["count"] for s in res.data["funnel"]["stages"]}
        self.assertEqual(stages, {"new": 2, "contacted": 1, "qualified": 1, "won": 1})
