"""Verified profiles: the e-mail proof flow, the person badge on the public card and the flag in Discover."""
import re
from datetime import timedelta

from django.core import mail
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import EmailVerificationToken, User

from .base import API, BIG_RATES, ApiTestCase
from .network_base import NetworkCase


def token_from_mail(message):
    return re.search(r"/verify-email\?token=([\w-]+)", message.body).group(1)


class VerifyEmailFlowTests(ApiTestCase):
    def ask(self, person):
        return person.client.post(API + "auth/verify-email/request", {}, format="json")

    def confirm(self, token, client=None):
        return (client or APIClient()).post(API + "auth/verify-email/confirm", {"token": token}, format="json")

    def test_request_sends_a_link_and_confirm_verifies_once(self):
        p = self.signup("vera@example.com")
        self.assertFalse(User.objects.get(email="vera@example.com").email_verified)
        self.assertEqual(self.ask(p).status_code, 204)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["vera@example.com"])
        token = token_from_mail(mail.outbox[0])
        self.assertEqual(self.confirm(token).status_code, 204)
        self.assertTrue(User.objects.get(email="vera@example.com").email_verified)
        again = self.confirm(token)
        self.assertEqual(again.status_code, 400)
        self.assertIn("token", again.data["error"]["fields"])
        self.assertTrue(p.client.get(API + "auth/me").data["email_verified"])

    def test_token_is_stored_hashed(self):
        p = self.signup("vera@example.com")
        self.ask(p)
        token = token_from_mail(mail.outbox[0])
        row = EmailVerificationToken.objects.get()
        self.assertNotEqual(row.token_hash, token)
        self.assertEqual(row.token_hash, EmailVerificationToken.hash_token(token))

    def test_the_mail_follows_the_language(self):
        p = self.signup("vera@example.com")
        p.client.patch(API + "auth/me", {"language": "ar"}, format="json")
        self.ask(p)
        self.assertIn("تأكيد", mail.outbox[0].subject)

    def test_wrong_empty_and_expired_tokens_fail(self):
        p = self.signup("vera@example.com")
        self.assertEqual(self.confirm("nonsense").status_code, 400)
        self.assertEqual(self.confirm("").status_code, 400)
        self.ask(p)
        token = token_from_mail(mail.outbox[0])
        EmailVerificationToken.objects.update(created_at=timezone.now() - timedelta(hours=49))
        self.assertEqual(self.confirm(token).status_code, 400)
        self.assertFalse(User.objects.get(email="vera@example.com").email_verified)

    def test_only_the_newest_link_works(self):
        p = self.signup("vera@example.com")
        self.ask(p)
        self.ask(p)
        old, new = token_from_mail(mail.outbox[0]), token_from_mail(mail.outbox[1])
        self.assertEqual(self.confirm(old).status_code, 400)
        self.assertEqual(self.confirm(new).status_code, 204)

    def test_already_verified_is_a_clear_error_and_sends_nothing(self):
        p = self.signup("vera@example.com")
        User.objects.filter(email="vera@example.com").update(email_verified=True)
        res = self.ask(p)
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.data["error"]["code"], "email_already_verified")
        self.assertEqual(len(mail.outbox), 0)

    def test_request_needs_a_session(self):
        self.assertEqual(APIClient().post(API + "auth/verify-email/request", {}, format="json").status_code, 401)

    def test_a_link_is_dead_when_the_address_changed(self):
        p = self.signup("vera@example.com")
        self.ask(p)
        token = token_from_mail(mail.outbox[0])
        User.objects.filter(email="vera@example.com").update(email="other@example.com")
        self.assertEqual(self.confirm(token).status_code, 400)

    def test_request_is_throttled(self):
        p = self.signup("vera@example.com")
        with override_settings(ILAF_THROTTLE_RATES=dict(BIG_RATES, auth_forgot="2/min")):
            self.assertEqual(self.ask(p).status_code, 204)
            self.assertEqual(self.ask(p).status_code, 204)
            res = self.ask(p)
        self.assertEqual(res.status_code, 429)

    def test_confirm_is_throttled(self):
        with override_settings(ILAF_THROTTLE_RATES=dict(BIG_RATES, auth_reset="2/min")):
            for _ in range(2):
                self.confirm("x")
            self.assertEqual(self.confirm("x").status_code, 429)

    def test_the_badge_setting_is_saved(self):
        p = self.signup("vera@example.com")
        self.assertTrue(p.client.get(API + "auth/me").data["show_verified_badge"])
        res = p.client.patch(API + "auth/me", {"show_verified_badge": False}, format="json")
        self.assertFalse(res.data["show_verified_badge"])
        bad = p.client.patch(API + "auth/me", {"show_verified_badge": "no"}, format="json")
        self.assertEqual(bad.status_code, 400)


class PersonBadgeTests(ApiTestCase):
    def public(self, card):
        return APIClient().get(f"{API}public/cards/{card['public_code']}")

    def test_flag_only_when_verified_and_enabled(self):
        p = self.signup("vera@example.com")
        card = self.published_card(p, name="Vera Verified")
        self.assertFalse(self.public(card).data["card"]["owner_verified"])
        User.objects.filter(email="vera@example.com").update(email_verified=True)
        res = self.public(card)
        self.assertTrue(res.data["card"]["owner_verified"])
        self.assertNotIn("vera@example.com", res.content.decode())
        p.client.patch(API + "auth/me", {"show_verified_badge": False}, format="json")
        self.assertFalse(self.public(card).data["card"]["owner_verified"])

    def test_company_cards_never_carry_the_person_badge(self):
        owner = self.signup("boss@example.com")
        User.objects.filter(email="boss@example.com").update(email_verified=True)
        ws = self.company(owner)
        card = self.published_card(owner, ws=ws, name="Boss")
        self.assertFalse(self.public(card).data["card"]["owner_verified"])


class DiscoverVerifiedTests(NetworkCase):
    def test_discover_rows_carry_the_flag(self):
        a = self.person("a@example.com", "Aya")
        b = self.person("b@example.com", "Bram")
        self.list_card(b)
        User.objects.filter(email="b@example.com").update(email_verified=True)
        rows = a.client.get(API + "discover").data["results"]
        self.assertEqual(len(rows), 1)
        self.assertIs(rows[0]["verified"], True)
        self.assertNotIn("b@example.com", str(rows))
        User.objects.filter(email="b@example.com").update(show_verified_badge=False)
        self.assertIs(a.client.get(API + "discover").data["results"][0]["verified"], False)
