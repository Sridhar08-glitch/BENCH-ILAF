"""Referral programme: a short code per person, who invited whom, and one free month for the person who invited.

All numbers live here. The reward is given when the referred person's workspace makes its first PAID plan payment (a real
Stripe or dev payment of more than zero; never a trial or a hand grant). It extends the referrer's subscription and is recorded
as a zero-amount "manual" payment, so revenue figures are not touched.
"""
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from .models import ReferralReward, User

CODE_LENGTH = 8
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I
REWARD_DAYS = 30
MAX_REWARDS_PER_YEAR = 12


def make_code():
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def ensure_code(user):
    """The person's referral code, made on first use."""
    if user.referral_code:
        return user.referral_code
    for _ in range(20):
        code = make_code()
        try:
            with transaction.atomic():
                if User.objects.filter(referral_code=code).exists():
                    continue
                user.referral_code = code
                user.save(update_fields=["referral_code"])
            return code
        except IntegrityError:
            user.referral_code = None
    raise RuntimeError("Could not make a referral code.")


def share_link(code):
    return f"{settings.WEB_BASE_URL}/register?ref={code}"


def normalise_email(email):
    """Lower case and without a "+tag" in the name part, so a+1@x.com and a@x.com are the same person."""
    local, _, domain = (email or "").strip().lower().partition("@")
    return f"{local.split('+', 1)[0]}@{domain}"


def attach_referrer(user, code):
    """Remember who invited a new account. An empty, unknown or own code is ignored without any error."""
    code = str(code or "").strip().upper()[:CODE_LENGTH]
    if not code or user.referred_by_id:
        return False
    referrer = User.objects.filter(referral_code=code, is_active=True, deleted_at__isnull=True).exclude(pk=user.pk).first()
    if referrer is None:
        return False
    user.referred_by = referrer
    user.save(update_fields=["referred_by"])
    return True


def _referrer_subscription(referrer):
    from billing.models import Subscription
    from workspaces.models import Member

    ids = Member.objects.filter(user=referrer, role="owner", status="active", workspace__kind__in=["personal", "company"]).values_list("workspace_id", flat=True)
    return Subscription.objects.select_for_update().filter(workspace_id__in=list(ids)).order_by("-ends_at").first()


def _granted_this_year(referrer):
    return ReferralReward.objects.filter(referrer=referrer, status="granted", granted_at__gte=timezone.now() - timedelta(days=365)).count()


def _extend(sub, days):
    """Add days to a subscription and record it as a zero "manual" payment (never money)."""
    from billing.models import Payment
    from billing.services import _next_invoice_number

    now = timezone.now()
    start = max(sub.ends_at, now)
    sub.ends_at = start + timedelta(days=days)
    sub.status = "active"
    sub.save(update_fields=["ends_at", "status", "updated_at"])
    Payment.objects.create(
        number=_next_invoice_number(now), workspace=sub.workspace, plan=sub.plan, seats=sub.seats_total, amount_minor=0,
        currency=sub.plan.currency, source="manual", period_start=start, period_end=sub.ends_at, paid_at=now,
    )


def _give(reward):
    """Give a pending reward to the referrer's subscription, when there is one and the cap allows. True when given."""
    with transaction.atomic():
        reward = ReferralReward.objects.select_for_update().select_related("referrer").get(pk=reward.pk)
        if reward.status != "pending":
            return False
        if _granted_this_year(reward.referrer) >= MAX_REWARDS_PER_YEAR:
            reward.status = "capped"
            reward.save(update_fields=["status"])
            return False
        sub = _referrer_subscription(reward.referrer)
        if sub is None:
            return False  # stays pending until the referrer has a plan
        _extend(sub, REWARD_DAYS)
        reward.status = "granted"
        reward.days = REWARD_DAYS
        reward.granted_at = timezone.now()
        reward.save(update_fields=["status", "days", "granted_at"])
    _after_grant(reward, sub)
    return True


def _after_grant(reward, sub):
    from staff.services import log

    referrer = reward.referrer
    try:
        log(None, "referral.reward", "user", referrer.id, referrer.email,
            {"referred": str(reward.referred_id), "days": reward.days, "workspace": str(sub.workspace_id)}, actor=None)
    except Exception:  # the audit line must never undo a reward
        pass
    from .notices import send_referral_reward

    try:
        send_referral_reward(referrer, sub)
    except Exception:
        pass


def on_paid_payment(payment):
    """Called after a plan payment was recorded. Rewards the referrer of the payer (once) and hands out any pending reward
    that waited for the payer's own subscription."""
    from billing.models import Payment
    from workspaces.models import Member

    if payment.source == "manual" or payment.amount_minor <= 0:
        return
    owners = list(User.objects.filter(memberships__workspace=payment.workspace, memberships__role="owner", memberships__status="active").distinct())
    for owner in owners:
        for reward in ReferralReward.objects.filter(referrer=owner, status="pending"):
            _give(reward)
    for owner in owners:
        if not owner.referred_by_id or ReferralReward.objects.filter(referred=owner).exists():
            continue
        owned = Member.objects.filter(user=owner, role="owner", status="active").values_list("workspace_id", flat=True)
        earlier = Payment.objects.filter(workspace_id__in=list(owned), amount_minor__gt=0).exclude(source="manual").exclude(pk=payment.pk)
        if earlier.exists():
            continue
        referrer = owner.referred_by
        status = "pending"
        if normalise_email(referrer.email) == normalise_email(owner.email):
            status = "blocked"
        elif _granted_this_year(referrer) >= MAX_REWARDS_PER_YEAR:
            status = "capped"
        try:
            with transaction.atomic():
                reward = ReferralReward.objects.create(referrer=referrer, referred=owner, status=status)
        except IntegrityError:
            continue  # a repeated delivery: the reward already exists
        if status == "pending":
            _give(reward)


def summary(user):
    rewards = {r.referred_id: r for r in ReferralReward.objects.filter(referrer=user)}
    people = []
    for person in user.referred_users.order_by("-created_at"):
        reward = rewards.get(person.id)
        status = "signed_up"
        if reward:
            status = {"granted": "rewarded", "pending": "waiting"}.get(reward.status, "subscribed")
        people.append({"first_name": (person.full_name or "").split(" ")[0][:40], "status": status, "joined_at": person.created_at.isoformat()})
    granted = [r for r in rewards.values() if r.status == "granted"]
    code = ensure_code(user)
    return {
        "code": code,
        "link": share_link(code),
        "reward_days": REWARD_DAYS,
        "counts": {
            "signed_up": len(people),
            "subscribed": sum(1 for p in people if p["status"] != "signed_up"),
            "rewarded": len(granted),
            "months_earned": sum(r.days for r in granted) // REWARD_DAYS,
            "waiting": sum(1 for r in rewards.values() if r.status == "pending"),
        },
        "people": people,
    }
