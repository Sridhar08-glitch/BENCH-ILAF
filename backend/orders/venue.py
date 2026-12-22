"""Restaurant and cafe mode: the venue settings of a card, order types, tables, the daily ticket number, table requests and opening hours.

A card is in "shop" mode unless the owner switched it to "restaurant" (StoreSettings.venue_mode). In shop mode nothing here changes how an order
is placed. Pure helpers (is_open_at, time_in_window, hhmm_ok) take plain data so they can be tested without a database."""
import re
from datetime import datetime, timedelta, timezone as dt_tz
from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from ilaf.errors import ApiError, validation_error
from ilaf.utils import clean_line, iso

MODES = ("shop", "restaurant")
ORDER_TYPES = ("delivery", "dine_in", "pickup")
TAGS = ("vegetarian", "vegan", "halal", "gluten_free", "dairy_free", "nut_free", "spicy", "new", "popular", "chef_special")
MAX_TAGS = 6
MAX_PREP = 240
SERVICE_NOTE_MAX = 200
TABLE_GAP_SECONDS = 30
KITCHEN_QUIET_MINUTES = 10
DEFAULT_TIMEZONE = "Asia/Qatar"
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
BOOLS = ("dine_in_enabled", "pickup_enabled", "delivery_enabled", "table_ordering", "call_waiter_enabled", "enforce_hours")
REQUEST_KINDS = ("call_waiter", "bill")


# ---------------------------------------------------------------- tags
def clean_tags(raw, errors, key="tags"):
    """A list of up to six distinct tags from the fixed list, in the order given."""
    if raw is None:
        return []
    if not isinstance(raw, list) or not all(isinstance(t, str) for t in raw):
        errors[key] = ["Tags must be a list."]
        return []
    out = []
    for tag in raw:
        if tag not in TAGS:
            errors[key] = ["Choose tags from the list."]
            return []
        if tag not in out:
            out.append(tag)
    if len(out) > MAX_TAGS:
        errors[key] = ["Choose up to 6 tags."]
        return []
    return out


# ---------------------------------------------------------------- opening hours (pure)
def hhmm_ok(value):
    return isinstance(value, str) and bool(TIME_RE.match(value))


def _minutes(hhmm):
    return int(hhmm[:2]) * 60 + int(hhmm[3:])


def _window(day):
    """(start, end) minutes of a day's window, or None when closed. An end at or before the start runs past midnight."""
    if not isinstance(day, dict) or day.get("closed") or not hhmm_ok(day.get("open")) or not hhmm_ok(day.get("close")):
        return None
    return _minutes(day["open"]), _minutes(day["close"])


def _day_entry(days, weekday):
    return next((d for d in days or [] if isinstance(d, dict) and d.get("d") == weekday), None)


def _inside(window, minute, spill):
    start, end = window
    if end > start:
        return not spill and start <= minute < end
    if end == start:
        return not spill  # the same time twice: open all day
    return (minute < end) if spill else (minute >= start)


def _local(moment, tzname):
    try:
        return moment.astimezone(ZoneInfo(tzname or DEFAULT_TIMEZONE))
    except Exception:
        return moment.astimezone(dt_tz.utc)


def _minute_in_hours(days, local, minute):
    today = _window(_day_entry(days, local.weekday()))
    if today and _inside(today, minute, False):
        return True
    yesterday = _window(_day_entry(days, (local.weekday() - 1) % 7))
    return bool(yesterday and yesterday[1] < yesterday[0] and _inside(yesterday, minute, True))


def is_open_at(days, tzname, moment):
    """True or False for the opening hours (the hours section's `days` and time zone) at `moment`; None when there are no hours.
    A window that ends after midnight also covers the early hours of the next day."""
    if not days:
        return None
    local = _local(moment, tzname)
    return _minute_in_hours(days, local, local.hour * 60 + local.minute)


def time_in_window(days, tzname, hhmm, moment):
    """Is the wall-clock time `hhmm` inside the opening window of the card's today? True when there are no hours."""
    if not days:
        return True
    return _minute_in_hours(days, _local(moment, tzname), _minutes(hhmm))


def hours_of(card):
    """(days, timezone) of the card's switched-on hours section, or (None, DEFAULT_TIMEZONE)."""
    section = card.sections.filter(kind="hours", on=True).first()
    if section is None or not isinstance(section.data, dict):
        return None, DEFAULT_TIMEZONE
    return section.data.get("days") or None, section.data.get("timezone") or DEFAULT_TIMEZONE


def open_now(card, moment=None):
    """True/False from the card's hours section, None when the card has none."""
    days, tzname = hours_of(card)
    return is_open_at(days, tzname, moment or timezone.now())


def local_day(card, moment=None):
    """The calendar day of the card (its hours time zone, else Qatar): the day a ticket number belongs to."""
    _, tzname = hours_of(card)
    return _local(moment or timezone.now(), tzname).date()


def day_start(card, moment=None):
    """The start of the card's current local day as an aware datetime."""
    _, tzname = hours_of(card)
    local = _local(moment or timezone.now(), tzname)
    return datetime(local.year, local.month, local.day, tzinfo=local.tzinfo)


# ---------------------------------------------------------------- settings
def is_restaurant(row):
    return getattr(row, "venue_mode", "shop") == "restaurant"


def settings_fields(row):
    """The venue part of the owner's store settings."""
    return {
        "venue_mode": row.venue_mode, "dine_in_enabled": bool(row.dine_in_enabled), "pickup_enabled": bool(row.pickup_enabled),
        "delivery_enabled": bool(row.delivery_enabled), "table_ordering": bool(row.table_ordering),
        "call_waiter_enabled": bool(row.call_waiter_enabled), "prep_time_minutes": row.prep_time_minutes,
        "service_note": row.service_note, "enforce_hours": bool(row.enforce_hours),
    }


def public_fields(row):
    """What the public card and the checkout may know. `open_now` is null when the card has no hours section."""
    if not is_restaurant(row):
        return {"venue_mode": "shop"}
    return {**settings_fields(row), "open_now": open_now(row.card)}


def clean_into(data, current, out, errors):
    """Merge the venue fields of an owner's body (flat keys) over the current row into `out`; fields not sent keep their value."""
    out.update({k: getattr(current, k) for k in ("venue_mode", "prep_time_minutes", "service_note") + BOOLS})
    if "venue_mode" in data:
        if data["venue_mode"] in MODES:
            out["venue_mode"] = data["venue_mode"]
        else:
            errors["venue_mode"] = ["Choose shop or restaurant."]
    for name in BOOLS:
        if name in data:
            if isinstance(data[name], bool):
                out[name] = data[name]
            else:
                errors[name] = ["Must be on or off."]
    if "prep_time_minutes" in data:
        raw = data["prep_time_minutes"]
        if raw is None or raw == "":
            raw = 0
        if isinstance(raw, int) and not isinstance(raw, bool) and 0 <= raw <= MAX_PREP:
            out["prep_time_minutes"] = raw
        else:
            errors["prep_time_minutes"] = ["Enter a whole number of minutes from 0 to 240."]
    if "service_note" in data:
        raw = data["service_note"]
        if raw is None:
            raw = ""
        if not isinstance(raw, str):
            errors["service_note"] = ["Must be text."]
        elif len(raw.strip()) > SERVICE_NOTE_MAX:
            errors["service_note"] = ["Keep it to 200 characters."]
        else:
            try:
                out["service_note"] = clean_line(raw, SERVICE_NOTE_MAX)
            except Exception:
                errors["service_note"] = ["Enter plain text."]
    if "venue_mode" not in errors and out["venue_mode"] == "restaurant" and not (out["dine_in_enabled"] or out["pickup_enabled"] or out["delivery_enabled"]):
        errors["venue_mode"] = ["Switch on at least one of dine-in, pickup or delivery."]


# ---------------------------------------------------------------- tables
def resolve_table(card, code):
    """The active table of this card with this code, else None."""
    from cards.models import Table

    if not isinstance(code, str) or not code.strip() or len(code) > 12:
        return None
    return Table.objects.filter(card=card, code=code.strip().lower(), active=True).first()


def clean_table_name(raw, errors, key="name"):
    if not isinstance(raw, str):
        errors[key] = ["Give the table a name such as T5."]
        return ""
    try:
        name = clean_line(raw, 20)
    except Exception:
        errors[key] = ["Use up to 20 characters."]
        return ""
    if not name and key not in errors:
        errors[key] = ["Give the table a name such as T5."]
    return name


# ---------------------------------------------------------------- order types
def pickup_time_of(card, data, moment=None):
    """The pickup time asked for: "" for as soon as ready, else HH:MM inside today's opening hours."""
    raw = data.get("pickup_time")
    if raw in (None, "", "asap"):
        return ""
    if not hhmm_ok(raw):
        raise validation_error({"pickup_time": ["Choose a time such as 18:30, or as soon as ready."]})
    days, tzname = hours_of(card)
    if not time_in_window(days, tzname, raw, moment or timezone.now()):
        raise validation_error({"pickup_time": ["This time is outside the opening hours."]})
    return raw


def resolve_order_type(card, row, data):
    """(order_type, table) for an order. Shop mode: always delivery (a body asking for another type is refused). Restaurant mode checks
    what the venue allows; dine-in needs the table code of the QR menu, the table active and belonging to this card."""
    asked = data.get("order_type")
    if not is_restaurant(row):
        if asked not in (None, "", "delivery"):
            raise validation_error({"order_type": ["This shop does not offer that."]})
        return "delivery", None
    if asked in (None, ""):
        asked = "delivery" if row.delivery_enabled else "pickup" if row.pickup_enabled else "dine_in"
    if asked not in ORDER_TYPES:
        raise validation_error({"order_type": ["Choose dine-in, pickup or delivery."]})
    if asked == "delivery" and not row.delivery_enabled:
        raise validation_error({"order_type": ["This venue does not deliver."]})
    if asked == "pickup" and not row.pickup_enabled:
        raise validation_error({"order_type": ["This venue does not offer pickup."]})
    if asked == "dine_in":
        if not row.dine_in_enabled or not row.table_ordering:
            raise validation_error({"order_type": ["Ordering at the table is not available here."]})
        table = resolve_table(card, data.get("table"))
        if table is None:
            raise validation_error({"table": ["This table is not available. Scan the code on your table again."]})
        return "dine_in", table
    return asked, None


def check_open_for(card, row, order_type, moment=None):
    """With the owner's "only during opening hours" switch on, dine-in and pickup orders are refused while the card is closed."""
    if is_restaurant(row) and row.enforce_hours and order_type in ("dine_in", "pickup"):
        if open_now(card, moment) is False:
            raise ApiError("venue_closed_hours", "The venue is closed right now. Please order during opening hours.", 409)


def check_table_gap(table, moment=None):
    """One order per table in 30 seconds. The table row is locked, so two phones at one table cannot both pass."""
    from cards.models import Table

    from .models import Order

    Table.objects.select_for_update().filter(pk=table.pk).first()
    since = (moment or timezone.now()) - timedelta(seconds=TABLE_GAP_SECONDS)
    if Order.objects.filter(table=table, created_at__gte=since).exists():
        raise ApiError("table_busy", "An order was just sent from this table. Please wait a moment before sending another.", 429)


def next_ticket(card, moment=None):
    """The next ticket number of the card's day (1, 2, 3 ...). The counter row is raised by an UPDATE inside the order's transaction."""
    from cards.models import TicketCounter

    day = local_day(card, moment)
    with transaction.atomic():
        row, _ = TicketCounter.objects.get_or_create(card=card, day=day, defaults={"last": 0})
        TicketCounter.objects.filter(pk=row.pk).update(last=F("last") + 1)
        row.refresh_from_db()
    return row.last


# ---------------------------------------------------------------- table requests
def open_request(card, table, kind):
    """A diner asks for the waiter or the bill. One open request per table and kind: asking again returns the open one. -> (request, created)"""
    from cards.models import Table, TableRequest

    with transaction.atomic():
        Table.objects.select_for_update().filter(pk=table.pk).first()
        existing = TableRequest.objects.filter(table=table, kind=kind, status="open").first()
        if existing:
            return existing, False
        return TableRequest.objects.create(card=card, table=table, table_name=table.name, kind=kind), True


def request_json(req):
    return {
        "id": str(req.id), "table_id": str(req.table_id) if req.table_id else None, "table_name": req.table_name, "kind": req.kind,
        "status": req.status, "created_at": iso(req.created_at), "handled_at": iso(req.handled_at),
    }


def table_json(table):
    return {
        "id": str(table.id), "name": table.name, "code": table.code, "order": table.order, "active": table.active,
        "created_at": iso(table.created_at),
    }


# ---------------------------------------------------------------- statuses and the order's venue part
RESTAURANT_STATUS = {"new": "received", "confirmed": "preparing", "ready": "ready", "delivered": "served", "cancelled": "cancelled"}


def status_word(status):
    """The restaurant wording of an order status (the kitchen and the buyer's page use it)."""
    return RESTAURANT_STATUS.get(status, status)


def order_fields(order):
    """The venue keys of an order's JSON. Empty for shop orders and old orders, so their answers keep their shape."""
    if order.order_type == "delivery" and order.ticket_number is None:
        return {}
    return {
        "order_type": order.order_type, "table_id": str(order.table_id) if order.table_id else None, "table_name": order.table_name,
        "ticket_number": order.ticket_number, "pickup_time": order.pickup_time,
    }


def kitchen_recently_open(row, moment=None):
    seen = getattr(row, "kitchen_seen_at", None)
    return bool(seen and (moment or timezone.now()) - seen < timedelta(minutes=KITCHEN_QUIET_MINUTES))
