"""Invoice numbers, VAT, the printable invoice page, the billing profile and the reminder e-mails' once-only rule."""
from datetime import datetime, timezone as dt_tz
from io import StringIO

from django.core import mail
from django.core.management import call_command
from django.test import override_settings

from billing import invoices
from billing.models import Payment

from .base import API, ApiTestCase


class NumberingTests(ApiTestCase):
    def test_numbers_are_unique_and_gapless_within_the_year(self):
        person = self.signup()
        for _ in range(3):
            self.buy(person, "personal")
        year = datetime.now(dt_tz.utc).year
        numbers = sorted(Payment.objects.filter(workspace_id=person.ws).values_list("number", flat=True))
        self.assertEqual(numbers, [f"BN-{year}-{n:06d}" for n in (1, 2, 3)])

    def test_each_year_starts_again_at_one(self):
        self.assertEqual(invoices.next_number(datetime(2027, 1, 2, tzinfo=dt_tz.utc)), "BN-2027-000001")
        self.assertEqual(invoices.next_number(datetime(2027, 6, 2, tzinfo=dt_tz.utc)), "BN-2027-000002")
        self.assertEqual(invoices.next_number(datetime(2028, 1, 1, tzinfo=dt_tz.utc)), "BN-2028-000001")

    def test_old_numbers_are_kept(self):
        person = self.signup()
        self.buy(person, "personal")
        p = Payment.objects.get(workspace_id=person.ws)
        Payment.objects.filter(pk=p.pk).update(number="INV-2026-000007")
        self.buy(person, "personal")
        self.assertTrue(Payment.objects.filter(number="INV-2026-000007").exists())
        self.assertEqual(Payment.objects.filter(workspace_id=person.ws).count(), 2)


class VatTests(ApiTestCase):
    def test_vat_part_of_an_inclusive_price(self):
        self.assertEqual(invoices.vat_part(10500, 500), 500)
        self.assertEqual(invoices.vat_part(4900, 500), 233)
        self.assertEqual(invoices.vat_part(4900, 0), 0)

    def test_no_vat_line_when_rate_is_zero(self):
        person = self.signup()
        self.buy(person, "personal")
        p = Payment.objects.get(workspace_id=person.ws)
        self.assertEqual((p.vat_rate_bp, p.vat_minor), (0, 0))
        html = self.client_html(person, p)
        self.assertNotIn("VAT", html)
        self.assertIn(p.number, html)

    @override_settings(INVOICE_VAT_RATE=5.0)
    def test_inclusive_vat_is_split_and_fixed_at_payment_time(self):
        person = self.signup()
        self.buy(person, "personal")
        p = Payment.objects.get(workspace_id=person.ws)
        self.assertEqual((p.amount_minor, p.vat_rate_bp, p.vat_minor), (4900, 500, 233))
        with override_settings(INVOICE_VAT_RATE=0):
            html = self.client_html(person, p)
        self.assertIn("VAT 5% (included in the price)", html)
        self.assertIn("46.67 QAR", html)  # net
        self.assertIn("2.33 QAR", html)
        self.assertIn("49.00 QAR", html)

    def client_html(self, person, payment, **kw):
        res = person.client.get(f"{API}workspaces/{person.ws}/invoices/{payment.id}/document", **kw)
        self.assertEqual(res.status_code, 200)
        return res.content.decode()


class DocumentTests(ApiTestCase):
    def test_arabic_account_gets_rtl_page_with_buyer_details(self):
        person = self.signup()
        self.buy(person, "personal")
        p = Payment.objects.get(workspace_id=person.ws)
        res = person.client.put(f"{API}workspaces/{person.ws}/billing-profile", {"legal_name": "Acme <b>LLC</b>", "address": "Doha", "tax_id": "T-123"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(person.client.get(f"{API}workspaces/{person.ws}/billing-profile").data["tax_id"], "T-123")
        url = f"{API}workspaces/{person.ws}/invoices/{p.id}/document"
        en = person.client.get(url).content.decode()
        self.assertIn('dir="ltr"', en)
        self.assertIn("Billed to", en)
        self.assertIn("Acme &lt;b&gt;LLC&lt;/b&gt;", en)
        self.assertIn("Tax number: T-123", en)
        person.client.patch(f"{API}auth/me", {"language": "ar"}, format="json")
        ar = person.client.get(url).content.decode()
        self.assertIn('dir="rtl"', ar)
        self.assertIn("الفاتورة إلى", ar)

    def test_permissions(self):
        owner = self.signup()
        ws = self.company(owner)
        self.buy(owner, "company", ws=ws, seats=5)
        p = Payment.objects.filter(workspace_id=ws).first()
        url = f"{API}workspaces/{ws}/invoices/{p.id}/document"
        self.assertEqual(owner.client.get(url).status_code, 200)
        eve = self.join(self.invite(owner, ws, "eve@example.com"))
        self.assertEqual(eve.client.get(url).status_code, 403)
        self.assertEqual(eve.client.put(f"{API}workspaces/{ws}/billing-profile", {"tax_id": "x"}, format="json").status_code, 403)
        stranger = self.signup("zed@example.com", "Zed")
        self.assertEqual(stranger.client.get(url).status_code, 404)
        self.assertEqual(self.client_for().get(url).status_code, 401)
        # a payment of another company is not reachable through this one
        mine = self.signup("amy@example.com", "Amy")
        self.buy(mine, "personal")
        other = Payment.objects.get(workspace_id=mine.ws)
        self.assertEqual(owner.client.get(f"{API}workspaces/{ws}/invoices/{other.id}/document").status_code, 404)


class ReminderTests(ApiTestCase):
    def test_trial_reminders_are_sent_once_and_in_the_account_language(self):
        from datetime import timedelta

        from django.utils import timezone

        from billing.models import Subscription
        from billing.services import ensure_trial

        person = self.signup()
        person.client.patch(f"{API}auth/me", {"language": "ar"}, format="json")
        ws = Subscription.objects.filter(workspace_id=person.ws).first()
        if ws is None:
            from workspaces.models import Workspace

            ensure_trial(Workspace.objects.get(pk=person.ws))
            ws = Subscription.objects.get(workspace_id=person.ws)
        Subscription.objects.filter(pk=ws.pk).update(ends_at=timezone.now() + timedelta(days=1))
        mail.outbox.clear()
        for _ in range(2):
            call_command("send_renewal_reminders", stdout=StringIO())
        sent = [m for m in mail.outbox if person.email in m.to] if hasattr(person, "email") else mail.outbox
        self.assertEqual(len(sent), 1)
        self.assertIn("أسبوعك", sent[0].body + sent[0].subject + str(getattr(sent[0], "alternatives", "")))
