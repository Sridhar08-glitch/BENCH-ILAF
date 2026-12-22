"""E-mail alerts: new leads (switch and company-wide alert with a 5 minute gap), view milestones, view spikes, unsubscribe links."""
from datetime import timedelta
from io import StringIO
from unittest import mock

from django.core import mail
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from analytics.models import Event
from leads.models import Lead
from notify import alerts
from notify.models import AlertPreference, LeadAlertState, MilestoneLog, SpikeLog
from workspaces.models import Member

from .base import API, ApiTestCase
from .ops_base import OpsTestCase


def run_command(*args):
    out = StringIO()
    call_command("send_milestone_alerts", *args, stdout=out)
    return out.getvalue()


def add_views(card_id, n, when=None):
    """n view events in one row (a row counts its weight)."""
    row = Event.objects.create(card_id=card_id, type="view", weight=n)
    if when:
        Event.objects.filter(pk=row.pk).update(created_at=when)


class PreferenceTests(OpsTestCase):
    def setUp(self):
        super().setUp()
        self.eve = self.add("eve@example.com", "Eve Employee")
        self.ada = self.add("ada@example.com", "Ada Admin", role="admin")

    def test_defaults(self):
        res = self.eve.client.get(self.url("notification-preferences"))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, {
            "lead_email": True, "lead_email_all": None, "can_lead_email_all": False, "milestone_email": True, "spike_email": False,
            "order_email": True, "event_email": True, "review_email": True,
        })
        res = self.ada.client.get(self.url("notification-preferences"))
        self.assertFalse(res.data["lead_email_all"])
        self.assertTrue(res.data["can_lead_email_all"])

    def test_person_edits_only_their_own(self):
        res = self.eve.client.patch(self.url("notification-preferences"), {"spike_email": True, "milestone_email": False}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data["spike_email"])
        self.assertFalse(AlertPreference.objects.get(user__email="eve@example.com").milestone_email)
        self.assertFalse(AlertPreference.objects.filter(user__email="ada@example.com").exists())

    def test_employee_cannot_ask_for_all_company_leads(self):
        res = self.eve.client.patch(self.url("notification-preferences"), {"lead_email_all": True}, format="json")
        self.assertEqual(res.status_code, 403)
        res = self.ada.client.patch(self.url("notification-preferences"), {"lead_email_all": True}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["lead_email_all"])

    def test_bad_values_and_outsiders(self):
        self.assertEqual(self.eve.client.patch(self.url("notification-preferences"), {"lead_email": "yes"}, format="json").status_code, 400)
        stranger = self.signup("zed@example.com", "Zed")
        self.assertEqual(stranger.client.get(self.url("notification-preferences")).status_code, 404)
        self.assertEqual(APIClient().get(self.url("notification-preferences")).status_code, 401)


class LeadAlertTests(OpsTestCase):
    def setUp(self):
        super().setUp()
        self.eve = self.add("eve@example.com", "Eve Employee")
        self.ada = self.add("ada@example.com", "Ada Admin", role="admin")
        res = self.owner.client.post(f"{API}cards/{self.eve.card_id}/publish")
        self.code = res.data["public_code"]
        Member.objects.filter(pk=self.eve.member_id).update(share_contacts=True)  # her contacts are shared: admins may see them
        self.ada_user = User.objects.get(email="ada@example.com")
        self.card_id = self.eve.card_id

    def lead(self, name="Visitor One", **extra):
        body = {"name": name, "email": "v@example.com", "consent": True, **extra}
        res = APIClient().post(f"{API}public/cards/{self.code}/leads", body, format="json")
        self.assertEqual(res.status_code, 201, res.content)

    def ada_wants_all(self, **extra):
        self.ada.client.patch(self.url("notification-preferences"), {"lead_email_all": True, **extra}, format="json")

    def alerts_to(self, address):
        return [m for m in mail.outbox if m.to == [address] and m.extra_headers.get("List-Unsubscribe")]

    def test_holder_gets_the_detail_mail_and_can_switch_it_off(self):
        mail.outbox.clear()
        self.lead()
        self.assertEqual([m.to for m in mail.outbox], [["eve@example.com"]])
        self.eve.client.patch(self.url("notification-preferences"), {"lead_email": False}, format="json")
        mail.outbox.clear()
        self.lead("Visitor Two")
        self.assertEqual(mail.outbox, [])
        self.assertEqual(Lead.objects.filter(card_id=self.card_id).count(), 2)

    def test_admin_alert_only_when_asked_and_has_no_details(self):
        mail.outbox.clear()
        self.lead()
        self.assertEqual(self.alerts_to("ada@example.com"), [])  # not asked
        self.ada_wants_all()
        mail.outbox.clear()
        self.lead("Visitor Two", phone="+97455512345", note="Secret words")
        sent = self.alerts_to("ada@example.com")
        self.assertEqual(len(sent), 1)
        self.assertIn("Visitor Two", sent[0].body)
        self.assertIn("/app/contacts", sent[0].body)
        self.assertNotIn("+97455512345", sent[0].body)
        self.assertNotIn("Secret words", sent[0].body)
        self.assertNotIn("v@example.com", sent[0].body)
        self.assertIn("/api/v1/reports/unsubscribe?token=", sent[0].extra_headers["List-Unsubscribe"])

    def test_admin_does_not_hear_about_leads_they_may_not_see(self):
        Member.objects.filter(pk=self.eve.member_id).update(share_contacts=False)
        self.ada_wants_all()
        mail.outbox.clear()
        self.lead()
        self.assertEqual(self.alerts_to("ada@example.com"), [])

    def test_switch_off_means_no_mail(self):
        self.ada_wants_all(lead_email=False)
        mail.outbox.clear()
        self.lead()
        self.assertEqual(self.alerts_to("ada@example.com"), [])

    def test_five_minute_gap_batches_the_rest(self):
        self.ada_wants_all()
        mail.outbox.clear()
        self.lead("Visitor One")
        self.lead("Visitor Two")
        self.lead("Visitor Three")
        self.assertEqual(len(self.alerts_to("ada@example.com")), 1)
        state = LeadAlertState.objects.get(user=self.ada_user)
        self.assertEqual(state.pending, 2)
        # the gap is over: the command sends "2 new leads" and nothing more
        LeadAlertState.objects.filter(pk=state.pk).update(last_sent_at=timezone.now() - timedelta(minutes=6))
        mail.outbox.clear()
        run_command()
        batch = self.alerts_to("ada@example.com")
        self.assertEqual(len(batch), 1)
        self.assertIn("2 new leads", batch[0].subject)
        self.assertNotIn("Visitor Two", batch[0].body)
        self.assertEqual(LeadAlertState.objects.get(pk=state.pk).pending, 0)
        mail.outbox.clear()
        run_command()
        self.assertEqual(mail.outbox, [])

    def test_next_lead_after_the_gap_carries_the_waiting_ones(self):
        self.ada_wants_all()
        self.lead("Visitor One")
        self.lead("Visitor Two")
        LeadAlertState.objects.filter(user=self.ada_user).update(last_sent_at=timezone.now() - timedelta(minutes=6))
        mail.outbox.clear()
        self.lead("Visitor Three")
        sent = self.alerts_to("ada@example.com")
        self.assertEqual(len(sent), 1)
        self.assertIn("2 new leads", sent[0].subject)

    def test_arabic_alert(self):
        User.objects.filter(pk=self.ada_user.pk).update(language="ar")
        self.ada_wants_all()
        mail.outbox.clear()
        self.lead()
        sent = self.alerts_to("ada@example.com")
        self.assertEqual(len(sent), 1)
        self.assertIn("عميل محتمل", sent[0].subject)
        self.assertIn('dir="rtl"', sent[0].alternatives[0][0])
        self.assertIn("تواصل معك", sent[0].body)

    def test_a_mail_failure_never_breaks_the_lead(self):
        self.ada_wants_all()
        with mock.patch("notify.alerts.send_brand_email", side_effect=RuntimeError("smtp down")):
            self.lead()
        self.assertEqual(Lead.objects.filter(card_id=self.card_id).count(), 1)
        self.assertEqual(LeadAlertState.objects.get(user=self.ada_user).pending, 1)  # kept for the next mail
        with mock.patch("notify.alerts.send_lead_alerts", side_effect=RuntimeError("boom")):
            self.lead("Visitor Two")
        self.assertEqual(Lead.objects.filter(card_id=self.card_id).count(), 2)

    def test_unsubscribe_link_switches_the_alert_off_and_back_on(self):
        self.ada_wants_all()
        mail.outbox.clear()
        self.lead()
        header = self.alerts_to("ada@example.com")[0].extra_headers["List-Unsubscribe"].strip("<>")
        path = header.replace("https://api.test", "")
        res = APIClient().get(path)
        self.assertEqual(res.status_code, 200)
        self.assertFalse(AlertPreference.objects.get(user=self.ada_user).lead_email)
        token = path.split("token=")[1]
        res = APIClient().post("/api/v1/reports/unsubscribe", {"token": token, "resubscribe": "1"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(AlertPreference.objects.get(user=self.ada_user).lead_email)
        res = APIClient().post("/api/v1/reports/unsubscribe", {"token": token}, format="json")  # one click from a mail program
        self.assertEqual(res.content, b"ok")
        self.assertFalse(AlertPreference.objects.get(user=self.ada_user).lead_email)
        self.assertIn(b"not valid", APIClient().get("/api/v1/reports/unsubscribe?token=bad").content)


class MilestoneTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.alice = self.signup("alice@example.com")
        self.buy(self.alice)
        self.card = self.published_card(self.alice)["id"]

    def milestone_mails(self):
        return [m for m in mail.outbox if "views" in m.subject]

    def test_one_mail_per_milestone_never_repeated(self):
        add_views(self.card, 99)
        mail.outbox.clear()
        run_command()
        self.assertEqual(self.milestone_mails(), [])
        add_views(self.card, 1)
        run_command()
        mails = self.milestone_mails()
        self.assertEqual(len(mails), 1)
        self.assertIn("100", mails[0].subject)
        self.assertIn("/api/v1/reports/unsubscribe?token=", mails[0].extra_headers["List-Unsubscribe"])
        mail.outbox.clear()
        run_command()
        run_command()
        self.assertEqual(mail.outbox, [])
        add_views(self.card, 400)
        run_command()
        self.assertIn("500", self.milestone_mails()[0].subject)
        self.assertEqual(MilestoneLog.objects.filter(card_id=self.card).count(), 2)

    def test_a_jump_mails_the_highest_only_and_never_the_lower_ones_later(self):
        add_views(self.card, 600)
        mail.outbox.clear()
        run_command()
        mails = self.milestone_mails()
        self.assertEqual(len(mails), 1)
        self.assertIn("500", mails[0].subject)
        self.assertEqual(sorted(MilestoneLog.objects.filter(card_id=self.card).values_list("milestone", flat=True)), [100, 500])
        mail.outbox.clear()
        run_command()
        self.assertEqual(mail.outbox, [])

    def test_switched_off_and_baseline_and_dry_run(self):
        add_views(self.card, 150)
        mail.outbox.clear()
        run_command("--dry-run")
        self.assertEqual(mail.outbox, [])
        self.assertEqual(MilestoneLog.objects.count(), 0)
        run_command("--baseline")
        self.assertEqual(mail.outbox, [])
        self.assertEqual(MilestoneLog.objects.count(), 1)
        add_views(self.card, 400)
        user = User.objects.get(email="alice@example.com")
        AlertPreference.objects.create(user=user, workspace_id=self.alice.ws, milestone_email=False)
        run_command()
        self.assertEqual(mail.outbox, [])
        self.assertTrue(MilestoneLog.objects.filter(card_id=self.card, milestone=500).exists())  # logged, so not mailed late

    def test_arabic_milestone_mail(self):
        User.objects.filter(email="alice@example.com").update(language="ar")
        add_views(self.card, 100)
        mail.outbox.clear()
        run_command()
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("مشاهدة", mail.outbox[0].subject)

    def test_spike_rule(self):
        now = timezone.now()
        yesterday = now - timedelta(days=1)
        user = User.objects.get(email="alice@example.com")
        # off by default
        add_views(self.card, 30, yesterday)
        mail.outbox.clear()
        run_command()
        self.assertEqual([m for m in mail.outbox if "busy day" in m.subject], [])
        SpikeLog.objects.all().delete()
        AlertPreference.objects.create(user=user, workspace_id=self.alice.ws, spike_email=True, milestone_email=False)
        run_command()
        self.assertEqual(len([m for m in mail.outbox if "busy day" in m.subject]), 1)
        mail.outbox.clear()
        run_command()  # at most one per card per day
        self.assertEqual(mail.outbox, [])

    def test_spike_needs_20_views_and_three_times_the_average(self):
        now = timezone.now()
        user = User.objects.get(email="alice@example.com")
        AlertPreference.objects.create(user=user, workspace_id=self.alice.ws, spike_email=True, milestone_email=False)
        add_views(self.card, 19, now - timedelta(days=1))
        mail.outbox.clear()
        run_command()
        self.assertEqual(mail.outbox, [])
        # a busy card: 14 days at 10 views a day, then 29 (under 3 x 10)
        for d in range(2, 16):
            add_views(self.card, 10, now - timedelta(days=d))
        add_views(self.card, 10, now - timedelta(days=1))  # 29 yesterday
        run_command()
        self.assertEqual(mail.outbox, [])
        add_views(self.card, 5, now - timedelta(days=1))  # 34 yesterday, still under 3 x average (30)... average is 10 so 34 passes
        run_command()
        self.assertEqual(len(mail.outbox), 1)

    def test_pure_helpers(self):
        self.assertTrue(alerts.is_spike(20, 0))
        self.assertFalse(alerts.is_spike(19, 0))
        self.assertTrue(alerts.is_spike(30, 140))
        self.assertFalse(alerts.is_spike(29, 140))
        self.assertEqual(alerts.milestones_reached(999), [100, 500])
        self.assertEqual(alerts.milestones_reached(10000), [100, 500, 1000, 5000, 10000])
