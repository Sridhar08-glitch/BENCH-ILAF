"""The public "try a demo card" request: validation, spam checks, throttle, e-mails, the staff list and the 180 day retention."""
from datetime import timedelta

from django.core import mail
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from staff.models import DemoRequest, StaffAuditEvent

from .base import API, BIG_RATES
from .bo_base import BackOfficeCase

PUBLIC = API + "public/demo-requests"


@override_settings(STAFF_NOTIFY_EMAILS=["sales@ilaf.test"])
class DemoRequestFormTests(BackOfficeCase):
    def ask(self, client=None, **body):
        data = {
            "name": "Dana Doe", "email": "dana@delta.test", "company": "Delta Ltd", "size": "6-20", "country": "qa", "message": "Hello",
            "top": 340, "accent": "#ff6b35", "consent": True, **body,
        }
        return (client or APIClient()).post(PUBLIC, data, format="json")

    def test_a_good_request_is_stored_and_both_mails_are_sent(self):
        res = self.ask()
        self.assertEqual(res.status_code, 201, res.content)
        row = DemoRequest.objects.get()
        self.assertEqual((row.name, row.email, row.company, row.country, row.top, row.accent, row.status), ("Dana Doe", "dana@delta.test", "Delta Ltd", "QA", 340, "#FF6B35", "new"))
        self.assertIsNotNone(row.consent_at)
        staff = [m for m in mail.outbox if m.to == ["sales@ilaf.test"]]
        self.assertEqual(len(staff), 1)
        self.assertIn("Delta Ltd", staff[0].body)
        self.assertIn("/staff/applications", staff[0].body)
        visitor = [m for m in mail.outbox if m.to == ["dana@delta.test"]]
        self.assertEqual(len(visitor), 1)
        self.assertIn("Dana Doe", visitor[0].body)

    def test_the_confirmation_is_in_arabic_for_an_arabic_visitor(self):
        self.ask(language="ar")
        visitor = [m for m in mail.outbox if m.to == ["dana@delta.test"]][0]
        self.assertRegex(visitor.subject, "[؀-ۿ]")
        self.assertIn('dir="rtl"', visitor.alternatives[0][0])
        self.assertEqual(DemoRequest.objects.get().language, "ar")
        staff = [m for m in mail.outbox if m.to == ["sales@ilaf.test"]][0]
        self.assertNotRegex(staff.subject, "[؀-ۿ]")  # the team reads English

    def test_the_card_the_visitor_typed_is_never_sent_or_stored(self):
        self.ask(card_name="Secret Name", photo="data:image/png;base64,AAAA")
        row = DemoRequest.objects.get()
        self.assertNotIn("Secret Name", str(row.__dict__))

    def test_checks(self):
        for body, field in (
            ({"name": ""}, "name"), ({"company": ""}, "company"), ({"email": "nope"}, "email"), ({"size": "9000"}, "size"),
            ({"country": "ZZ"}, "country"), ({"top": 5}, "top"), ({"top": "abc"}, "top"), ({"top": 448}, "top"),
            ({"accent": "red"}, "accent"), ({"consent": False}, "consent"), ({"consent": "yes"}, "consent"),
        ):
            res = self.ask(**body)
            self.assertEqual(res.status_code, 400, body)
            self.assertIn(field, res.data["error"]["fields"] if "fields" in res.data.get("error", {}) else str(res.data), body)
        self.assertEqual(DemoRequest.objects.count(), 0)
        self.assertEqual(mail.outbox, [])

    def test_the_look_and_colour_are_optional(self):
        self.assertEqual(self.ask(top=None, accent="").status_code, 201)
        row = DemoRequest.objects.get()
        self.assertEqual((row.top, row.accent), (None, ""))

    def test_no_html_is_kept(self):
        self.ask(name="Dana <b>Doe</b>", company="<script>alert(1)</script>Delta", message="<img src=x onerror=alert(1)>hi\r\nBcc: x@y.z")
        row = DemoRequest.objects.get()
        for value in (row.name, row.company, row.message):
            self.assertNotIn("<", value)
            self.assertNotIn(">", value)
            self.assertNotIn("\n", value)
        self.assertEqual(row.name, "Dana b Doe /b")

    def test_a_filled_honeypot_is_answered_with_success_and_stored_nowhere(self):
        res = self.ask(website="http://spam.example")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(DemoRequest.objects.count(), 0)
        self.assertEqual(mail.outbox, [])

    def test_the_same_address_twice_in_a_day_makes_one_request_and_one_mail(self):
        self.assertEqual(self.ask().status_code, 201)
        mail.outbox.clear()
        self.assertEqual(self.ask(email="DANA@delta.test").status_code, 201)
        self.assertEqual(DemoRequest.objects.count(), 1)
        self.assertEqual(mail.outbox, [])

    @override_settings(ILAF_THROTTLE_RATES={**BIG_RATES, "public_demo_request": "2/hour"})
    def test_one_address_can_only_ask_a_few_times_an_hour(self):
        codes = [self.ask(email=f"p{i}@delta.test").status_code for i in range(4)]
        self.assertEqual(codes, [201, 201, 429, 429])

    def test_nothing_needs_a_sign_in_and_a_get_is_not_allowed(self):
        self.assertEqual(APIClient().get(PUBLIC).status_code, 405)
        self.assertEqual(self.ask().status_code, 201)


class DemoRequestStaffTests(BackOfficeCase):
    def setUp(self):
        super().setUp()
        self.row = DemoRequest.objects.create(name="Dana", email="dana@delta.test", company="Delta Ltd", country="QA", top=340)
        DemoRequest.objects.create(name="Evan", email="evan@other.test", company="Other", status="closed")

    def test_the_list_needs_a_staff_sign_in(self):
        self.assertEqual(APIClient().get(self.url("demo-requests")).status_code, 401)

    def test_every_staff_role_can_read_with_counts_and_filters(self):
        for who in (self.admin, self.support, self.ro):
            res = who.client.get(self.url("demo-requests"))
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.data["count"], 2)
            self.assertEqual(res.data["counts"], {"new": 1, "contacted": 0, "closed": 1})
        res = self.ro.client.get(self.url("demo-requests"), {"status": "closed"})
        self.assertEqual([r["company"] for r in res.data["results"]], ["Other"])
        res = self.ro.client.get(self.url("demo-requests"), {"q": "delta"})
        self.assertEqual([r["email"] for r in res.data["results"]], ["dana@delta.test"])

    def test_a_customer_cannot_read_it(self):
        self.assertIn(self.owner.client.get(self.url("demo-requests")).status_code, (403, 404))

    def test_support_and_admin_can_change_status_and_add_notes_and_it_is_logged(self):
        for who, status in ((self.support, "contacted"), (self.admin, "closed")):
            res = who.client.patch(self.url(f"demo-requests/{self.row.id}"), {"status": status, "note": "Called <b>her</b>"}, format="json")
            self.assertEqual(res.status_code, 200, res.content)
            self.assertEqual(res.data["status"], status)
        self.row.refresh_from_db()
        self.assertEqual(len(self.row.notes), 2)
        self.assertNotIn("<", self.row.notes[0]["text"])
        self.assertEqual(StaffAuditEvent.objects.filter(action="application.demo_updated").count(), 2)

    def test_a_read_only_person_cannot_write(self):
        res = self.ro.client.patch(self.url(f"demo-requests/{self.row.id}"), {"status": "closed"}, format="json")
        self.assertEqual(res.status_code, 403)
        self.row.refresh_from_db()
        self.assertEqual(self.row.status, "new")

    def test_bad_values(self):
        url = self.url(f"demo-requests/{self.row.id}")
        self.assertEqual(self.admin.client.patch(url, {"status": "won"}, format="json").status_code, 400)
        self.assertEqual(self.admin.client.patch(url, {}, format="json").status_code, 400)
        self.assertEqual(self.admin.client.patch(self.url("demo-requests/00000000-0000-0000-0000-000000000000"), {"status": "closed"}, format="json").status_code, 404)


class DemoRequestRetentionTests(BackOfficeCase):
    def test_requests_older_than_180_days_are_deleted_by_the_daily_prune(self):
        old = DemoRequest.objects.create(name="Old", email="o@x.test", company="Old Co")
        fresh = DemoRequest.objects.create(name="New", email="n@x.test", company="New Co")
        DemoRequest.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=181))
        DemoRequest.objects.filter(pk=fresh.pk).update(created_at=timezone.now() - timedelta(days=179))
        call_command("prune_back_office", verbosity=0)
        self.assertEqual(list(DemoRequest.objects.values_list("company", flat=True)), ["New Co"])


class DemoKitsTests(BackOfficeCase):
    def test_anyone_can_read_the_sample_content_of_the_demo_styles(self):
        res = APIClient().get(API + "public/demo-kits", {"tops": "338,340,340,5,448,abc,447"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual([k["top"] for k in res.data["kits"]], [338, 340, 447])
        kit = res.data["kits"][0]
        self.assertEqual(set(kit), {"top", "name", "title", "company", "address", "bio", "cover_url", "photo_url", "links"})
        self.assertIn("max-age", res["Cache-Control"])
        self.assertEqual(res["Access-Control-Allow-Origin"], "*")

    def test_nothing_asked_gives_nothing_and_the_list_is_capped(self):
        self.assertEqual(APIClient().get(API + "public/demo-kits").data["kits"], [])
        tops = ",".join(str(t) for t in range(338, 448))
        self.assertLessEqual(len(APIClient().get(API + "public/demo-kits", {"tops": tops}).data["kits"]), 24)
