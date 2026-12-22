"""Events: owner API (manager only, plan limits), public list and detail, registration (consent, honeypot, capacity, idempotent), leads."""
from datetime import timedelta
from unittest import mock

from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from events import services
from events.models import Event, EventRegistration
from leads.models import Lead

from .base import API, ApiTestCase, body


def when(days):
    return (timezone.now() + timedelta(days=days)).isoformat()


class EventsBase(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.alice = self.signup("alice@x.test", "Alice")
        self.buy(self.alice, "personal")  # events are part of the paid plans, not of the free week
        self.card = self.published_card(self.alice, name="Alice")
        self.anon = APIClient()

    def create(self, person=None, ws=None, **extra):
        person = person or self.alice
        payload = {"title": "Meetup", "starts_at": when(5), **extra}
        return person.client.post(f"{API}workspaces/{ws or person.ws}/events", payload, format="json")

    def register(self, event_id, **extra):
        payload = {"name": "Bob", "email": "bob@x.test", "consent": True, **extra}
        return self.anon.post(f"{API}public/events/{event_id}/register", payload, format="json")


class OwnerApiTests(EventsBase):
    def test_create_list_update_delete(self):
        res = self.create(description="Hello", location="Hotel", city="Doha", country="qa", capacity=50)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["country"], "QA")
        eid = res.data["id"]
        res = self.alice.client.get(f"{API}workspaces/{self.alice.ws}/events")
        self.assertEqual([e["id"] for e in res.data["results"]], [eid])
        self.assertEqual(res.data["limit"], 1)
        res = self.alice.client.patch(f"{API}workspaces/{self.alice.ws}/events/{eid}", {"title": "Renamed", "public": False}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["title"], res.data["public"]), ("Renamed", False))
        self.assertEqual(self.alice.client.delete(f"{API}workspaces/{self.alice.ws}/events/{eid}").status_code, 204)
        self.assertFalse(Event.objects.exists())

    def test_validation(self):
        self.assertEqual(self.create(title="").status_code, 400)
        self.assertEqual(self.create(starts_at="not a date").status_code, 400)
        self.assertEqual(self.create(ends_at=when(1)).status_code, 400)  # ends before it starts (starts in 5 days)
        self.assertEqual(self.create(capacity=0).status_code, 400)
        self.assertEqual(self.create(country="QAT").status_code, 400)
        self.assertEqual(self.alice.client.get(f"{API}workspaces/{self.alice.ws}/events?when=zzz").status_code, 400)

    def test_timezone_default_validation_and_json(self):
        res = self.create()
        self.assertEqual(res.data["timezone"], "Asia/Qatar")
        eid = res.data["id"]
        url = f"{API}workspaces/{self.alice.ws}/events/{eid}"
        res = self.alice.client.patch(url, {"timezone": "Europe/London"}, format="json")
        self.assertEqual((res.status_code, res.data["timezone"]), (200, "Europe/London"))
        for bad in ("Mars/Base", "../etc/passwd", "/UTC", "x" * 80, 5):
            self.assertEqual(self.alice.client.patch(url, {"timezone": bad}, format="json").status_code, 400, bad)
        self.assertEqual(self.anon.get(f"{API}public/events/{eid}").data["timezone"], "Europe/London")
        self.assertTrue(services.valid_timezone("UTC") and not services.valid_timezone(""))

    def test_personal_plan_allows_one_upcoming_event(self):
        self.assertEqual(self.create().status_code, 201)
        res = self.create(title="Second")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data["error"]["code"], "plan_limit")
        # a past event does not count
        self.assertEqual(self.create(title="Old", starts_at=when(-10)).status_code, 201)

    def test_limits_live_in_one_constant(self):
        self.assertEqual(services.UPCOMING_LIMITS, {"personal": 1, "company": 20})

    def test_moving_a_past_event_to_the_future_checks_the_limit(self):
        self.create()
        old = self.create(title="Old", starts_at=when(-10)).data["id"]
        res = self.alice.client.patch(f"{API}workspaces/{self.alice.ws}/events/{old}", {"starts_at": when(3)}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_company_allows_twenty(self):
        owner = self.signup("boss@x.test", "Boss")
        ws = self.company(owner)
        for i in range(20):
            self.assertEqual(self.create(owner, ws, title=f"E{i}").status_code, 201)
        self.assertEqual(self.create(owner, ws, title="E21").status_code, 403)

    def test_employees_and_outsiders_cannot_manage(self):
        owner = self.signup("boss@x.test", "Boss")
        ws = self.company(owner)
        emp = self.join(self.invite(owner, ws, "emp@x.test"))
        self.assertEqual(self.create(emp, ws).status_code, 403)
        event_id = self.create(owner, ws).data["id"]
        self.assertEqual(emp.client.get(f"{API}workspaces/{ws}/events").status_code, 403)
        self.assertEqual(emp.client.get(f"{API}workspaces/{ws}/events/{event_id}/registrations").status_code, 403)
        # someone from outside the company gets 404
        self.assertEqual(self.alice.client.get(f"{API}workspaces/{ws}/events").status_code, 404)
        self.assertEqual(self.alice.client.delete(f"{API}workspaces/{ws}/events/{event_id}").status_code, 404)
        self.assertEqual(APIClient().get(f"{API}workspaces/{ws}/events").status_code, 401)

    def test_another_workspace_event_is_not_reachable(self):
        eid = self.create().data["id"]
        bob = self.signup("bob2@x.test", "Bob")
        self.assertEqual(bob.client.get(f"{API}workspaces/{bob.ws}/events/{eid}").status_code, 404)


class PublicTests(EventsBase):
    def test_public_list_by_card_and_workspace_shows_only_upcoming_public(self):
        pub = self.create(title="Open").data["id"]
        Event.objects.create(workspace_id=self.alice.ws, title="Private", starts_at=timezone.now() + timedelta(days=2), public=False)
        Event.objects.create(workspace_id=self.alice.ws, title="Old", starts_at=timezone.now() - timedelta(days=2))
        res = self.anon.get(f"{API}public/cards/{self.card['public_code']}/upcoming-events")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual([e["id"] for e in res.data["results"]], [pub])
        res = self.anon.get(f"{API}public/workspaces/{self.alice.ws}/events")
        self.assertEqual([e["id"] for e in res.data["results"]], [pub])
        self.assertNotIn("registration_count", res.data["results"][0])

    def test_public_detail_hides_private_events(self):
        eid = self.create(capacity=3).data["id"]
        private = Event.objects.create(workspace_id=self.alice.ws, title="Private", starts_at=timezone.now() + timedelta(days=2), public=False)
        self.assertEqual(self.anon.get(f"{API}public/events/{private.id}").status_code, 404)
        self.assertEqual(self.register(private.id).status_code, 404)
        res = self.anon.get(f"{API}public/events/{eid}")
        self.assertEqual((res.status_code, res.data["spots_left"], res.data["upcoming"]), (200, 3, True))

    def test_register_creates_registration_and_event_lead(self):
        eid = self.create(title="Launch party").data["id"]
        res = self.register(eid, phone="123", company="Acme", note="hi", card=self.card["public_code"])
        self.assertEqual(res.status_code, 201, res.content)
        row = EventRegistration.objects.get()
        self.assertIsNotNone(row.consented_at)
        lead = Lead.objects.get()
        self.assertEqual((lead.source, lead.event_name, lead.email, str(lead.workspace_id)), ("event", "Launch party", "bob@x.test", self.alice.ws))
        self.assertEqual(str(lead.card_id), self.card["id"])
        self.assertEqual(row.lead_id, lead.id)

    def test_consent_is_required(self):
        eid = self.create().data["id"]
        res = self.register(eid, consent=False)
        self.assertEqual(res.status_code, 400)
        self.assertFalse(EventRegistration.objects.exists())
        self.assertEqual(self.register(eid, name="").status_code, 400)
        self.assertEqual(self.register(eid, email="nope").status_code, 400)

    def test_honeypot_stores_nothing(self):
        eid = self.create().data["id"]
        res = self.register(eid, website_url="http://spam.test")
        self.assertEqual(res.status_code, 201)
        self.assertFalse(EventRegistration.objects.exists())
        self.assertFalse(Lead.objects.exists())

    def test_same_email_is_idempotent(self):
        eid = self.create().data["id"]
        first = self.register(eid)
        second = self.register(eid, email="BOB@x.test", name="Bobby")
        self.assertEqual((first.status_code, second.status_code), (201, 200))
        self.assertEqual(first.data["id"], second.data["id"])
        self.assertEqual((EventRegistration.objects.count(), Lead.objects.count()), (1, 1))

    def test_capacity_is_respected(self):
        eid = self.create(capacity=2).data["id"]
        self.assertEqual(self.register(eid, email="a@x.test").status_code, 201)
        self.assertEqual(self.register(eid, email="b@x.test").status_code, 201)
        res = self.register(eid, email="c@x.test")
        self.assertEqual(res.status_code, 400)
        self.assertIn("event", res.data["error"]["fields"])
        # a person who is already in still gets their answer when the event is full
        self.assertEqual(self.register(eid, email="a@x.test").status_code, 200)
        self.assertEqual(EventRegistration.objects.count(), 2)
        self.assertEqual(self.anon.get(f"{API}public/events/{eid}").data["spots_left"], 0)

    def test_cannot_lower_capacity_below_registrations(self):
        eid = self.create(capacity=5).data["id"]
        self.register(eid, email="a@x.test")
        self.register(eid, email="b@x.test")
        url = f"{API}workspaces/{self.alice.ws}/events/{eid}"
        self.assertEqual(self.alice.client.patch(url, {"capacity": 1}, format="json").status_code, 400)
        self.assertEqual(self.alice.client.patch(url, {"capacity": 2}, format="json").status_code, 200)

    def test_past_event_takes_no_registration(self):
        old = Event.objects.create(workspace_id=self.alice.ws, title="Old", starts_at=timezone.now() - timedelta(days=2))
        self.assertEqual(self.register(old.id).status_code, 404)

    def test_card_key_from_another_workspace_is_ignored(self):
        other = self.signup("zed@x.test", "Zed")
        other_card = self.published_card(other, name="Zed")
        eid = self.create().data["id"]
        self.assertEqual(self.register(eid, card=other_card["public_code"]).status_code, 201)
        self.assertIsNone(Lead.objects.get().card_id)


class RegistrationListTests(EventsBase):
    def test_owner_reads_registrations_and_csv(self):
        eid = self.create().data["id"]
        self.register(eid, name="=Evil", email="a@x.test")
        self.register(eid, email="b@x.test")
        res = self.alice.client.get(f"{API}workspaces/{self.alice.ws}/events/{eid}/registrations")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data["results"]), 2)
        self.assertEqual(res.data["event"]["registration_count"], 2)
        res = self.alice.client.get(f"{API}workspaces/{self.alice.ws}/events/{eid}/registrations/export")
        self.assertEqual(res.status_code, 200)
        text = body(res).decode("utf-8-sig")
        self.assertTrue(text.startswith("registered_at,name,email"))
        self.assertIn("'=Evil", text)
        self.assertEqual(len(text.strip().splitlines()), 3)


class CheckInTests(EventsBase):
    def setUp(self):
        super().setUp()
        self.eid = self.create().data["id"]
        self.url = f"{API}workspaces/{self.alice.ws}/events/{self.eid}/check-in"

    def test_register_returns_a_code_and_owner_sees_it(self):
        res = self.register(self.eid)
        self.assertEqual(res.status_code, 201)
        code = res.data["checkin_code"]
        self.assertEqual(len(code), 8)
        self.assertNotIn("checkin_code", self.register(self.eid).data)  # a repeat gets no code
        rows = self.alice.client.get(f"{API}workspaces/{self.alice.ws}/events/{self.eid}/registrations").data["results"]
        self.assertEqual(rows[0]["checkin_code"], code)
        self.assertIsNone(rows[0]["checked_in_at"])

    def test_check_in_is_idempotent_and_can_be_undone(self):
        code = self.register(self.eid).data["checkin_code"]
        res = self.alice.client.post(self.url, {"code": code.lower()[:4] + " " + code.lower()[4:]}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(res.data["already_checked_in"])
        first = res.data["registration"]["checked_in_at"]
        self.assertEqual(res.data["checked_in_count"], 1)
        res = self.alice.client.post(self.url, {"code": code}, format="json")
        self.assertTrue(res.data["already_checked_in"])
        self.assertEqual(res.data["registration"]["checked_in_at"], first)
        res = self.alice.client.patch(self.url, {"code": code}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(res.data["registration"]["checked_in_at"])
        self.assertEqual(res.data["checked_in_count"], 0)
        detail = self.alice.client.get(f"{API}workspaces/{self.alice.ws}/events/{self.eid}").data
        self.assertEqual(detail["checked_in_count"], 0)

    def test_unknown_and_foreign_codes(self):
        self.assertEqual(self.alice.client.post(self.url, {"code": "ZZZZZZZZ"}, format="json").status_code, 404)
        self.assertEqual(self.alice.client.post(self.url, {"code": ""}, format="json").status_code, 400)
        second = Event.objects.create(workspace_id=self.alice.ws, title="Past", starts_at=timezone.now() - timedelta(days=3))
        row = EventRegistration.objects.create(event=second, name="X", email="x@x.test", checkin_code="ABCDEFGH")
        res = self.alice.client.post(self.url, {"code": row.checkin_code}, format="json")
        self.assertEqual(res.status_code, 404)
        self.assertIn("different event", res.data["error"]["message"])

    def test_outsider_cannot_check_in(self):
        bob = self.signup("bob@x.test", "Bob")
        self.assertEqual(bob.client.post(self.url, {"code": "ABCDEFGH"}, format="json").status_code, 404)

    def test_csv_has_checkin_columns(self):
        code = self.register(self.eid).data["checkin_code"]
        self.alice.client.post(self.url, {"code": code}, format="json")
        text = body(self.alice.client.get(f"{API}workspaces/{self.alice.ws}/events/{self.eid}/registrations/export")).decode("utf-8-sig")
        self.assertIn("checkin_code,checked_in_at", text.splitlines()[0])
        self.assertIn(code, text)


class FollowUpTests(EventsBase):
    def setUp(self):
        super().setUp()
        self.eid = self.create().data["id"]
        self.url = f"{API}workspaces/{self.alice.ws}/events/{self.eid}/follow-up"
        self.a = self.register(self.eid, email="a@x.test").data["checkin_code"]
        self.register(self.eid, email="b@x.test")
        self.payload = {"subject": "Thanks", "message": "Thank you for coming.\nSee you soon.", "only_checked_in": False}

    def recipients(self):
        return sorted(m.to[0] for m in mail.outbox if m.subject == "Thanks")

    def test_sends_to_everyone_with_unsubscribe_note(self):
        mail.outbox = []
        res = self.alice.client.post(self.url, self.payload, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["queued"], 2)
        self.assertEqual(self.recipients(), ["a@x.test", "b@x.test"])
        message = [m for m in mail.outbox if m.subject == "Thanks"][0]
        self.assertIn("Unsubscribe", message.body)
        self.assertIn("List-Unsubscribe", message.extra_headers)
        event = Event.objects.get(pk=self.eid)
        self.assertEqual(event.follow_up_count, 2)
        self.assertIsNotNone(event.follow_up_sent_at)

    def test_only_checked_in(self):
        self.alice.client.post(f"{API}workspaces/{self.alice.ws}/events/{self.eid}/check-in", {"code": self.a}, format="json")
        mail.outbox = []
        res = self.alice.client.post(self.url, {**self.payload, "only_checked_in": True}, format="json")
        self.assertEqual(res.data["queued"], 1)
        self.assertEqual(self.recipients(), ["a@x.test"])

    def test_nobody_checked_in_is_an_error_and_does_not_use_the_day(self):
        res = self.alice.client.post(self.url, {**self.payload, "only_checked_in": True}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.alice.client.post(self.url, self.payload, format="json").status_code, 200)

    def test_once_per_24_hours(self):
        self.assertEqual(self.alice.client.post(self.url, self.payload, format="json").status_code, 200)
        res = self.alice.client.post(self.url, self.payload, format="json")
        self.assertEqual(res.status_code, 429)
        Event.objects.filter(pk=self.eid).update(follow_up_sent_at=timezone.now() - timedelta(hours=25))
        self.assertEqual(self.alice.client.post(self.url, self.payload, format="json").status_code, 200)

    def test_validation_and_limit(self):
        self.assertEqual(self.alice.client.post(self.url, {"subject": "", "message": "x"}, format="json").status_code, 400)
        self.assertEqual(self.alice.client.post(self.url, {"subject": "x", "message": ""}, format="json").status_code, 400)
        with mock.patch.object(services, "FOLLOW_UP_MAX", 1):
            res = self.alice.client.post(self.url, self.payload, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIsNone(Event.objects.get(pk=self.eid).follow_up_sent_at)

    def test_unsubscribed_people_are_skipped_and_arabic_is_rtl(self):
        row = EventRegistration.objects.get(email="b@x.test")
        res = APIClient().get(services.unsubscribe_url(row.pk).replace("http://localhost:8100", ""))
        self.assertEqual(res.status_code, 200)
        self.assertTrue(EventRegistration.objects.get(pk=row.pk).mail_optout)
        mail.outbox = []
        self.alice.client.post(self.url, {"subject": "شكرا", "message": "شكرا لحضوركم"}, format="json")
        sent = [m for m in mail.outbox if m.subject == "شكرا"]
        self.assertEqual([m.to[0] for m in sent], ["a@x.test"])
        self.assertIn('dir="rtl"', sent[0].alternatives[0][0])
        self.assertEqual(APIClient().get(f"{API}public/events/unsubscribe?token=bad").status_code, 200)

    def test_employee_cannot_send(self):
        bob = self.signup("bob@x.test", "Bob")
        self.assertEqual(bob.client.post(self.url, self.payload, format="json").status_code, 404)


class OrganiserAndDirectoryTests(EventsBase):
    def make(self, **extra):
        return self.create(title="Fair", **extra).data["id"]

    def url(self, eid, tail=""):
        return f"{API}workspaces/{self.alice.ws}/events/{eid}{tail}"

    def test_directory_is_off_by_default_and_opt_in_is_dropped_when_off(self):
        eid = self.make()
        self.assertFalse(Event.objects.get(pk=eid).directory_enabled)
        res = self.register(eid, directory_opt_in=True)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertFalse(EventRegistration.objects.get().directory_opt_in)

    def test_opt_in_must_be_a_boolean(self):
        eid = self.make(directory_enabled=True)
        self.assertEqual(self.register(eid, directory_opt_in="yes").status_code, 400)

    def test_directory_shows_only_opted_in_people_and_never_contact_data(self):
        eid = self.make(directory_enabled=True)
        a = self.register(eid, name="Ann Open", email="ann@secret.test", phone="+97455500001", company="Acme", note="private note", directory_opt_in=True)
        b = self.register(eid, name="Ben Hidden", email="ben@secret.test", phone="+97455500002", company="Zed")
        code = b.data["checkin_code"]
        res = self.anon.post(f"{API}public/events/{eid}/people", {"code": code.lower()}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["results"], [{"name": "Ann Open", "company": "Acme"}])
        raw = res.content.decode()
        for secret in ("ann@secret.test", "ben@secret.test", "+97455500001", "private note", "Ben Hidden", a.data["checkin_code"]):
            self.assertNotIn(secret, raw)

    def test_directory_needs_a_valid_code_of_this_event_and_an_enabled_directory(self):
        eid = self.make(directory_enabled=True)
        mine = self.register(eid, directory_opt_in=True).data["checkin_code"]
        people = f"{API}public/events/{eid}/people"
        self.assertEqual(self.anon.post(people, {}, format="json").status_code, 404)
        self.assertEqual(self.anon.post(people, {"code": "ZZZZZZZZ"}, format="json").status_code, 404)
        self.assertEqual(self.anon.post(people, {"code": mine}, format="json").status_code, 200)
        self.assertEqual(self.anon.get(people).status_code, 405)
        # the owner switches it off: the same code now gets the same 404 as a wrong one
        res = self.alice.client.patch(self.url(eid), {"directory_enabled": False}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(res.data["directory_enabled"])
        self.assertEqual(self.anon.post(people, {"code": mine}, format="json").status_code, 404)

    def test_code_of_another_event_does_not_open_the_directory(self):
        eid = self.make(directory_enabled=True)
        other = Event.objects.create(workspace_id=self.alice.ws, title="Other", starts_at=timezone.now() + timedelta(days=4), directory_enabled=True)
        EventRegistration.objects.create(event=other, name="Zoe", email="zoe@x.test", checkin_code="ABCD2345", directory_opt_in=True)
        res = self.anon.post(f"{API}public/events/{eid}/people", {"code": "ABCD2345"}, format="json")
        self.assertEqual(res.status_code, 404)

    def test_private_event_has_no_public_directory(self):
        eid = self.make(directory_enabled=True, public=False)
        EventRegistration.objects.create(event_id=eid, name="Zoe", email="zoe@x.test", checkin_code="ABCD2345", directory_opt_in=True)
        self.assertEqual(self.anon.post(f"{API}public/events/{eid}/people", {"code": "ABCD2345"}, format="json").status_code, 404)

    def test_public_event_tells_whether_it_has_a_directory(self):
        eid = self.make(directory_enabled=True)
        self.assertTrue(self.anon.get(f"{API}public/events/{eid}").data["directory_enabled"])

    def test_report_numbers(self):
        eid = self.make(capacity=10)
        codes = {}
        for i, company in enumerate(["Acme", "acme", "Zed", ""]):
            res = self.register(eid, name=f"P{i}", email=f"p{i}@x.test", company=company)
            codes[i] = res.data["checkin_code"]
        self.alice.client.post(self.url(eid, "/check-in"), {"code": codes[0]}, format="json")
        self.alice.client.post(self.url(eid, "/check-in"), {"code": codes[2]}, format="json")
        res = self.alice.client.get(self.url(eid, "/report"))
        self.assertEqual(res.status_code, 200, res.content)
        t = res.data["totals"]
        self.assertEqual((t["registered"], t["checked_in"], t["no_shows"], t["capacity_left"]), (4, 2, 2, 6))
        self.assertEqual(sum(d["count"] for d in res.data["per_day"]), 4)
        by = {c["company"].lower(): c for c in res.data["by_company"]}
        self.assertEqual((by["acme"]["registered"], by["acme"]["checked_in"]), (2, 1))
        self.assertEqual(res.data["by_company"][-1]["company"], "")  # people without a company come last
        self.assertEqual(sorted(n["name"] for n in res.data["no_shows"]), ["P1", "P3"])

    def test_report_leads_are_matched_by_event_name_and_exclude_registration_leads(self):
        eid = self.make()
        self.register(eid)  # makes a lead of its own, which must not be counted twice
        Lead.objects.create(workspace_id=self.alice.ws, name="Met Mia", source="event", event_name="Fair", tag="hot")
        Lead.objects.create(workspace_id=self.alice.ws, name="Other event", source="event", event_name="Another fair")
        Lead.objects.create(workspace_id=self.alice.ws, name="Not event", source="link", event_name="Fair")
        bob = self.signup("bob3@x.test", "Bob")
        Lead.objects.create(workspace_id=bob.ws, name="Foreign", source="event", event_name="Fair")
        t = self.alice.client.get(self.url(eid, "/report")).data["totals"]
        self.assertEqual(t["leads"], 1)
        res = self.alice.client.get(self.url(eid, "/report/export"))
        self.assertEqual(res.status_code, 200)
        text = b"".join(res.streaming_content).decode("utf-8-sig")
        self.assertIn("registration", text)
        self.assertIn("Met Mia", text)
        self.assertNotIn("Other event", text)
        self.assertNotIn("Not event", text)
        self.assertNotIn("Foreign", text)
        self.assertEqual(text.count("\nlead,"), 1)

    def test_report_is_for_managers_of_that_workspace_only(self):
        eid = self.make()
        bob = self.signup("bob4@x.test", "Bob")
        self.assertEqual(bob.client.get(f"{API}workspaces/{bob.ws}/events/{eid}/report").status_code, 404)
        self.assertEqual(bob.client.get(f"{API}workspaces/{self.alice.ws}/events/{eid}/report").status_code, 404)
        self.assertEqual(self.anon.get(self.url(eid, "/report")).status_code, 401)
        self.assertEqual(self.anon.get(self.url(eid, "/report/export")).status_code, 401)
