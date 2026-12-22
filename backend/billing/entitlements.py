"""What one card may use: the ONE shared check behind every extra (sections, limits, page styles, footer, analytics).

Who gets what:
* a card of a COMPANY workspace with a live plan (Company or Enterprise): every extra is included, no purchase, no limit
  (COMPANY_LIMITS caps a unit later when staff want that). An unpaid company has nothing (the payment gate stops it earlier).
* a personal card with a live per-card purchase: the base card plus the live CardExtra rows (and their limit packs).
* a personal workspace on a live legacy Personal or Business plan: everything is included while that plan is live (settings
  LEGACY_PLANS_INCLUDE_EXTRAS), so nobody loses a feature they paid for.
* a card of a workspace on one of the plans sold today (Professional, Starter, Team, Enterprise) while the plan is live: mode "plan".
  The plan's included_extras ("all" or a list of codes) are on, and so are the extras bought for that card on the subscription
  (SubscriptionExtra, Professional). "all" means every extra with no limit; a list or a purchased extra carries its own limit.
* a card on the free trial or without any payment: no extras.

Callers use card_allows / limit_for / remaining / require_extra / require_capacity, never the tables.
"""
from django.conf import settings
from django.utils import timezone

from ilaf.errors import ApiError

from .catalogue import BASE_EXTRA_CODE, CARD_PLAN_CODE
from .services import SOLD_PLAN_CODES, _sub_live, get_subscription, grace_delta, is_live, plan_is_paid

# Section kind -> the extra that unlocks it. "hours" and "map" belong to the base card.
SECTION_EXTRA = {
    "video": "video", "products": "products", "booking": "booking", "gallery": "gallery", "event": "event", "team": "team",
}
FEATURE_CODES = ("page_styles", "analytics", "no_footer")
GATED_CODES = tuple(SECTION_EXTRA.values()) + FEATURE_CODES
# Limit unit -> the section extra that carries it.
UNIT_EXTRA = {
    "videos": "video", "products": "products", "bookings": "booking", "photos": "gallery", "events": "event", "people": "team",
}
UNITS = ("buttons",) + tuple(UNIT_EXTRA)
# A cap staff may put on COMPANY cards later: {unit: number}. Empty = unlimited (every extra is included in the company price).
COMPANY_LIMITS = {}

MODES = ("plan", "company", "purchase", "legacy", "trial", "none")


def _now(now=None):
    return now or timezone.now()


def purchase_live(purchase, now=None):
    """A card purchase is live while it is active and today is no later than the paid-until date plus the grace days."""
    if purchase is None or purchase.status != "active" or purchase.paid_until is None:
        return False
    return _now(now) <= purchase.paid_until + grace_delta()


def get_purchase(card):
    from .models import CardPurchase

    return CardPurchase.objects.filter(card_id=card.pk).first()


def legacy_live(workspace, now=None):
    """A personal workspace on a live legacy Personal or Business plan (they are no longer sold, current customers keep them)."""
    if workspace.kind != "personal" or not getattr(settings, "LEGACY_PLANS_INCLUDE_EXTRAS", True):
        return False
    sub = get_subscription(workspace)
    return sub is not None and plan_is_paid(sub.plan) and sub.plan_id != CARD_PLAN_CODE and _sub_live(sub, now)


def plan_sub(workspace, now=None):
    """The live subscription when the workspace is on one of the plans sold today, else None."""
    sub = get_subscription(workspace)
    if sub is not None and sub.plan_id in SOLD_PLAN_CODES and _sub_live(sub, now):
        return sub
    return None


def card_mode(card, now=None):
    """plan | company | purchase | legacy | trial | none (see the module text)."""
    ws = card.workspace
    if plan_sub(ws, now) is not None:
        return "plan"
    if ws.kind == "company":
        return "company" if is_live(ws, now) else "none"
    if purchase_live(get_purchase(card), now):
        return "purchase"
    sub = get_subscription(ws)
    if sub is not None and _sub_live(sub, now):
        if plan_is_paid(sub.plan) and sub.plan_id != CARD_PLAN_CODE:
            return "legacy"
        if not plan_is_paid(sub.plan):
            return "trial"
    return "none"


def card_is_paid(card, now=None):
    return card_mode(card, now) in ("plan", "company", "purchase", "legacy")


def card_is_live(card, now=None):
    """Is this card online? A company card follows its company plan; a personal card follows its own purchase, a legacy plan or
    the free trial (the trial covers the workspace's first card only)."""
    mode = card_mode(card, now)
    if mode in ("plan", "company", "purchase", "legacy"):
        return True
    if mode == "trial":
        first = card.workspace.cards.order_by("created_at", "id").values_list("id", flat=True).first()
        return first == card.id
    return False


def live_rows(card, now=None):
    """The CardExtra rows that count now (paid, started, not ended)."""
    from .models import CardExtra

    now = _now(now)
    purchase = get_purchase(card)
    if not purchase_live(purchase, now):
        return []
    rows = CardExtra.objects.filter(purchase=purchase, started_at__isnull=False).select_related("extra")
    return [r for r in rows if r.ends_at is None or r.ends_at > now]


def plan_rows(card, now=None):
    """The SubscriptionExtra rows that count now for this card (bought, started, not ended, subscription live)."""
    from .models import SubscriptionExtra

    now = _now(now)
    sub = plan_sub(card.workspace, now)
    if sub is None:
        return []
    rows = SubscriptionExtra.objects.filter(subscription=sub, card_id=card.pk).select_related("extra")
    return [r for r in rows if r.is_live(now)]


def card_allows(card, code, now=None):
    """May this card use the extra `code` (video, products, booking, gallery, event, team, page_styles, analytics, no_footer)?"""
    mode = card_mode(card, now)
    if mode == "plan":
        plan = plan_sub(card.workspace, now).plan
        return plan.included_all() or code in plan.included_codes() or any(r.extra_id == code for r in plan_rows(card, now))
    if mode == "company":
        return True
    if mode in ("none", "trial"):
        return False
    if mode == "legacy" or legacy_live(card.workspace, now):
        return True
    return any(r.extra_id == code for r in live_rows(card, now))


def _base_limit():
    from .models import Extra

    base = Extra.objects.filter(code=BASE_EXTRA_CODE).first()
    return base.limit_value if base and base.limit_value else None


def limit_for(card, unit, now=None):
    """The most this card may hold of `unit`: a number, or None for no limit (company and legacy cards, whose own hard caps still apply)."""
    mode = card_mode(card, now)
    if mode == "plan":
        plan = plan_sub(card.workspace, now).plan
        if plan.included_all():
            return COMPANY_LIMITS.get(unit)
        if unit == "buttons":
            return _base_limit()
        from .models import Extra

        included = Extra.objects.filter(code__in=plan.included_codes(), limit_unit=unit).exclude(limit_value=None)
        total = sum(e.limit_value for e in included)
        return total + sum(r.extra.limit_value for r in plan_rows(card, now) if r.extra.limit_unit == unit and r.extra.limit_value is not None)
    if mode == "company":
        return COMPANY_LIMITS.get(unit)
    if mode in ("none", "trial"):
        return None if unit == "buttons" else 0
    if mode == "legacy" or legacy_live(card.workspace, now):
        return None
    if unit == "buttons":
        return _base_limit()
    rows = [r for r in live_rows(card, now) if r.extra.limit_unit == unit and r.extra.limit_value is not None]
    return sum(r.extra.limit_value * r.quantity for r in rows)


def used(card, unit):
    """How much of `unit` the card holds now."""
    if unit == "products":
        return card.products.count()
    if unit == "videos":
        return 1 if card.video else 0
    if unit == "photos":
        return card.gallery_images.count()
    if unit == "events":
        return card.sections.filter(kind="event").count()
    if unit == "bookings":
        from cards.models import BookingSettings

        return 1 if BookingSettings.objects.filter(card=card).exists() else 0
    if unit == "people":
        return sum(len((s.data or {}).get("cards") or []) for s in card.sections.filter(kind="team"))
    if unit == "buttons":
        return card.items.count()
    return 0


def remaining(card, unit, now=None):
    """How many more of `unit` fit (None = no limit)."""
    limit = limit_for(card, unit, now)
    if limit is None:
        return None
    return max(limit - used(card, unit), 0)


def pack_for(unit):
    """The active limit pack that adds to `unit`, or None."""
    from .models import Extra

    return Extra.objects.filter(kind="limit_pack", limit_unit=unit, active=True).order_by("sort_order").first()


def extra_json(extra):
    return {
        "code": extra.code, "name_en": extra.name_en, "name_ar": extra.name_ar, "price_minor": extra.price_minor,
        "price_month_minor": extra.price_month_minor,
        "price_year_minor": extra.price_year_minor if extra.price_year_minor is not None else extra.price_minor,
        "currency": extra.currency, "interval": extra.interval, "limit_value": extra.limit_value, "limit_unit": extra.limit_unit,
    }


def require_extra(card, code):
    """402 extra_required (with the extra) when a paid personal card lacks the extra; 403 plan_limit on the free trial and on
    an unpaid card, which have no extras at all. Company and legacy cards always pass."""
    if card_allows(card, code):
        return
    if card_mode(card) in ("none", "trial"):
        raise ApiError("plan_limit", "Page styles and rich content are part of the paid plans. Upgrade to use them.", 403)
    from .models import Extra

    extra = Extra.objects.filter(code=code).first()
    raise ApiError(
        "extra_required", "This card needs an extra to use this. Add it from Manage extras.", 402,
        data={"extra": code, **(extra_json(extra) if extra else {})},
    )


def require_capacity(card, unit, adding=1, current=None):
    """403 extra_limit (with the pack to buy) when the card has no room for `adding` more of `unit`. `current` replaces the count."""
    limit = limit_for(card, unit)
    if limit is None:
        return
    have = used(card, unit) if current is None else current
    if have + adding <= limit:
        return
    pack = pack_for(unit)
    raise ApiError(
        "extra_limit", "This card has reached the limit of its extra. Buy a pack to add more.", 403,
        data={"unit": unit, "limit": limit, "used": have, "pack": extra_json(pack) if pack else None},
    )


def buyable_on_plan(card, now=None):
    """The extras this card could still buy on its subscription plan (Professional): active, not base, not already held, with the
    price for the subscription's interval. Empty for every other mode."""
    from .models import Extra

    sub = plan_sub(card.workspace, now)
    if sub is None or not sub.plan.allow_extras:
        return []
    held = {r.extra_id for r in plan_rows(card, now)} | set(sub.plan.included_codes())
    out = []
    for extra in Extra.objects.filter(active=True).exclude(kind="base").order_by("sort_order", "code"):
        price = extra.price_for(sub.interval)
        if extra.code in held or price is None:
            continue
        out.append({**extra_json(extra), "interval": sub.interval, "unit_price_minor": price})
    return out


def entitlements_json(card, now=None):
    """What the editor needs: which extras are on, and every limit with its counter and the pack to buy."""
    now = _now(now)
    mode = card_mode(card, now)
    purchase = get_purchase(card)
    sub = plan_sub(card.workspace, now) if mode == "plan" else None
    sells = mode == "purchase" or (sub is not None and sub.plan.allow_extras)
    limits = {}
    for unit in UNITS:
        limit = limit_for(card, unit, now)
        have = used(card, unit)
        pack = pack_for(unit) if sells else None
        limits[unit] = {
            "limit": limit, "used": have, "remaining": None if limit is None else max(limit - have, 0),
            "pack": extra_json(pack) if pack else None,
        }
    paid_until = purchase.paid_until if purchase and purchase.paid_until else None
    if sub is not None:
        paid_until = sub.ends_at
    plan_part = None
    if sub is not None:
        # Only in "plan" mode: the plan, what it includes ("all" or a list of extra codes), what was bought for this card, what can still be bought.
        plan_part = {
            "code": sub.plan_id, "interval": sub.interval, "included": "all" if sub.plan.included_all() else sub.plan.included_codes(),
            "allow_extras": sub.plan.allow_extras,
            "bought": [
                {"id": str(r.id), "code": r.extra_id, "interval": r.interval, "price_minor": r.price_minor, "currency": r.currency,
                 "cancelled": r.cancelled_at is not None, "ends_at": r.ends_at.isoformat().replace("+00:00", "Z") if r.ends_at else None}
                for r in plan_rows(card, now)
            ],
            "purchasable": buyable_on_plan(card, now),
        }
    return {
        "card_id": str(card.id), "mode": mode, "paid": mode in ("plan", "company", "purchase", "legacy"), "live": card_is_live(card, now),
        "unlimited": mode in ("company", "legacy") or (sub is not None and sub.plan.included_all()),
        "extras": {code: card_allows(card, code, now) for code in GATED_CODES},
        "limits": limits,
        "paid_until": paid_until.isoformat().replace("+00:00", "Z") if paid_until else None,
        "plan": plan_part,
    }
