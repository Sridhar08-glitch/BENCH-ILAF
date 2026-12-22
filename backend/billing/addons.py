"""Add-ons bought on a running subscription: extra cards, and (Professional) an extra for one card.

Both start NOW and are charged in full for the current period (no part-period proration, to keep the rule simple): the owner pays
the add-on's price for the interval of the plan, a payment (and an invoice) is recorded against the current period, and the
add-on then renews with the plan. Removing an add-on never refunds: it stays until the end of the paid period (extra cards: the
new, lower number applies from the next renewal; an extra: it ends at the period end).

With Stripe, the add-on is paid by a one-off Checkout (metadata `addon`); the webhook calls apply_session_addon, which records the
payment (idempotent on the Checkout session) and adds a recurring line to the Stripe subscription so the renewals include it.
"""
import logging

from django.db import transaction
from django.utils import timezone

from ilaf.errors import ApiError, validation_error

from . import checkout
from .models import Extra, Payment, Subscription, SubscriptionExtra
from .services import SOLD_PLAN_CODES, _next_invoice_number, get_subscription, is_live, plan_is_paid

log = logging.getLogger(__name__)

ADDON_KINDS = ("extra_cards", "extra")
MAX_EXTRA_CARDS = 1000


def live_subscription(workspace):
    """The live paid subscription of one of the plans sold today, else 409 no_active_plan."""
    sub = get_subscription(workspace)
    if sub is None or sub.plan_id not in SOLD_PLAN_CODES or not plan_is_paid(sub.plan) or not is_live(workspace):
        raise ApiError("no_active_plan", "There is no paid plan to change.", 409)
    return sub


def extra_card_unit(sub):
    unit = sub.plan.extra_card_price_for(sub.interval)
    if not unit:
        raise ApiError("plan_limit", "Your plan does not offer extra cards.", 403)
    return unit


def whole_quantity(value, name="quantity", low=1):
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= MAX_EXTRA_CARDS:
        raise validation_error({name: ["Enter a whole number of extra cards."]})
    return value


# ---------------------------------------------------------------- recording
def _record_payment(sub, amount, source, session_id, now):
    """The payment (and invoice) of an add-on, dated to the CURRENT period of the subscription."""
    return Payment.objects.create(
        number=_next_invoice_number(now), workspace=sub.workspace, plan=sub.plan, seats=sub.seats_total, amount_minor=amount,
        currency=sub.plan.currency, stripe_session_id=session_id, source=source, period_start=sub.starts_at, period_end=sub.ends_at,
        paid_at=now,
    )


def _existing(session_id):
    return Payment.objects.filter(stripe_session_id=session_id).first() if session_id else None


def renewal_extra_cards(sub):
    """The extra cards the next renewal charges: the number the owner reduced to, else the current number."""
    return sub.extra_cards if sub.extra_cards_next is None else sub.extra_cards_next


def _sync_extra_cards_line(sub):
    """Keep the recurring extra-cards line of the Stripe subscription at the number the next renewal charges."""
    if not sub.stripe_subscription_id:
        return
    quantity = renewal_extra_cards(sub)
    if sub.stripe_extra_cards_item_id:
        checkout.set_item_quantity(sub.stripe_extra_cards_item_id, quantity)
        if quantity <= 0:
            Subscription.objects.filter(pk=sub.pk).update(stripe_extra_cards_item_id="")
    elif quantity > 0:
        item = checkout.add_subscription_item(sub, "extra card", extra_card_unit(sub), quantity)
        if item:
            Subscription.objects.filter(pk=sub.pk).update(stripe_extra_cards_item_id=item)


def add_extra_cards(workspace, quantity, *, source, session_id=None, amount=None):
    """Buy `quantity` more cards now (full price for the current period). Returns (payment, created); idempotent on session_id."""
    existing = _existing(session_id)
    if existing:
        return existing, False
    now = timezone.now()
    with transaction.atomic():
        sub = Subscription.objects.select_for_update().select_related("plan", "workspace").get(workspace=workspace)
        unit = extra_card_unit(sub)
        payment = _record_payment(sub, unit * quantity if amount is None else amount, source, session_id, now)
        sub.extra_cards += quantity
        if sub.extra_cards_next is not None:
            sub.extra_cards_next += quantity
        sub.save(update_fields=["extra_cards", "extra_cards_next", "updated_at"])
    _sync_extra_cards_line(sub)
    return payment, True


def set_next_extra_cards(workspace, number):
    """The owner lowers the extra cards: what is paid for runs to the end of the period, the new number applies from the renewal."""
    sub = live_subscription(workspace)
    if number > sub.extra_cards:
        raise validation_error({"extra_cards": ["Use a number that is not more than you have now. To add cards, buy them."]})
    held = workspace.cards.count()
    if held > sub.plan.max_cards + number:
        raise validation_error({"extra_cards": ["You have more cards than that. Delete a card first, or keep more extra cards."]})
    sub.extra_cards_next = None if number == sub.extra_cards else number
    sub.save(update_fields=["extra_cards_next", "updated_at"])
    _sync_extra_cards_line(sub)
    return sub


# ---------------------------------------------------------------- an extra on one card
def check_extra_buyable(workspace, card, extra_code, interval):
    """Everything that must be true before an extra can be bought for `card`. Returns (sub, extra, interval, price)."""
    from .entitlements import UNIT_EXTRA, card_allows

    sub = live_subscription(workspace)
    if not sub.plan.allow_extras:
        raise ApiError("plan_limit", "Your plan includes every extra or does not sell extras.", 403)
    extra = Extra.objects.filter(code=extra_code, active=True).exclude(kind="base").first() if isinstance(extra_code, str) else None
    if extra is None:
        raise validation_error({"extra_code": ["Choose an extra from the list."]})
    if extra.code in sub.plan.included_codes() or card_allows(card, extra.code):
        raise validation_error({"extra_code": ["This extra is already on this card."]})
    if extra.kind == "limit_pack" and not card_allows(card, UNIT_EXTRA.get(extra.limit_unit, "-")):
        raise validation_error({"extra_code": ["Buy the section this pack belongs to first."]})
    interval = interval or sub.interval
    if interval != sub.interval:
        raise validation_error({"interval": ["Extras are billed together with your plan. Use the same period as your plan."]})
    price = extra.price_for(interval)
    if price is None:
        raise validation_error({"interval": ["This extra is not sold for that period."]})
    return sub, extra, interval, price


def add_card_extra(workspace, card, extra_code, *, source, session_id=None, amount=None):
    """Put an extra on one card now (full price for the current period). Returns (row, payment, created); idempotent on session_id."""
    existing = _existing(session_id)
    if existing:
        return SubscriptionExtra.objects.filter(subscription__workspace=workspace, card=card, extra_id=extra_code).first(), existing, False
    sub, extra, interval, price = check_extra_buyable(workspace, card, extra_code, None)
    now = timezone.now()
    with transaction.atomic():
        sub = Subscription.objects.select_for_update().select_related("plan", "workspace").get(pk=sub.pk)
        payment = _record_payment(sub, price if amount is None else amount, source, session_id, now)
        row = SubscriptionExtra.objects.create(
            subscription=sub, card=card, extra=extra, price_minor=price, currency=extra.currency, interval=interval, started_at=now,
        )
    item = checkout.add_subscription_item(sub, extra.name_en, price)
    if item:
        SubscriptionExtra.objects.filter(pk=row.pk).update(stripe_item_id=item)
    return row, payment, True


def cancel_card_extra(row):
    """Stop an extra at the end of the paid period (what was paid for keeps working until then)."""
    if row.cancelled_at is not None:
        return row
    row.cancelled_at = timezone.now()
    row.ends_at = row.subscription.ends_at
    row.save(update_fields=["cancelled_at", "ends_at"])
    checkout.set_item_quantity(row.stripe_item_id, 0)
    return row


# ---------------------------------------------------------------- Stripe
def apply_session_addon(session):
    """A paid add-on Checkout session (metadata addon = extra_cards | extra). Returns True when it was an add-on."""
    metadata = dict(session.get("metadata") or {})
    kind = metadata.get("addon")
    if kind not in ADDON_KINDS:
        return False
    from cards.models import Card
    from workspaces.models import Workspace

    workspace = Workspace.objects.filter(pk=metadata.get("workspace_id")).first() if _is_uuid(metadata.get("workspace_id")) else None
    if workspace is None or get_subscription(workspace) is None:
        log.warning("Stripe add-on session %s has no usable workspace", session.get("id"))
        return True
    amount = session.get("amount_total")
    if kind == "extra_cards":
        try:
            quantity = int(metadata.get("quantity") or 0)
        except ValueError:
            quantity = 0
        if quantity > 0:
            add_extra_cards(workspace, quantity, source="stripe", session_id=session.get("id"), amount=amount)
        return True
    card = Card.objects.filter(pk=metadata.get("card_id"), workspace=workspace).first() if _is_uuid(metadata.get("card_id")) else None
    if card is None:
        log.warning("Stripe add-on session %s has no usable card", session.get("id"))
        return True
    try:
        add_card_extra(workspace, card, metadata.get("extra_code"), source="stripe", session_id=session.get("id"), amount=amount)
    except ApiError:
        log.exception("Paid add-on %s could not be applied", session.get("id"))
    return True


def _is_uuid(value):
    import uuid

    try:
        uuid.UUID(str(value))
        return True
    except ValueError:
        return False


# ---------------------------------------------------------------- what the workspace can buy
def options_json(workspace):
    """GET workspaces/{ws}/billing/options: what this workspace can buy on its current plan, with prices."""
    from .entitlements import buyable_on_plan, plan_rows
    from .views import plan_json

    sub = get_subscription(workspace)
    live = sub is not None and sub.plan_id in SOLD_PLAN_CODES and plan_is_paid(sub.plan) and is_live(workspace)
    if not live:
        return {
            "live": False, "plan": plan_json(sub.plan) if sub is not None else None, "interval": sub.interval if sub else None,
            "extra_cards": {"offered": False}, "extras": {"allowed": False, "included": [], "cards": []},
        }
    plan = sub.plan
    unit = plan.extra_card_price_for(sub.interval)
    held = workspace.cards.count()
    cards = []
    if plan.allow_extras:
        for card in workspace.cards.order_by("created_at", "id"):
            cards.append({
                "card_id": str(card.id), "name": card.name,
                "bought": [
                    {"id": str(r.id), "code": r.extra_id, "interval": r.interval, "price_minor": r.price_minor, "cancelled": r.cancelled_at is not None,
                     "ends_at": r.ends_at.isoformat().replace("+00:00", "Z") if r.ends_at else None}
                    for r in plan_rows(card)
                ],
                "purchasable": buyable_on_plan(card),
            })
    return {
        "live": True,
        "plan": plan_json(plan),
        "interval": sub.interval,
        "intervals": plan.intervals(),
        "seats": {"per_seat": plan.per_seat, "min": plan.min_seats, "max": plan.max_seats, "current": sub.seats_total},
        "cards": {"per_seat_included": plan.max_cards, "allowed": plan.max_cards * (sub.seats_total if plan.per_seat else 1) + sub.extra_cards, "used": held},
        "extra_cards": {
            "offered": bool(unit), "unit_price_minor": unit, "month_minor": plan.extra_card_month_minor, "year_minor": plan.extra_card_year_minor,
            "bought": sub.extra_cards, "next": sub.extra_cards_next, "max_buy": MAX_EXTRA_CARDS,
        },
        "extras": {
            "allowed": plan.allow_extras,
            "included": "all" if plan.included_all() else plan.included_codes(),
            "cards": cards,
        },
        "ends_at": sub.ends_at.isoformat().replace("+00:00", "Z"),
    }
