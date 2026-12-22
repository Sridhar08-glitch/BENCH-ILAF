"""Buying a card on its own: the price of a card with its extras, the purchase, its payment, renewal, and adding or removing an extra.

One CardPurchase per card, each with its own renewal date. Prices are snapshots (CardPurchase.price_minor, CardExtra.price_minor):
a change in the catalogue reaches an existing buyer at the next renewal (`refresh_snapshots`). Personal workspaces only; company
and Enterprise cards have everything included (see billing/entitlements.py).
"""
import logging
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

from ilaf.errors import ApiError, validation_error
from ilaf.utils import iso

from . import purchase_checkout
from .catalogue import BASE_EXTRA_CODE, CARD_PLAN_CODE, seed
from .entitlements import UNIT_EXTRA, purchase_live
from .models import CardExtra, CardPurchase, Extra, Payment, Plan, Subscription
from .services import _existing_payment, _next_invoice_number, _sub_live, add_period, get_subscription, grace_delta, plan_is_paid

log = logging.getLogger(__name__)

MAX_PACK_QUANTITY = 20
YEAR = timedelta(days=365)


# ---------------------------------------------------------------- the catalogue as the buyer sees it
def base_extra():
    row = Extra.objects.filter(code=BASE_EXTRA_CODE).first()
    if row is None:
        seed()
        row = Extra.objects.get(code=BASE_EXTRA_CODE)
    return row


def buyable_extras():
    """The active extras a personal card can add (everything but the base card)."""
    return Extra.objects.filter(active=True, applies_to="personal").exclude(kind="base")


def catalogue_json(extra):
    return {
        "code": extra.code, "name_en": extra.name_en, "name_ar": extra.name_ar,
        "description_en": extra.description_en, "description_ar": extra.description_ar, "kind": extra.kind,
        "price_minor": extra.price_minor, "price_month_minor": extra.price_month_minor,
        "price_year_minor": extra.price_year_minor if extra.price_year_minor is not None else extra.price_minor,
        "currency": extra.currency, "interval": extra.interval,
        "limit_value": extra.limit_value, "limit_unit": extra.limit_unit, "applies_to": extra.applies_to,
        "active": extra.active, "sort_order": extra.sort_order,
    }


def parse_selection(raw, existing=()):
    """[{code, quantity?}] (or plain codes) -> [(Extra, quantity)], refusing anything that is not for sale. A limit pack needs
    the extra it enlarges, in the same order or already on the card (`existing` = codes the card already has)."""
    if raw in (None, ""):
        raw = []
    if not isinstance(raw, list):
        raise validation_error({"extras": ["Send the extras as a list."]})
    if len(raw) > 30:
        raise validation_error({"extras": ["Too many extras."]})
    picked, seen = [], set()
    for entry in raw:
        code = entry if isinstance(entry, str) else (entry or {}).get("code") if isinstance(entry, dict) else None
        qty = 1 if isinstance(entry, str) else (entry.get("quantity", 1) if isinstance(entry, dict) else 1)
        if not isinstance(code, str) or not isinstance(qty, int) or isinstance(qty, bool):
            raise validation_error({"extras": ["Each extra needs a code and a whole quantity."]})
        extra = buyable_extras().filter(code=code).first()
        if extra is None:
            raise validation_error({"extras": ["One of the extras is not for sale."]})
        if code in seen:
            raise validation_error({"extras": ["Each extra can be chosen once. Use the quantity for packs."]})
        seen.add(code)
        top = MAX_PACK_QUANTITY if extra.kind == "limit_pack" else 1
        if not 1 <= qty <= top:
            raise validation_error({"extras": ["A section or feature is chosen once. A pack can be chosen up to 20 times."]})
        picked.append((extra, qty))
    have = set(existing) | {e.code for e, _ in picked if e.kind != "limit_pack"}
    units = {e.limit_unit for c in have for e in [Extra.objects.filter(code=c).first()] if e is not None and e.kind in ("section", "feature")}
    for extra, _ in picked:
        if extra.kind == "limit_pack" and extra.limit_unit not in units:
            raise validation_error({"extras": ["A pack needs the extra it adds to. Choose that extra too."]})
    return picked


def quote(selection, base=None):
    """The price of one card with these extras, at today's catalogue prices."""
    base = base or base_extra()
    lines = [{
        "code": base.code, "name_en": base.name_en, "name_ar": base.name_ar, "kind": "base", "quantity": 1,
        "unit_price_minor": base.price_minor, "total_minor": base.price_minor, "interval": base.interval,
    }]
    for extra, qty in selection:
        lines.append({
            "code": extra.code, "name_en": extra.name_en, "name_ar": extra.name_ar, "kind": extra.kind, "quantity": qty,
            "unit_price_minor": extra.price_minor, "total_minor": extra.price_minor * qty, "interval": extra.interval,
        })
    return {
        "lines": lines, "currency": base.currency, "interval": base.interval,
        "total_minor": sum(l["total_minor"] for l in lines),
        "recurring_total_minor": sum(l["total_minor"] for l in lines if l["interval"] == "year"),
    }


# ---------------------------------------------------------------- the purchase row
def card_plan():
    plan = Plan.objects.filter(code=CARD_PLAN_CODE).first()
    if plan is None:
        seed()
        plan = Plan.objects.get(code=CARD_PLAN_CODE)
    return plan


def live_extra_rows(purchase, now=None):
    now = now or timezone.now()
    return [r for r in purchase.extras.select_related("extra") if r.started_at and (r.ends_at is None or r.ends_at > now)]


def pending_extra_rows(purchase):
    return list(purchase.extras.select_related("extra").filter(started_at__isnull=True))


def period_total(purchase, rows=None, now=None):
    """What one renewal charges at the snapshot prices: the base card plus the live paid recurring extras."""
    rows = live_extra_rows(purchase, now) if rows is None else rows
    return purchase.price_minor + sum(r.price_minor * r.quantity for r in rows if not r.complimentary and r.extra.interval == "year")


def prorate(amount_minor, purchase, now=None):
    """The part of `amount_minor` that covers the rest of the paid period (a 365-day year)."""
    now = now or timezone.now()
    if purchase.paid_until is None:
        return amount_minor
    left = min(max(purchase.paid_until - now, timedelta(0)), YEAR)
    return int(round(amount_minor * (left / YEAR)))


@transaction.atomic
def create_purchase(workspace, card, selection):
    """Make (or reuse a waiting) purchase for `card` with the chosen extras as pending rows. The prices are fixed now."""
    base = base_extra()
    purchase = CardPurchase.objects.select_for_update().filter(card=card).first()
    if purchase is not None and purchase_live(purchase):
        raise validation_error({"card_id": ["This card is already paid for. Use Manage extras to change it."]})
    if purchase is None:
        purchase = CardPurchase.objects.create(
            workspace=workspace, card=card, card_name=card.name[:120], status="pending", price_minor=base.price_minor,
            currency=base.currency, interval=base.interval,
        )
    else:
        purchase.price_minor, purchase.currency, purchase.interval = base.price_minor, base.currency, base.interval
        purchase.card_name = card.name[:120]
        purchase.status = "pending" if purchase.paid_until is None else purchase.status
        purchase.save()
        purchase.extras.filter(started_at__isnull=True).delete()
    for extra, qty in selection:
        CardExtra.objects.create(purchase=purchase, extra=extra, quantity=qty, price_minor=extra.price_minor, currency=extra.currency)
    return purchase


def checkout_lines(purchase):
    """[(code, label, unit amount, quantity)] for the Stripe checkout: the base card, then the extras still waiting for payment."""
    base = base_extra()
    lines = [(base.code, base.name_en, purchase.price_minor, 1)]
    for row in pending_extra_rows(purchase):
        lines.append((row.extra.code, row.extra.name_en, row.price_minor, row.quantity))
    return lines


def activate_purchase(
    purchase, *, session_id=None, invoice_id=None, amount_minor=None, currency=None, source="stripe", period=None, extend=True,
):
    """Record a payment for a card and (with `extend`) grant or extend its paid period. Returns (payment, created).

    Idempotent on the Stripe session and invoice ids: the same event delivered twice returns the first payment. A new period
    starts from the old end while it is still running (grace days included), else from now; `period` (start, end) is the
    period Stripe invoiced. With extend=False (an invoice for an extra added mid-period) only the payment is recorded."""
    existing = _existing_payment(session_id, invoice_id)
    if existing:
        return existing, False
    now = timezone.now()
    try:
        with transaction.atomic():
            p = CardPurchase.objects.select_for_update().get(pk=purchase.pk)
            running = p.status == "active" and p.paid_until is not None and now <= p.paid_until + grace_delta()
            renewing = p.started_at is not None
            if extend:
                if renewing and not period and source != "stripe":
                    refresh_snapshots(p, push=False)  # a price change reaches the buyer at the renewal
                rows_after = [r for r in p.extras.select_related("extra") if r.ends_at is None or r.ends_at > now]
                total = period_total(p, rows_after) if amount_minor is None else amount_minor
                if period:
                    start, end = period
                    if running and p.paid_until - start > timedelta(minutes=1):
                        start = p.paid_until  # never overlap a period that is still running
                        end = add_period(start, p.interval)
                else:
                    start = p.paid_until if running else now
                    end = add_period(start, p.interval)
                if amount_minor is None and p.credit_minor and source != "stripe":
                    used = min(p.credit_minor, total)
                    total -= used
                    p.credit_minor -= used
                if source == "stripe":
                    p.credit_minor = 0  # Stripe already took the credit off the invoice
                p.status = "active"
                p.started_at = p.started_at or now
                p.paid_until = end
                p.payment_failed_at = None
                p.failed_invoice_id = ""
                p.save()
                p.extras.filter(started_at__isnull=True).update(started_at=now)
            else:
                start, end = now, p.paid_until or now
                total = amount_minor or 0
            payment = Payment.objects.create(
                number=_next_invoice_number(now), workspace=p.workspace, plan=card_plan(), seats=1, amount_minor=total,
                currency=currency or p.currency, stripe_session_id=session_id, stripe_invoice_id=invoice_id, source=source,
                card_purchase=p, period_start=start, period_end=end, paid_at=now,
            )
    except IntegrityError:
        existing = _existing_payment(session_id, invoice_id)
        if existing:
            return existing, False
        raise
    sync_workspace_subscription(purchase.workspace)
    return payment, True


def refresh_snapshots(purchase, push=True):
    """Take today's catalogue prices as the prices of the next period (called before a renewal). Complimentary rows stay free.
    With `push` the new prices are also given to the Stripe subscription. Returns True when something changed."""
    base = base_extra()
    changed = False
    if purchase.price_minor != base.price_minor:
        purchase.price_minor = base.price_minor
        purchase.save(update_fields=["price_minor", "updated_at"])
        changed = True
        if push and purchase.stripe_item_id:
            purchase_checkout.update_item_price(purchase.stripe_item_id, base.price_minor, base.currency, base.interval)
    for row in live_extra_rows(purchase):
        if row.complimentary or row.price_minor == row.extra.price_minor:
            continue
        row.price_minor = row.extra.price_minor
        row.save(update_fields=["price_minor"])
        changed = True
        if push and row.stripe_item_id:
            purchase_checkout.update_item_price(row.stripe_item_id, row.price_minor, row.currency, purchase.interval)
    return changed


def link_stripe(purchase, customer=None, subscription=None):
    """Remember the Stripe customer and subscription of a card, and the id of each line item (so a price or an extra can change later)."""
    fields = {}
    if customer:
        fields["stripe_customer_id"] = customer
    if subscription:
        fields.update(stripe_subscription_id=subscription, auto_renew=True, cancel_at_period_end=False)
    if fields:
        CardPurchase.objects.filter(pk=purchase.pk).update(**fields)
    if subscription:
        ids = purchase_checkout.item_ids(subscription)
        base_ids = ids.get(BASE_EXTRA_CODE)
        if base_ids:
            CardPurchase.objects.filter(pk=purchase.pk).update(stripe_item_id=base_ids[0])
        for row in purchase.extras.filter(stripe_item_id=""):
            found = ids.get(row.extra_id)
            if found:
                CardExtra.objects.filter(pk=row.pk).update(stripe_item_id=found.pop(0))


def sync_workspace_subscription(workspace):
    """Keep the workspace's Subscription row (used by the billing page and the staff screens) in step with its card purchases:
    it is created for a personal workspace that has none, and moved to the Card plan when its free trial or an old plan has
    ended. A live legacy Personal or Business plan, and a live free trial, are left alone."""
    if workspace.kind != "personal":
        return
    live = [p for p in CardPurchase.objects.filter(workspace=workspace, status="active").exclude(paid_until=None) if purchase_live(p)]
    if not live:
        return
    ends = max(p.paid_until for p in live)
    starts = min(p.started_at or p.paid_until for p in live)
    plan = card_plan()
    sub = get_subscription(workspace)
    if sub is None:
        Subscription.objects.create(workspace=workspace, plan=plan, status="active", seats_total=1, starts_at=starts, ends_at=ends)
        return
    if sub.plan_id == CARD_PLAN_CODE:
        Subscription.objects.filter(pk=sub.pk).update(status="active", starts_at=starts, ends_at=max(ends, sub.ends_at) if sub.status == "active" else ends)
    elif not _sub_live(sub):
        Subscription.objects.filter(pk=sub.pk).update(plan=plan, status="active", seats_total=1, starts_at=starts, ends_at=ends)


# ---------------------------------------------------------------- adding and removing an extra
def _require_active(purchase):
    if not purchase_live(purchase):
        raise validation_error({"card_id": ["Pay for this card first, then add extras."]})


def _has_section_for(purchase, extra):
    unit = extra.limit_unit
    return any(r.extra.kind in ("section", "feature") and r.extra.limit_unit == unit for r in live_extra_rows(purchase))


def add_extra(purchase, code, quantity=1, source=None):
    """Add an extra to a paid card: it works at once, and the part of the year that is left is charged now. Returns
    (row, payment or None, charged_minor)."""
    _require_active(purchase)
    extra = buyable_extras().filter(code=code).first()
    if extra is None:
        raise validation_error({"code": ["This extra is not for sale."]})
    if not isinstance(quantity, int) or isinstance(quantity, bool):
        raise validation_error({"quantity": ["The quantity must be a whole number."]})
    top = MAX_PACK_QUANTITY if extra.kind == "limit_pack" else 1
    if not 1 <= quantity <= top:
        raise validation_error({"quantity": ["A section or feature is chosen once. A pack can be chosen up to 20 times."]})
    live = live_extra_rows(purchase)
    if extra.kind != "limit_pack" and any(r.extra_id == extra.code for r in live):
        raise validation_error({"code": ["This card already has this extra."]})
    if extra.kind == "limit_pack" and not _has_section_for(purchase, extra):
        raise validation_error({"code": ["A pack needs the extra it adds to. Add that extra first."]})
    now = timezone.now()
    unit_total = extra.price_minor * quantity
    recurring = extra.interval == "year"
    charge = prorate(unit_total, purchase, now) if recurring else unit_total
    item_id = ""
    from .checkout import dev_activation_enabled

    if purchase.stripe_subscription_id and not dev_activation_enabled():
        item_id = purchase_checkout.add_item(purchase, extra.code, extra.name_en, extra.price_minor, quantity)
    elif not dev_activation_enabled():
        raise ApiError("payments_unavailable", "Payments are not configured yet.", 503)
    with transaction.atomic():
        row = CardExtra.objects.create(
            purchase=purchase, extra=extra, quantity=quantity, price_minor=extra.price_minor, currency=extra.currency,
            started_at=now, stripe_item_id=item_id,
        )
        payment = None
        if not item_id:  # no Stripe subscription (development): record the prorated charge ourselves
            payment = Payment.objects.create(
                number=_next_invoice_number(now), workspace=purchase.workspace, plan=card_plan(), seats=1, amount_minor=charge,
                currency=purchase.currency, source=source or "dev", card_purchase=purchase, period_start=now,
                period_end=purchase.paid_until, paid_at=now,
            )
    return row, payment, charge


def remove_extra(purchase, code):
    """Take an extra (with its packs) off a paid card. It stops working at once; the unused part of the year is credited to the
    next renewal (Stripe: on the next invoice). Content already on the card stays, but nothing new can be added.
    Returns (removed codes, credit_minor)."""
    _require_active(purchase)
    now = timezone.now()
    rows = [r for r in live_extra_rows(purchase) if r.extra_id == code and not r.ends_at]
    if not rows:
        raise validation_error({"code": ["This card does not have this extra."]})
    target = rows[0].extra
    if target.kind in ("section", "feature") and target.limit_unit:
        rows += [r for r in live_extra_rows(purchase) if r.extra.kind == "limit_pack" and r.extra.limit_unit == target.limit_unit and r not in rows]
    credit = 0
    from .checkout import dev_activation_enabled

    for row in rows:
        if row.stripe_item_id and not dev_activation_enabled():
            purchase_checkout.remove_item(row.stripe_item_id)
    with transaction.atomic():
        for row in rows:
            part = prorate(row.price_minor * row.quantity, purchase, now) if (row.extra.interval == "year" and not row.complimentary) else 0
            row.ends_at = now
            row.credit_minor = part
            row.save(update_fields=["ends_at", "credit_minor"])
            credit += part
        if credit and not purchase.stripe_subscription_id:
            CardPurchase.objects.filter(pk=purchase.pk).update(credit_minor=purchase.credit_minor + credit)
    return sorted({r.extra_id for r in rows}), credit


def set_auto_renew(purchase, on):
    """Switch the renewal of one card on or off (the period already paid for keeps running)."""
    if not purchase.stripe_subscription_id:
        raise validation_error({"auto_renew": ["This card does not renew by card payment."]})
    purchase_checkout.set_cancel_at_period_end(purchase.stripe_subscription_id, not on)
    CardPurchase.objects.filter(pk=purchase.pk).update(cancel_at_period_end=not on)


# ---------------------------------------------------------------- JSON
def extra_row_json(row, now=None):
    now = now or timezone.now()
    live = bool(row.started_at and (row.ends_at is None or row.ends_at > now))
    return {
        "code": row.extra_id, "name_en": row.extra.name_en, "name_ar": row.extra.name_ar, "kind": row.extra.kind,
        "quantity": row.quantity, "unit_price_minor": row.price_minor, "total_minor": row.price_minor * row.quantity,
        "currency": row.currency, "limit_value": row.extra.limit_value, "limit_unit": row.extra.limit_unit,
        "complimentary": row.complimentary, "started_at": iso(row.started_at), "ends_at": iso(row.ends_at), "live": live,
        "pending": row.started_at is None,
    }


def purchase_json(purchase, now=None):
    now = now or timezone.now()
    rows = list(purchase.extras.select_related("extra"))
    live = [r for r in rows if r.started_at and (r.ends_at is None or r.ends_at > now)]
    base = base_extra()
    next_total = base.price_minor + sum(
        r.extra.price_minor * r.quantity for r in live if not r.complimentary and r.extra.interval == "year" and r.extra.active
    )
    is_live = purchase_live(purchase, now)
    renews = purchase.paid_until if (purchase.auto_renew and not purchase.cancel_at_period_end) else None
    return {
        "id": str(purchase.id), "workspace_id": str(purchase.workspace_id),
        "card_id": str(purchase.card_id) if purchase.card_id else None, "card_name": purchase.card.name if purchase.card_id else purchase.card_name,
        "status": purchase.status, "live": is_live, "started_at": iso(purchase.started_at), "paid_until": iso(purchase.paid_until),
        "grace_ends_at": iso(purchase.paid_until + grace_delta()) if purchase.paid_until else None,
        "renews_at": iso(renews), "auto_renew": bool(purchase.auto_renew), "cancel_at_period_end": bool(purchase.cancel_at_period_end),
        "payment_failed": purchase.payment_failed_at is not None, "currency": purchase.currency, "interval": purchase.interval,
        "base": {"code": base.code, "name_en": base.name_en, "name_ar": base.name_ar, "price_minor": purchase.price_minor},
        "extras": [extra_row_json(r, now) for r in rows if r.started_at is None or r.ends_at is None or r.ends_at > now],
        "total_minor": period_total(purchase, live, now),
        "next_renewal_total_minor": next_total,
        "price_will_change": next_total != period_total(purchase, live, now),
        "credit_minor": purchase.credit_minor,
        "invoices": [invoice_json(p) for p in purchase.payments.order_by("-paid_at")[:20]],
    }


def invoice_json(p):
    return {
        "id": str(p.id), "number": p.number, "amount_minor": p.amount_minor, "currency": p.currency, "plan_code": p.plan_id,
        "paid_at": iso(p.paid_at), "card_purchase_id": str(p.card_purchase_id) if p.card_purchase_id else None,
        "card_id": str(p.card_purchase.card_id) if p.card_purchase_id and p.card_purchase.card_id else None,
        "period_start": iso(p.period_start), "period_end": iso(p.period_end),
    }
