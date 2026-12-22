"""Referral programme: codes, sign-up with a code, the one free month, the yearly cap, and the guards."""
from datetime import timedelta

from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from accounts import referrals
from accounts.models import ReferralReward, User
from billing.models import Payment, Plan, Subscription
from billing.services import activate
from staff.models import StaffAuditEvent
from workspaces.models import Workspace

from .base import API, ApiTestCase


class ReferralTests(ApiTestCase):
    def signup_ref(self, email, name, code):
        res = self.client_for().post(API + "auth/register", {"email": email, "password": self.password, "full_name": name, "ref": code}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return User.objects.get(email=email)

    def referrer_with_plan(self, email="ref@example.com"):
        person = self.signup(email, "Rita Referrer")
        self.buy(person)  # the referrer's own purchase (no referral involved)
        user = User.objects.get(email=email)
        return person, user, referrals.ensure_code(user)

    def end_of(self, person):
        return Subscription.objects.get(workspace_id=person.ws).ends_at

    def pay_as(self, workspace, amount=4900, source="stripe"):
        return activate(workspace, Plan.objects.get(code="personal"), 1, amount_minor=amount, source=source)[0]

    def personal_ws(self, user):
        return Workspace.objects.get(created_by=user, kind="personal")

    def test_codes_are_short_unique_and_stable(self):
        users = [User.objects.create_user(f"u{i}@example.com", "x") for i in range(30)]
        codes = {referrals.ensure_code(u) for u in users}
        self.assertEqual(len(codes), 30)
        self.assertTrue(all(len(c) == 8 for c in codes))
        self.assertEqual(referrals.ensure_code(users[0]), users[0].referral_code)

    def test_signup_stores_referrer_and_ignores_bad_codes(self):
        _, user, code = self.referrer_with_plan()
        friend = self.signup_ref("friend@example.com", "Fay Friend", code.lower())
        self.assertEqual(friend.referred_by_id, user.id)
        stranger = self.signup_ref("s@example.com", "Sam", "NOSUCH12")
        self.assertIsNone(stranger.referred_by_id)

    def test_self_referral_is_ignored(self):
        user = User.objects.create_user("me@example.com", "x")
        code = referrals.ensure_code(user)
        self.assertFalse(referrals.attach_referrer(user, code))
        self.assertIsNone(user.referred_by_id)

    def test_reward_once_extends_period_and_is_not_revenue(self):
        person, user, code = self.referrer_with_plan()
        before = self.end_of(person)
        friend = self.signup_ref("friend@example.com", "Fay Friend", code)
        self.assertEqual(ReferralReward.objects.count(), 0)  # signing up alone gives nothing
        login = APIClient().post(API + "auth/login", {"email": "friend@example.com", "password": self.password}, format="json")
        fclient = self.client_for(login.data["access"])
        fws = self.personal_ws(friend).id
        mail.outbox.clear()
        res = fclient.post(f"{API}workspaces/{fws}/checkout", {"plan_code": "personal"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(self.end_of(person), before + timedelta(days=30))
        reward = ReferralReward.objects.get(referred=friend)
        self.assertEqual((reward.status, reward.days), ("granted", 30))
        zero = Payment.objects.filter(workspace_id=person.ws, source="manual")
        self.assertEqual(zero.count(), 1)
        self.assertEqual(zero.first().amount_minor, 0)
        self.assertTrue(StaffAuditEvent.objects.filter(action="referral.reward").exists())
        self.assertTrue(any(m.to == ["ref@example.com"] for m in mail.outbox))
        # a second payment of the friend and a repeated call give nothing more
        fclient.post(f"{API}workspaces/{fws}/checkout", {"plan_code": "personal"}, format="json")
        referrals.on_paid_payment(Payment.objects.filter(workspace_id=fws).first())
        self.assertEqual(ReferralReward.objects.filter(status="granted").count(), 1)
        self.assertEqual(self.end_of(person), before + timedelta(days=30))
        # the summary shows first names only
        summary = person.client.get(API + "referrals").data
        self.assertEqual(summary["counts"]["rewarded"], 1)
        self.assertEqual(summary["counts"]["months_earned"], 1)
        self.assertEqual(summary["people"][0]["first_name"], "Fay")
        self.assertEqual(summary["people"][0]["status"], "rewarded")
        self.assertNotIn("email", summary["people"][0])
        self.assertTrue(summary["link"].endswith("/register?ref=" + code))

    def test_manual_grant_and_zero_amount_give_no_reward(self):
        _, _, code = self.referrer_with_plan()
        friend = self.signup_ref("friend@example.com", "Fay", code)
        ws = self.personal_ws(friend)
        self.pay_as(ws, amount=0)
        self.pay_as(ws, source="manual")
        self.assertEqual(ReferralReward.objects.count(), 0)

    def test_pending_credit_until_referrer_has_a_plan(self):
        referrer = self.signup("ref@example.com", "Rita Referrer")
        Subscription.objects.filter(workspace_id=referrer.ws).delete()
        code = referrals.ensure_code(User.objects.get(email="ref@example.com"))
        friend = self.signup_ref("friend@example.com", "Fay", code)
        self.pay_as(self.personal_ws(friend))
        reward = ReferralReward.objects.get(referred=friend)
        self.assertEqual(reward.status, "pending")
        self.assertEqual(referrer.client.get(API + "referrals").data["counts"]["waiting"], 1)
        self.buy(referrer)  # the referrer's own first plan payment hands out the waiting month
        reward.refresh_from_db()
        self.assertEqual(reward.status, "granted")
        self.assertGreater(self.end_of(referrer), timezone.now() + timedelta(days=55))

    def test_plus_address_guard(self):
        self.assertEqual(referrals.normalise_email("A.B+x@Example.com"), "a.b@example.com")
        _, _, code = self.referrer_with_plan("ref@example.com")
        same = self.signup_ref("ref+2@example.com", "Rita Again", code)
        self.pay_as(self.personal_ws(same))
        self.assertEqual(ReferralReward.objects.get(referred=same).status, "blocked")

    def fill_year(self, user, days_ago):
        for i in range(referrals.MAX_REWARDS_PER_YEAR):
            f = User.objects.create_user(f"old{i}@example.com", "x")
            ReferralReward.objects.create(referrer=user, referred=f, status="granted", days=30, granted_at=timezone.now() - timedelta(days=days_ago))

    def test_yearly_cap(self):
        person, user, code = self.referrer_with_plan()
        self.fill_year(user, 10)
        before = self.end_of(person)
        friend = self.signup_ref("friend@example.com", "Fay", code)
        self.pay_as(self.personal_ws(friend))
        self.assertEqual(ReferralReward.objects.get(referred=friend).status, "capped")
        self.assertEqual(self.end_of(person), before)

    def test_old_rewards_do_not_count_against_cap(self):
        _, user, code = self.referrer_with_plan()
        self.fill_year(user, 400)
        friend = self.signup_ref("friend@example.com", "Fay", code)
        self.pay_as(self.personal_ws(friend))
        self.assertEqual(ReferralReward.objects.get(referred=friend).status, "granted")

    def test_referrals_endpoint_needs_sign_in(self):
        self.assertEqual(self.client_for().get(API + "referrals").status_code, 401)
