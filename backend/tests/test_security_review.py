"""Security review regressions: the too-fast check on the report, company-lead and demo forms, the event honeypot shape, the public
directory search, the invoice page, the follow-up mail cap per workspace, and path variants that must not get round the plan gate."""
import time
from datetime import timedelta
from unittest import mock

from django.core import mail
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from events import services
from events.models import Event, EventRegistration
from network.models import CardListing
from staff.models import AbuseReport, CompanyLead, DemoRequest

from .base import API
from .bo_base import BackOfficeCase
from .test_events import EventsBase, when
from .test_plan_features import PlanFeatureCase, put_on
from .test_public_directory import PublicDirectoryTests, URL
from billing.features import FEATURE_KEYS


def opened(seconds_ago):
    return int((time.time() - seconds_ago) * 1000)


@override_settings(LEAD_MIN_FILL_SECONDS=3)
class TooFastFormsTests(BackOfficeCase):
    """The three public back office forms need the same `opened_at` proof the contact, order and booking forms need."""

    def forms(self):
        key = self.card["public_code"]
        return [
            (f"{API}public/cards/{key}/report", {"reason": "spam"}, AbuseReport),
            (f"{API}public/company-leads", {"company": "Delta", "name": "Dana", "email": "dana@delta.test", "country": "qa"}, CompanyLead),
            (f"{API}public/demo-requests", {"name": "Dana", "company": "Delta", "email": "dana@delta.test", "country": "qa", "consent": True}, DemoRequest),
        ]

    def test_missing_or_fresh_opened_at_is_refused_and_stores_nothing(self):
        for url, data, model in self.forms():
            for extra in ({}, {"opened_at": opened(0)}, {"opened_at": "soon"}, {"opened_at": opened(90000)}):
                res = APIClient().post(url, {**data, **extra}, format="json")
                self.assertEqual(res.status_code, 400, (url, extra, res.content))
                self.assertEqual(res.json()["error"]["code"], "too_fast")
            self.assertEqual(model.objects.count(), 0, url)

    def test_a_form_that_stayed_open_a_few_seconds_works(self):
        for url, data, model in self.forms():
            res = APIClient().post(url, {**data, "opened_at": opened(10)}, format="json")
            self.assertEqual(res.status_code, 201, (url, res.content))
            self.assertEqual(model.objects.count(), 1, url)

    def test_the_honeypot_still_answers_success_and_stores_nothing(self):
        for url, data, model in self.forms():
            res = APIClient().post(url, {**data, "website": "http://spam.test"}, format="json")
            self.assertEqual((res.status_code, res.json()), (201, {"ok": True}), url)
            self.assertEqual(model.objects.count(), 0, url)


class EventSecurityTests(EventsBase):
    def test_the_honeypot_answer_looks_like_a_real_registration(self):
        eid = self.create().data["id"]
        real = self.register(eid, email="real@x.test")
        fake = self.register(eid, email="bot@x.test", website_url="http://spam.test")
        self.assertEqual((fake.status_code, real.status_code), (201, 201))
        self.assertEqual(sorted(fake.data), sorted(real.data))
        self.assertEqual(fake.data["event_id"], eid)
        self.assertEqual(len(fake.data["checkin_code"]), len(real.data["checkin_code"]))
        self.assertFalse(EventRegistration.objects.filter(email="bot@x.test").exists())
        self.assertFalse(EventRegistration.objects.filter(checkin_code=fake.data["checkin_code"]).exists())

    def test_a_workspace_cannot_mail_more_than_the_cap_a_day_by_using_several_events(self):
        company = self.company(self.alice, "Acme Ltd")
        first = self.create(ws=company).data["id"]
        second = self.create(ws=company, title="Second").data["id"]
        for eid, who in ((first, "a"), (second, "b")):
            for n in range(2):
                self.register(eid, email=f"{who}{n}@x.test")
        payload = {"subject": "Thanks", "message": "Thank you."}
        with mock.patch.object(services, "FOLLOW_UP_MAX", 3):
            one = self.alice.client.post(f"{API}workspaces/{company}/events/{first}/follow-up", payload, format="json")
            two = self.alice.client.post(f"{API}workspaces/{company}/events/{second}/follow-up", payload, format="json")
        self.assertEqual(one.status_code, 200, one.content)
        self.assertEqual(two.status_code, 429, two.content)
        self.assertEqual(Event.objects.get(pk=second).follow_up_count, 0)

    def test_check_in_counts_the_first_scan_once(self):
        eid = self.create().data["id"]
        row = EventRegistration.objects.get(pk=self.register(eid).data["id"])
        event = Event.objects.get(pk=eid)
        self.assertEqual(services.check_in(event, row.checkin_code)[1], True)
        first_time = EventRegistration.objects.get(pk=row.pk).checked_in_at
        self.assertEqual(services.check_in(event, row.checkin_code)[1], False)
        self.assertEqual(EventRegistration.objects.get(pk=row.pk).checked_in_at, first_time)


class PublicDirectorySecurityTests(PublicDirectoryTests):
    def test_search_cannot_find_what_the_page_hides(self):
        CardListing.objects.filter(card_id=self.ada.card).update(headline="Secret sauce wizard", search_text="secret sauce wizard")
        self.assertEqual(self.names(q="wizard"), [])
        self.assertEqual(self.names(q="Lovelace"), ["Ada Lovelace"])

    def test_the_directory_has_its_own_throttle(self):
        from network.views_public import PublicDirectoryView
        from ilaf.throttles import DirectoryThrottle

        self.assertEqual(PublicDirectoryView.throttle_classes, [DirectoryThrottle])


class InvoiceSecurityTests(PlanFeatureCase):
    def test_a_bad_card_id_filter_is_a_400_not_a_crash(self):
        res = self.owner.client.get(f"{self.url}invoices?card_id=not-a-uuid")
        self.assertEqual(res.status_code, 400, res.content)
        self.assertEqual(self.owner.client.get(f"{self.url}invoices?card_id={self.card['id']}").status_code, 200)

    def test_path_variants_do_not_get_round_the_plan_gate(self):
        put_on(self.ws, [k for k in FEATURE_KEYS if k not in ("events", "store")])
        payload = {"title": "Meetup", "starts_at": when(5)}
        up = self.ws.upper()
        for path in (f"workspaces/{self.ws}/events", f"workspaces/{self.ws}/events/", f"workspaces/{up}/events", f"workspaces//{self.ws}/events"):
            res = self.owner.client.post(f"{API}{path}", payload, format="json")
            self.assertIn(res.status_code, (403, 404, 405), (path, res.status_code))
        self.assertEqual(self.owner.client.post(f"{API}workspaces/{self.ws}/events?x=1", payload, format="json").status_code, 403)
        self.assertEqual(self.owner.client.post(f"/{API}workspaces/{self.ws}/events", payload, format="json").status_code, 404)
        self.assertFalse(Event.objects.exists())
        for path in (f"cards/{self.card['id']}/products/", f"cards/{self.card['id'].upper()}/store-settings", f"cards/{self.card['id']}/discount-codes/"):
            res = self.owner.client.post(f"{API}{path}", {"code": "SAVE10", "value": 10}, format="json")
            self.assertIn(res.status_code, (403, 404, 405), (path, res.status_code))
