"""Event upgrades: automatic reminders, agenda and calendar file, live polls and questions."""
import time
from datetime import timedelta

from django.core import mail
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from events import reminders, services
from events.models import Event, EventRegistration, Poll, Question

from .base import API, BIG_RATES
from .test_events import EventsBase


def opened():
    return int((time.time() - 30) * 1000)


class ReminderTests(EventsBase):
    def setUp(self):
        super().setUp()
        self.eid = self.create().data["id"]
        self.event = Event.objects.get(pk=self.eid)
        self.old = timezone.now() - timedelta(days=3)
        self.row = self.make("bob@x.test", "Bob")

    def make(self, email, name, **extra):
        row = EventRegistration.objects.create(event=self.event, name=name, email=email, checkin_code=services.new_code(), **extra)
        EventRegistration.objects.filter(pk=row.pk).update(created_at=self.old)
        return row

    def start_in(self, delta):
        Event.objects.filter(pk=self.eid).update(starts_at=timezone.now() + delta, ends_at=timezone.now() + delta + timedelta(hours=3))
        self.event.refresh_from_db()

    def reminder_mails(self):
        return [m for m in mail.outbox if "Bob" not in m.subject and ("Tomorrow" in m.subject or "Starting in 1 hour" in m.subject or "غدًا" in m.subject or "تبدأ" in m.subject)]

    def test_24_hour_window_and_idempotent(self):
        self.start_in(timedelta(hours=23))
        mail.outbox = []
        self.assertEqual(reminders.send_due(), {"24": 1, "1": 0})
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 0})
        sent = self.reminder_mails()
        self.assertEqual(len(sent), 1)
        self.assertIn("Tomorrow: Meetup", sent[0].subject)
        self.assertIn("Asia/Qatar", sent[0].body)
        self.assertIn(self.row.checkin_code, sent[0].body)
        self.assertIn(f"/e/{self.eid}", sent[0].body)
        self.assertIn("List-Unsubscribe", sent[0].extra_headers)
        self.row.refresh_from_db()
        self.assertIsNotNone(self.row.reminder_24_sent_at)
        self.assertIsNone(self.row.reminder_1_sent_at)

    def test_one_hour_window_and_outside_windows(self):
        mail.outbox = []
        self.start_in(timedelta(hours=10))
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 0})
        self.start_in(timedelta(hours=26))
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 0})
        self.start_in(timedelta(minutes=50))
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 1})
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 0})
        self.assertIn("Starting in 1 hour", self.reminder_mails()[0].subject)

    def test_late_registration_skips_the_24_hour_one(self):
        EventRegistration.objects.filter(pk=self.row.pk).update(created_at=timezone.now())
        self.start_in(timedelta(hours=23))
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 0})

    def test_skips_checked_in_unsubscribed_ended_switched_off_and_deleted(self):
        self.make("in@x.test", "In", checked_in_at=timezone.now())
        self.make("out@x.test", "Out", mail_optout=True)
        self.start_in(timedelta(minutes=30))
        mail.outbox = []
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 1})
        self.assertEqual([m.to[0] for m in self.reminder_mails()], ["bob@x.test"])
        # a started event, an event with reminders off
        EventRegistration.objects.update(reminder_1_sent_at=None)
        Event.objects.filter(pk=self.eid).update(reminders_enabled=False)
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 0})
        Event.objects.filter(pk=self.eid).update(reminders_enabled=True, starts_at=timezone.now() - timedelta(minutes=5))
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 0})
        Event.objects.filter(pk=self.eid).delete()
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 0})

    def test_arabic_text_gives_arabic_mail(self):
        self.make("ar@x.test", "سارة")
        self.start_in(timedelta(minutes=30))
        mail.outbox = []
        reminders.send_due()
        by = {m.to[0]: m for m in mail.outbox}
        self.assertIn("تبدأ بعد ساعة", by["ar@x.test"].subject)
        self.assertIn('dir="rtl"', by["ar@x.test"].alternatives[0][0])
        self.assertIn("Starting in 1 hour", by["bob@x.test"].subject)

    def test_command_and_owner_switch_through_api(self):
        res = self.alice.client.patch(f"{API}workspaces/{self.alice.ws}/events/{self.eid}", {"reminders_enabled": False}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(res.data["reminders_enabled"])
        self.assertEqual(self.alice.client.patch(f"{API}workspaces/{self.alice.ws}/events/{self.eid}", {"reminders_enabled": "no"}, format="json").status_code, 400)
        self.alice.client.patch(f"{API}workspaces/{self.alice.ws}/events/{self.eid}", {"reminders_enabled": True}, format="json")
        self.start_in(timedelta(minutes=30))
        mail.outbox = []
        call_command("send_event_reminders")
        call_command("send_event_reminders")
        self.assertEqual(len(self.reminder_mails()), 1)

    def test_unsubscribe_link_stops_reminders(self):
        APIClient().get(services.unsubscribe_url(self.row.pk).replace("http://localhost:8100", ""))
        self.start_in(timedelta(minutes=30))
        self.assertEqual(reminders.send_due(), {"24": 0, "1": 0})


class AgendaTests(EventsBase):
    def setUp(self):
        super().setUp()
        self.start = timezone.now() + timedelta(days=5)
        self.eid = self.create(starts_at=self.start.isoformat(), ends_at=(self.start + timedelta(hours=8)).isoformat(),
                               location="Hotel, Hall", city="Doha").data["id"]
        self.url = f"{API}workspaces/{self.alice.ws}/events/{self.eid}/sessions"

    def session(self, **extra):
        payload = {"title": "Keynote", "starts_at": (self.start + timedelta(hours=1)).isoformat(),
                   "ends_at": (self.start + timedelta(hours=2)).isoformat(), **extra}
        return self.alice.client.post(self.url, payload, format="json")

    def test_crud_and_validation(self):
        res = self.session(speaker="Dana", room="Hall A", description="Opening")
        self.assertEqual(res.status_code, 201, res.content)
        sid = res.data["id"]
        res = self.alice.client.patch(f"{self.url}/{sid}", {"title": "Opening keynote", "sort_order": 2}, format="json")
        self.assertEqual((res.status_code, res.data["title"], res.data["sort_order"]), (200, "Opening keynote", 2))
        self.assertEqual(len(self.alice.client.get(self.url).data["results"]), 1)
        self.assertEqual(self.session(title="").status_code, 400)
        self.assertEqual(self.session(ends_at=(self.start + timedelta(hours=1)).isoformat()).status_code, 400)  # ends when it starts
        self.assertEqual(self.session(starts_at=(self.start - timedelta(hours=1)).isoformat()).status_code, 400)  # before the event
        self.assertEqual(self.session(ends_at=(self.start + timedelta(hours=9)).isoformat()).status_code, 400)  # after the event
        self.assertEqual(self.alice.client.patch(f"{self.url}/{sid}", {"ends_at": (self.start + timedelta(minutes=30)).isoformat()}, format="json").status_code, 400)
        self.assertEqual(self.alice.client.delete(f"{self.url}/{sid}").status_code, 204)
        self.assertEqual(self.alice.client.get(self.url).data["results"], [])

    def test_at_most_60(self):
        for _ in range(60):
            self.assertEqual(self.session().status_code, 201)
        self.assertEqual(self.session().status_code, 403)

    def test_workspace_isolation(self):
        sid = self.session().data["id"]
        bob = self.signup("bob@x.test", "Bob")
        self.buy(bob, "personal")
        self.assertEqual(bob.client.get(f"{API}workspaces/{bob.ws}/events/{self.eid}/sessions").status_code, 404)
        self.assertEqual(bob.client.patch(f"{API}workspaces/{bob.ws}/events/{self.eid}/sessions/{sid}", {"title": "x"}, format="json").status_code, 404)
        self.assertEqual(bob.client.get(self.url).status_code, 404)

    def test_ics_has_event_and_sessions_escaped(self):
        self.session(title="Talk; with, commas", description="Line one\nLine two", speaker="Dana")
        res = APIClient().get(f"{API}public/events/{self.eid}/calendar.ics")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res["Content-Type"].startswith("text/calendar"))
        text = res.content.decode("utf-8")
        self.assertTrue(text.startswith("BEGIN:VCALENDAR\r\n"))
        self.assertTrue(text.endswith("END:VCALENDAR\r\n"))
        self.assertEqual(text.count("BEGIN:VEVENT"), 2)
        self.assertIn(f"DTSTART:{self.start.strftime('%Y%m%dT%H%M%SZ')}", text)
        self.assertIn("SUMMARY:Meetup: Talk\\; with\\, commas", text)
        self.assertIn("Line one\\nLine two", text)
        self.assertIn("LOCATION:Hotel\\, Hall\\, Doha", text)
        self.assertNotIn("VTIMEZONE", text)
        for line in text.split("\r\n"):
            self.assertLessEqual(len(line.encode("utf-8")), 75)

    def test_ics_private_event_is_404_and_public_agenda(self):
        self.session()
        self.assertEqual(len(APIClient().get(f"{API}public/events/{self.eid}/agenda").data["results"]), 1)
        self.alice.client.patch(f"{API}workspaces/{self.alice.ws}/events/{self.eid}", {"public": False}, format="json")
        self.assertEqual(APIClient().get(f"{API}public/events/{self.eid}/calendar.ics").status_code, 404)
        self.assertEqual(APIClient().get(f"{API}public/events/{self.eid}/agenda").status_code, 404)


@override_settings(LEAD_MIN_FILL_SECONDS=3)
class LiveTests(EventsBase):
    def setUp(self):
        super().setUp()
        self.eid = self.create().data["id"]
        Event.objects.filter(pk=self.eid).update(starts_at=timezone.now() - timedelta(minutes=10), ends_at=timezone.now() + timedelta(hours=2))
        self.code = self.register_live("bob@x.test")
        self.other = self.register_live("cat@x.test")
        self.base = f"{API}workspaces/{self.alice.ws}/events/{self.eid}"
        self.pub = f"{API}public/events/{self.eid}/live"

    def register_live(self, email):
        row = EventRegistration.objects.create(event_id=self.eid, name=email.split("@")[0], email=email, checkin_code=services.new_code())
        return row.checkin_code

    def poll(self, status="open", **extra):
        res = self.alice.client.post(f"{self.base}/polls", {"question": "Best day?", "options": ["Mon", "Tue", "Wed"], **extra}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        if status != "draft":
            res = self.alice.client.patch(f"{self.base}/polls/{res.data['id']}", {"status": status}, format="json")
        return res.data

    def state(self, code=None):
        return APIClient().post(self.pub, {"code": code or self.code}, format="json")

    def ask(self, text="Why?", code=None, **extra):
        return APIClient().post(f"{self.pub}/questions", {"code": code or self.code, "text": text, "opened_at": opened(), **extra}, format="json")

    def test_poll_validation_and_draft_hidden(self):
        bad = self.alice.client.post(f"{self.base}/polls", {"question": "x", "options": ["only one"]}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(self.alice.client.post(f"{self.base}/polls", {"question": "x", "options": ["a", "A"]}, format="json").status_code, 400)
        self.poll("draft")
        self.assertEqual(self.state().data["polls"], [])

    def test_one_vote_and_results_after_voting(self):
        poll = self.poll()
        listed = self.state().data["polls"][0]
        self.assertNotIn("counts", listed)
        url = f"{self.pub}/polls/{poll['id']}/vote"
        res = APIClient().post(url, {"code": self.code, "option": 1}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual((res.data["counts"], res.data["my_vote"]), ([0, 1, 0], 1))
        self.assertEqual(APIClient().post(url, {"code": self.code, "option": 2}, format="json").status_code, 400)
        self.assertEqual(APIClient().post(url, {"code": self.other, "option": 9}, format="json").status_code, 400)
        APIClient().post(url, {"code": self.other, "option": 1}, format="json")
        owner = self.alice.client.get(f"{self.base}/live").data["polls"][0]
        self.assertEqual((owner["counts"], owner["total"]), ([0, 2, 0], 2))
        self.alice.client.patch(f"{self.base}/polls/{poll['id']}", {"status": "closed"}, format="json")
        self.assertEqual(APIClient().post(url, {"code": self.code, "option": 0}, format="json").status_code, 400)
        third = self.register_live("dan@x.test")
        self.assertEqual(self.state(third).data["polls"][0]["total"], 2)  # closed polls show results to everyone

    def test_poll_options_locked_after_opening(self):
        poll = self.poll()
        res = self.alice.client.patch(f"{self.base}/polls/{poll['id']}", {"options": ["a", "b"]}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_questions_limits_votes_hidden_and_answered(self):
        for n in range(3):
            self.assertEqual(self.ask(f"Q{n}").status_code, 201)
        self.assertEqual(self.ask("one more").status_code, 400)
        self.assertEqual(self.ask("x" * 301, code=self.other).status_code, 400)
        self.assertEqual(self.ask("", code=self.other).status_code, 400)
        qs = self.state(self.other).data["questions"]
        self.assertEqual(len(qs), 3)
        qid = qs[2]["id"]
        up = APIClient().post(f"{self.pub}/questions/{qid}/upvote", {"code": self.other}, format="json")
        self.assertEqual((up.status_code, up.data["upvotes"], up.data["voted"]), (200, 1, True))
        again = APIClient().post(f"{self.pub}/questions/{qid}/upvote", {"code": self.other}, format="json")
        self.assertEqual(again.data["upvotes"], 1)
        own = APIClient().post(f"{self.pub}/questions/{qid}/upvote", {"code": self.code}, format="json")
        self.assertEqual(own.status_code, 400)
        self.assertEqual(self.state().data["questions"][0]["id"], qid)  # most upvoted first
        self.alice.client.patch(f"{self.base}/questions/{qid}", {"status": "answered"}, format="json")
        self.assertEqual(self.state().data["questions"][0]["status"], "answered")
        self.alice.client.patch(f"{self.base}/questions/{qid}", {"status": "hidden"}, format="json")
        self.assertNotIn(qid, [q["id"] for q in self.state().data["questions"]])
        self.assertIn(qid, [q["id"] for q in self.alice.client.get(f"{self.base}/live").data["questions"]])
        self.assertEqual(APIClient().post(f"{self.pub}/questions/{qid}/upvote", {"code": self.other}, format="json").status_code, 404)
        self.assertEqual(self.alice.client.patch(f"{self.base}/questions/{qid}", {"status": "zzz"}, format="json").status_code, 400)

    def test_honeypot_and_too_fast(self):
        res = self.ask("spam", website_url="http://spam.test")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(Question.objects.count(), 0)
        fast = APIClient().post(f"{self.pub}/questions", {"code": self.code, "text": "hi", "opened_at": int(time.time() * 1000)}, format="json")
        self.assertEqual(fast.status_code, 400)
        self.assertEqual(fast.data["error"]["code"], "too_fast")

    def test_code_failures_answer_the_same(self):
        self.assertEqual(self.state("NOPE1234").status_code, 404)
        self.assertEqual(self.state(" ").status_code, 404)
        other_event = Event.objects.create(workspace_id=self.alice.ws, title="Other", starts_at=timezone.now(), public=True)
        stranger = EventRegistration.objects.create(event=other_event, name="S", email="s@x.test", checkin_code="ZZZZ2222").checkin_code
        self.assertEqual(self.state(stranger).status_code, 404)
        self.assertEqual(self.ask(code="NOPE1234").status_code, 404)
        self.assertEqual(APIClient().post(f"{self.pub}/polls/{self.poll()['id']}/vote", {"code": "NOPE1234", "option": 0}, format="json").status_code, 404)

    def test_live_window(self):
        for starts, ends, ok in (
            (timedelta(minutes=50), timedelta(hours=3), True),      # starts within the hour
            (timedelta(hours=2), timedelta(hours=4), False),         # not yet
            (-timedelta(hours=9), -timedelta(hours=7), False),       # ended more than 6 hours ago
            (-timedelta(hours=9), -timedelta(hours=5), True),        # ended 5 hours ago
        ):
            now = timezone.now()
            Event.objects.filter(pk=self.eid).update(starts_at=now + starts, ends_at=now + ends)
            res = self.state()
            self.assertEqual(res.status_code, 200 if ok else 403, (starts, ends, res.content))
        self.assertEqual(self.ask().status_code, 201)

    def test_private_event_is_not_reachable_publicly(self):
        Event.objects.filter(pk=self.eid).update(public=False)
        self.assertEqual(self.state().status_code, 404)

    def test_workspace_isolation_for_owner_routes(self):
        poll = self.poll()
        self.ask()
        qid = Question.objects.first().pk
        bob = self.signup("bob2@x.test", "Bob")
        self.buy(bob, "personal")
        mine = f"{API}workspaces/{bob.ws}/events/{self.eid}"
        for method, url in (("get", f"{mine}/live"), ("get", f"{mine}/sessions")):
            self.assertEqual(getattr(bob.client, method)(url).status_code, 404, url)
        self.assertEqual(bob.client.patch(f"{mine}/polls/{poll['id']}", {"status": "closed"}, format="json").status_code, 404)
        self.assertEqual(bob.client.patch(f"{mine}/questions/{qid}", {"status": "hidden"}, format="json").status_code, 404)
        self.assertEqual(bob.client.delete(f"{mine}/polls/{poll['id']}").status_code, 404)
        self.assertEqual(Poll.objects.count(), 1)

    def test_throttles_use_their_own_scopes(self):
        with override_settings(ILAF_THROTTLE_RATES={**BIG_RATES, "public_live": "2/min", "public_live_write": "2/min"}):
            from django.core.cache import cache
            cache.clear()
            codes = [self.state().status_code for _ in range(3)]
            self.assertEqual(codes, [200, 200, 429])
            cache.clear()
