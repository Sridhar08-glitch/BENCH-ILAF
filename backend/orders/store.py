"""Store settings of a card: reading, checking what an owner sends, and the rules place_order applies."""
import re
from decimal import Decimal, InvalidOperation
from urllib.parse import urlsplit

from rest_framework.exceptions import ValidationError as DRFValidationError

from ilaf.errors import ApiError, validation_error
from ilaf.utils import clean_line

from . import venue
from .models import Order

MAX_MONEY = Decimal("9999999.99")
NOTE_MAX = 200
DEFAULT_CLOSED = "This shop is not taking orders right now."
MAX_INSTAGRAM_POSTS = 6
_IG_HOSTS = {"instagram.com", "www.instagram.com"}
_IG_PATH = re.compile(r"^/(?:[A-Za-z0-9._]{1,30}/)?(p|reel|tv)/([A-Za-z0-9_-]{5,30})/?$")
BAD_POST = "Enter a link to an Instagram post or reel, like https://www.instagram.com/p/ABC123/."


def normalise_instagram_post(raw):
    """https://www.instagram.com/p/<code>/ (or /reel/<code>/) for an accepted post address, else None."""
    if not isinstance(raw, str):
        return None
    try:
        parts = urlsplit(raw.strip())
        host = (parts.hostname or "").lower()
        port = parts.port
    except ValueError:
        return None
    if parts.scheme != "https" or host not in _IG_HOSTS or port not in (None, 443) or parts.username or parts.password:
        return None
    m = _IG_PATH.match(parts.path)
    if not m:
        return None
    kind = "reel" if m.group(1) == "reel" else "p"
    return f"https://www.instagram.com/{kind}/{m.group(2)}/"


def _money(value):
    return f"{Decimal(value).quantize(Decimal('0.01'))}"


def settings_of(card):
    """The card's StoreSettings row, or an unsaved default one (no fee, no minimum, open)."""
    from cards.models import StoreSettings

    return StoreSettings.objects.filter(card=card).first() or StoreSettings(card=card)


def settings_json(row):
    """Owner's view."""
    return {
        "delivery_fee": _money(row.delivery_fee), "min_order": _money(row.min_order), "pickup_only": bool(row.pickup_only),
        "checkout_note": row.checkout_note, "closed": bool(row.closed), "closed_message": row.closed_message,
        "instagram_posts": list(row.instagram_posts or []), **venue.settings_fields(row),
    }


def public_json(row):
    """What the checkout needs. The fee is 0 for a pickup-only shop. A restaurant adds a `venue` block (a shop's answer keeps its shape)."""
    restaurant = venue.is_restaurant(row)
    extra = {"venue": venue.public_fields(row)} if restaurant else {}
    pickup_only = bool(row.pickup_only) and not restaurant  # a restaurant chooses its order types in the venue block
    return {**extra,
        "delivery_fee": "0.00" if pickup_only else _money(row.delivery_fee), "min_order": _money(row.min_order),
        "pickup_only": pickup_only, "note": row.checkout_note, "closed": bool(row.closed),
        "closed_message": (row.closed_message or DEFAULT_CLOSED) if row.closed else "",
        "instagram_posts": list(row.instagram_posts or []),
    }


def _amount(data, name, errors):
    raw = data.get(name)
    if raw in (None, ""):
        return Decimal("0")
    if isinstance(raw, bool):
        errors[name] = ["Enter an amount, or 0 for none."]
        return None
    try:
        value = Decimal(str(raw)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        errors[name] = ["Enter an amount, or 0 for none."]
        return None
    if not value.is_finite() or value < 0 or value > MAX_MONEY:
        errors[name] = ["Enter an amount, or 0 for none."]
        return None
    return value


def clean_settings(data, current):
    """Merge what the owner sent over the current values. Raises a validation error on a bad field."""
    data = data if isinstance(data, dict) else {}
    errors = {}
    out = {
        "delivery_fee": current.delivery_fee, "min_order": current.min_order, "pickup_only": current.pickup_only,
        "checkout_note": current.checkout_note, "closed": current.closed, "closed_message": current.closed_message,
        "instagram_posts": list(current.instagram_posts or []),
    }
    for name in ("delivery_fee", "min_order"):
        if name in data:
            value = _amount(data, name, errors)
            if value is not None:
                out[name] = value
    for name in ("pickup_only", "closed"):
        if name in data:
            if isinstance(data[name], bool):
                out[name] = data[name]
            else:
                errors[name] = ["Must be on or off."]
    for name in ("checkout_note", "closed_message"):
        if name in data:
            raw = data[name]
            if raw is None:
                raw = ""
            if not isinstance(raw, str):
                errors[name] = ["Must be text."]
            elif len(raw.strip()) > NOTE_MAX:
                errors[name] = ["Keep it to 200 characters."]
            else:
                try:
                    out[name] = clean_line(raw, NOTE_MAX)
                except DRFValidationError as exc:
                    errors[name] = [str(m) for m in exc.detail]
    if "instagram_posts" in data:
        raw = data["instagram_posts"]
        if raw is None:
            raw = []
        if not isinstance(raw, list):
            errors["instagram_posts"] = ["Must be a list of links."]
        else:
            posts = []
            for item in raw:
                url = normalise_instagram_post(item)
                if url is None:
                    errors["instagram_posts"] = [BAD_POST]
                    break
                if url not in posts:
                    posts.append(url)
            else:
                if len(posts) > MAX_INSTAGRAM_POSTS:
                    errors["instagram_posts"] = ["You can show up to 6 Instagram posts."]
                else:
                    out["instagram_posts"] = posts
    venue.clean_into(data, current, out, errors)
    if errors:
        raise validation_error(errors)
    return out


def apply_rules(card, subtotal, data, digital_only=False, order_type="delivery"):
    """Check the shop is open and the subtotal reaches the minimum; answer (delivery_fee, address_kept). A cart of only digital goods
    and memberships has nothing to deliver: no fee, no address (the shop's closed switch and minimum order still apply).
    A restaurant's dine-in order has no minimum, no fee and no address; its pickup order has no fee and no address."""
    row = settings_of(card)
    if row.closed:
        raise ApiError("store_closed", "This shop is not taking orders right now.", 409, data={"message": row.closed_message or None})
    if order_type == "dine_in":
        return Decimal("0"), False
    if row.min_order and subtotal < row.min_order:
        raise ApiError(
            "below_minimum_order", "The order is below the shop's minimum.", 400, {"items": ["The order is below the shop's minimum."]},
            data={"min_order": _money(row.min_order)},
        )
    if digital_only or order_type == "pickup" or (row.pickup_only and not venue.is_restaurant(row)):
        return Decimal("0"), False
    return Decimal(row.delivery_fee), True


# ---------------------------------------------------------------- the sales report
REPORT_DAYS = (7, 30, 90)
TOP_PRODUCTS = 5


def sales_report(orders_qs, days, today=None):
    """Numbers for the last `days` days (today included) from an orders queryset. Revenue counts every order that is not cancelled.
    Days are UTC days, like the export's date filters."""
    from collections import defaultdict
    from datetime import datetime, time, timedelta, timezone as dt_tz

    today = today or datetime.now(dt_tz.utc).date()
    first = today - timedelta(days=days - 1)
    start = datetime.combine(first, time.min, tzinfo=dt_tz.utc)
    rows = list(orders_qs.filter(created_at__gte=start).only("status", "total", "items", "created_at", "currency"))
    by_status = {key: 0 for key, _ in Order.STATUSES}
    per_day = {(first + timedelta(days=i)).isoformat(): Decimal("0") for i in range(days)}
    products = defaultdict(lambda: {"title": "", "qty": 0, "revenue": Decimal("0")})
    revenue, live, currencies = Decimal("0"), 0, defaultdict(int)
    for order in rows:
        by_status[order.status] = by_status.get(order.status, 0) + 1
        currencies[order.currency] += 1
        if order.status == "cancelled":
            continue
        live += 1
        revenue += order.total
        day = order.created_at.astimezone(dt_tz.utc).date().isoformat()
        if day in per_day:
            per_day[day] += order.total
        for line in order.items:
            row = products[line.get("product_id") or line.get("title", "")]
            row["title"] = line.get("title", "")
            row["qty"] += int(line.get("qty", 0))
            row["revenue"] += Decimal(str(line.get("unit_price", "0"))) * int(line.get("qty", 0))
    top = sorted(products.items(), key=lambda kv: (-kv[1]["qty"], -kv[1]["revenue"], kv[1]["title"]))[:TOP_PRODUCTS]
    return {
        "days": days, "from": first.isoformat(), "to": today.isoformat(),
        "currency": max(currencies, key=currencies.get) if currencies else None,
        "orders": len(rows), "counted_orders": live, "revenue": _money(revenue),
        "average_order": _money(revenue / live) if live else "0.00",
        "by_status": by_status,
        "per_day": [{"date": d, "revenue": _money(v)} for d, v in per_day.items()],
        "top_products": [
            {"product_id": pid, "title": r["title"], "qty": r["qty"], "revenue": _money(r["revenue"])} for pid, r in top
        ],
    }
