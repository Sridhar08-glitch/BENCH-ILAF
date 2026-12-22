"""Loyalty points: a ledger per card and customer (phone key), earned when an order is delivered, spent at checkout as money off.

Rules: points are earned once per order, on the order's total, only when it reaches `delivered` (a cancelled order earns nothing and
earned points are never taken back). A buyer may spend one reward per order ("use_points"), not together with a discount code. The
points are taken in the order's own transaction under a lock on the card, so two orders cannot spend the same points and the balance
cannot go negative. A cancelled order gives its points back once. The owner can adjust a balance by hand; every line is kept."""
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import Sum

from ilaf.errors import validation_error
from ilaf.utils import clean_line, iso

from .models import POINTS_CODE, LoyaltyEntry, Order, ShopAutomation, phone_key

CENT = Decimal("0.01")
MAX_MONEY = Decimal("9999999.99")
MAX_POINTS = 1_000_000


def automation_of(card):
    """The card's ShopAutomation row, or an unsaved default one."""
    return ShopAutomation.objects.filter(card=card).first() or ShopAutomation(card=card)


def balance(card_id, key):
    if not key:
        return 0
    return LoyaltyEntry.objects.filter(card_id=card_id, phone_key=key).aggregate(t=Sum("points"))["t"] or 0


def points_for_total(row, total):
    """Whole points earned for money spent (rounded down)."""
    return int((Decimal(total) * Decimal(row.points_per_unit)).to_integral_value(rounding=ROUND_DOWN))


def reward_amount(row, subtotal):
    return max(Decimal("0"), min(Decimal(row.reward_value).quantize(CENT), Decimal(subtotal)))


def check_json(card, phone):
    """The answer of the public loyalty check. The same shape for every phone, known or not: balance 0 when unknown."""
    row = automation_of(card)
    key = phone_key(phone) if isinstance(phone, str) else ""
    bal = balance(card.pk, key) if row.loyalty_enabled and len(key) >= 6 else 0
    return {
        "enabled": bool(row.loyalty_enabled), "balance": bal,
        "can_redeem": bool(row.loyalty_enabled and row.reward_points and bal >= row.reward_points),
        "reward_value": f"{Decimal(row.reward_value).quantize(CENT)}", "reward_points": row.reward_points,
    }


def take_for_order(card, subtotal, key):
    """Inside the order transaction: lock the card, check the balance and answer (points, discount) for one reward."""
    from cards.models import Card

    Card.objects.select_for_update().filter(pk=card.pk).first()  # one buyer at a time per card
    row = automation_of(card)
    if not row.loyalty_enabled or not row.reward_points:
        raise validation_error({"use_points": ["Points cannot be used on this shop."]})
    if len(key) < 6 or balance(card.pk, key) < row.reward_points:
        raise validation_error({"use_points": ["You do not have enough points yet."]})
    return row.reward_points, reward_amount(row, subtotal)


def record_redeem(order):
    """After the order exists: write the spend line."""
    if order.points_used:
        LoyaltyEntry.objects.create(
            workspace_id=order.workspace_id, card_id=order.card_id, phone_key=order.phone_key, order=order,
            points=-order.points_used, reason="redeem", note=order.number,
        )


def give_back_points(order):
    """A cancelled order returns the points it spent, once (a unique line per order). True when they were returned."""
    if not order.points_used or order.card_id is None:
        return False
    try:
        with transaction.atomic():
            LoyaltyEntry.objects.create(
                workspace_id=order.workspace_id, card_id=order.card_id, phone_key=order.phone_key, order=order,
                points=order.points_used, reason="refund", note=order.number,
            )
    except IntegrityError:
        return False
    return True


def earn_for_order(order):
    """Points for a delivered order, once. Returns the points added (0 when none: loyalty off, cancelled, no phone, already done)."""
    if order.status != "delivered" or order.card_id is None or not order.phone_key:
        return 0
    row = automation_of(order.card)
    if not row.loyalty_enabled:
        return 0
    points = points_for_total(row, order.total)
    if points <= 0:
        return 0
    try:
        with transaction.atomic():
            LoyaltyEntry.objects.create(
                workspace_id=order.workspace_id, card_id=order.card_id, phone_key=order.phone_key, order=order,
                points=points, reason="earn", note=order.number,
            )
    except IntegrityError:
        return 0
    return points


def adjust(workspace, card, key, points, note, user):
    """The owner adds or takes points by hand, never below zero. Returns the new balance."""
    from cards.models import Card

    if isinstance(points, bool) or not isinstance(points, int) or points == 0 or abs(points) > MAX_POINTS:
        raise validation_error({"points": ["Enter a whole number of points, plus or minus."]})
    note = clean_line(note or "", 120) if isinstance(note, str) or note is None else ""
    if not note:
        raise validation_error({"note": ["Write the reason."]})
    with transaction.atomic():
        Card.objects.select_for_update().filter(pk=card.pk).first()
        now = balance(card.pk, key)
        if now + points < 0:
            raise validation_error({"points": ["The balance cannot go below zero."]})
        LoyaltyEntry.objects.create(
            workspace=workspace, card=card, phone_key=key, points=points, reason="adjust", note=note, by_user=user,
        )
    return now + points


def entry_json(e):
    return {
        "id": str(e.id), "points": e.points, "reason": e.reason, "note": e.note, "order_number": e.order.number if e.order_id else None,
        "by": (e.by_user.full_name or e.by_user.email) if e.by_user_id else None,
        "created_at": iso(e.created_at),
    }


def order_points(order):
    """What the buyer's status page and e-mail tell about points of one order."""
    row = automation_of(order.card) if order.card_id else None
    if row is None or not (row.loyalty_enabled or order.points_used):
        return None
    earned = LoyaltyEntry.objects.filter(order=order, reason="earn").aggregate(t=Sum("points"))["t"]
    pending = None
    if earned is None and order.status not in Order.FINAL_STATUSES and row.loyalty_enabled:
        pending = points_for_total(row, order.total)
    return {
        "earned": earned, "pending": pending or None, "used": order.points_used,
        "balance": balance(order.card_id, order.phone_key),
    }


# ---------------------------------------------------------------- owner settings
def _dec(raw, errors, name, lo, hi, message):
    if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
        errors[name] = [message]
        return None
    try:
        value = Decimal(str(raw).strip()).quantize(CENT, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        errors[name] = [message]
        return None
    if not value.is_finite() or value < lo or value > hi:
        errors[name] = [message]
        return None
    return value


def sentence_data(row):
    return {"points_per_unit": f"{Decimal(row.points_per_unit).quantize(CENT)}", "reward_points": row.reward_points,
            "reward_value": f"{Decimal(row.reward_value).quantize(CENT)}"}


def settings_json(row):
    return {
        "loyalty_enabled": bool(row.loyalty_enabled), **sentence_data(row),
        "basket_reminders_enabled": bool(row.basket_reminders_enabled),
        "followup_enabled": bool(row.followup_enabled), "followup_text": row.followup_text,
        "followup_discount_code": row.followup_discount_code,
    }


def clean_settings(data, current, card):
    """Merge what the owner sent over the current values; raises a validation error on a bad field."""
    from .automation import MAX_FOLLOWUP_TEXT
    from .discounts import normalise_code
    from .models import DiscountCode

    data = data if isinstance(data, dict) else {}
    errors = {}
    out = {
        "loyalty_enabled": current.loyalty_enabled, "points_per_unit": current.points_per_unit,
        "reward_points": current.reward_points, "reward_value": current.reward_value,
        "basket_reminders_enabled": current.basket_reminders_enabled, "followup_enabled": current.followup_enabled,
        "followup_text": current.followup_text, "followup_discount_code": current.followup_discount_code,
    }
    for name in ("loyalty_enabled", "basket_reminders_enabled", "followup_enabled"):
        if name in data:
            if isinstance(data[name], bool):
                out[name] = data[name]
            else:
                errors[name] = ["Must be on or off."]
    if "points_per_unit" in data:
        value = _dec(data["points_per_unit"], errors, "points_per_unit", Decimal("0.01"), Decimal("1000"), "Enter how many points each 1 spent earns.")
        if value is not None:
            out["points_per_unit"] = value
    if "reward_value" in data:
        value = _dec(data["reward_value"], errors, "reward_value", Decimal("0.01"), MAX_MONEY, "Enter how much one reward takes off.")
        if value is not None:
            out["reward_value"] = value
    if "reward_points" in data:
        raw = data["reward_points"]
        if isinstance(raw, int) and not isinstance(raw, bool) and 1 <= raw <= MAX_POINTS:
            out["reward_points"] = raw
        else:
            errors["reward_points"] = ["Enter how many points one reward costs."]
    if "followup_text" in data:
        raw = data["followup_text"]
        if raw is None:
            raw = ""
        if not isinstance(raw, str) or len(raw.strip()) > MAX_FOLLOWUP_TEXT:
            errors["followup_text"] = ["Keep it to 300 characters."]
        else:
            try:
                out["followup_text"] = clean_line(raw, MAX_FOLLOWUP_TEXT)
            except Exception:
                errors["followup_text"] = ["Use plain text."]
    if "followup_discount_code" in data:
        raw = data["followup_discount_code"]
        if raw in (None, ""):
            out["followup_discount_code"] = ""
        else:
            code = normalise_code(raw)
            if code is None or not DiscountCode.objects.filter(card=card, code=code).exists():
                errors["followup_discount_code"] = ["Choose one of your discount codes."]
            else:
                out["followup_discount_code"] = code
    if errors:
        raise validation_error(errors)
    return out
