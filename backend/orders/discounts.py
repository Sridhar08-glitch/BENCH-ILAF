"""Discount codes of a card: what the owner may create, how a code is checked against a basket, and how its use is counted."""
import re
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db.models import F, Q
from django.utils import timezone

from ilaf.errors import ApiError, validation_error

from .models import DiscountCode

MAX_CODES_PER_CARD = 50
MAX_MONEY = Decimal("9999999.99")
CODE_RE = re.compile(r"^[A-Z0-9]{3,20}$")
CENT = Decimal("0.01")


def _money(value):
    return f"{Decimal(value).quantize(CENT)}"


def normalise_code(raw):
    """The code as stored (upper case, no spaces around it), or None when it is not 3 to 20 letters and digits."""
    if not isinstance(raw, str):
        return None
    code = raw.strip().upper()
    return code if CODE_RE.match(code) else None


def code_json(row):
    """The owner's view of a code."""
    return {
        "id": str(row.id), "code": row.code, "kind": row.kind, "value": _money(row.value), "min_order": _money(row.min_order),
        "expires_on": row.expires_on.isoformat() if row.expires_on else None, "max_uses": row.max_uses, "used": row.used,
        "on": row.on, "created_at": row.created_at.isoformat(),
    }


def _decimal(raw):
    if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
        return None
    try:
        value = Decimal(str(raw).strip()).quantize(CENT, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        return None
    return value if value.is_finite() else None


def clean_code_input(data, card, current=None):
    """Check what the owner sent. On create every field has a default except code and value; on update only sent keys change."""
    data = data if isinstance(data, dict) else {}
    creating = current is None
    errors, out = {}, {}
    if creating or "code" in data:
        code = normalise_code(data.get("code"))
        if code is None:
            errors["code"] = ["Use 3 to 20 letters or digits for the code."]
        elif DiscountCode.objects.filter(card=card, code=code).exclude(pk=current.pk if current else None).exists():
            errors["code"] = ["You already have a code with this name."]
        else:
            out["code"] = code
    kind = data.get("kind", current.kind if current else "percent")
    if kind not in ("percent", "fixed"):
        errors["kind"] = ["Choose percent or a fixed amount."]
        kind = None
    if creating or "value" in data or "kind" in data:
        value = _decimal(data["value"]) if "value" in data else (current.value if current else None)
        if kind is None:
            pass
        elif value is None or value <= 0 or value > MAX_MONEY:
            errors["value"] = ["Enter how much the code takes off."]
        elif kind == "percent" and not Decimal("1") <= value <= Decimal("90"):
            errors["value"] = ["A percent code takes off between 1 and 90 percent."]
        else:
            out["value"] = value
        if kind:
            out["kind"] = kind
    if "min_order" in data:
        raw = data["min_order"]
        value = Decimal("0") if raw in (None, "") else _decimal(raw)
        if value is None or value < 0 or value > MAX_MONEY:
            errors["min_order"] = ["Enter an amount, or 0 for none."]
        else:
            out["min_order"] = value
    if "expires_on" in data:
        raw = data["expires_on"]
        if raw in (None, ""):
            out["expires_on"] = None
        else:
            try:
                day = date.fromisoformat(raw) if isinstance(raw, str) else None
            except ValueError:
                day = None
            if day is None or len(raw) != 10:
                errors["expires_on"] = ["Use the form YYYY-MM-DD."]
            elif creating and day < timezone.localdate():
                errors["expires_on"] = ["The last day cannot be in the past."]
            else:
                out["expires_on"] = day
    if "max_uses" in data:
        raw = data["max_uses"]
        if raw in (None, ""):
            out["max_uses"] = None
        elif isinstance(raw, int) and not isinstance(raw, bool) and 1 <= raw <= 1_000_000:
            out["max_uses"] = raw
        else:
            errors["max_uses"] = ["Enter a whole number of uses, or leave it empty for no limit."]
    if "on" in data:
        if isinstance(data["on"], bool):
            out["on"] = data["on"]
        else:
            errors["on"] = ["Must be on or off."]
    if errors:
        raise validation_error(errors)
    return out


def discount_for(row, subtotal):
    """What the code takes off a subtotal: a percent of it, or the fixed amount; never more than the subtotal itself."""
    subtotal = Decimal(subtotal)
    if row.kind == "percent":
        off = (subtotal * Decimal(row.value) / Decimal(100)).quantize(CENT, rounding=ROUND_HALF_UP)
    else:
        off = Decimal(row.value).quantize(CENT)
    return max(Decimal("0"), min(off, subtotal))


def _invalid():
    return ApiError("invalid_discount_code", "This discount code is not valid.", 400, {"discount_code": ["This discount code is not valid."]})


def usable_code(card, raw, subtotal, lock=False):
    """The code row for a basket whose items cost `subtotal`. Unknown, switched off, expired and used-up codes all answer the same
    error, so nobody can learn which codes exist; a code that needs a bigger basket says so."""
    code = normalise_code(raw)
    if code is None:
        raise _invalid()
    rows = DiscountCode.objects.select_for_update() if lock else DiscountCode.objects
    row = rows.filter(card=card, code=code).first()
    if row is None or not row.on:
        raise _invalid()
    if row.expires_on and row.expires_on < timezone.localdate():
        raise _invalid()
    if row.max_uses is not None and row.used >= row.max_uses:
        raise _invalid()
    if row.min_order and Decimal(subtotal) < row.min_order:
        raise ApiError(
            "discount_below_minimum", "Add more to your basket to use this code.", 400,
            {"discount_code": ["Add more to your basket to use this code."]}, data={"min_order": _money(row.min_order)},
        )
    return row


def take_use(row):
    """Count one use, only while the cap still has room. One UPDATE decides, so two buyers cannot both take the last use."""
    taken = DiscountCode.objects.filter(pk=row.pk).filter(Q(max_uses__isnull=True) | Q(used__lt=F("max_uses"))).update(used=F("used") + 1)
    if not taken:
        raise _invalid()


def apply_to_order(card, data, subtotal):
    """(code, amount) for the code a buyer typed at checkout, counting the use; ("", 0) when no code was sent.
    Call inside the order's transaction so a failed order does not use up the code."""
    raw = data.get("discount_code")
    if raw in (None, ""):
        return "", Decimal("0")
    row = usable_code(card, raw, subtotal, lock=True)
    take_use(row)
    return row.code, discount_for(row, subtotal)


def give_back_use(order):
    """A cancelled order returns the use of its code, never below zero. The order's status can only become cancelled once (a finished
    order cannot change status), so the caller reaches this once per order. Returns True when a use was given back."""
    if not order.discount_code or order.card_id is None:
        return False
    return bool(DiscountCode.objects.filter(card_id=order.card_id, code=order.discount_code, used__gt=0).update(used=F("used") - 1))
