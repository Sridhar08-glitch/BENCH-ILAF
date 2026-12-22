"""Event agenda (sessions) and the calendar file (.ics) of an event with its sessions."""
from datetime import timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.utils import timezone

from ilaf.errors import ApiError, validation_error
from ilaf.utils import iso

from .models import EventSession
from .services import _datetime, _text

MAX_SESSIONS = 60
DEFAULT_LENGTH = timedelta(hours=24)  # an event without an end time accepts sessions up to a day after the start


def event_window(event):
    return event.starts_at, (event.ends_at or event.starts_at + DEFAULT_LENGTH)


def session_json(row):
    return {
        "id": str(row.id), "event_id": str(row.event_id), "title": row.title, "description": row.description, "speaker": row.speaker,
        "room": row.room, "starts_at": iso(row.starts_at), "ends_at": iso(row.ends_at), "sort_order": row.sort_order,
    }


def clean_session(event, data, current=None):
    errors, out = {}, {}
    partial = current is not None
    for name, limit, multiline in (("title", 140, False), ("description", 1000, True), ("speaker", 120, False), ("room", 100, False)):
        if name in data or not partial:
            out[name] = _text(data, name, limit, errors, multiline)
    if "title" in out and not out["title"] and "title" not in errors:
        errors["title"] = ["Enter a title."]
    for name in ("starts_at", "ends_at"):
        if name in data or not partial:
            value = _datetime(data.get(name), name, errors)
            if value is None and name not in errors:
                errors[name] = ["Enter when the session starts."] if name == "starts_at" else ["Enter when the session ends."]
            out[name] = value
    if "sort_order" in data or not partial:
        raw = data.get("sort_order", 0)
        if isinstance(raw, bool) or not isinstance(raw, int) or not 0 <= raw <= 1000:
            errors["sort_order"] = ["Use a whole number from 0 to 1000."]
        out["sort_order"] = raw
    starts = out.get("starts_at", current.starts_at if current else None)
    ends = out.get("ends_at", current.ends_at if current else None)
    if starts and ends and not errors:
        low, high = event_window(event)
        if ends <= starts:
            errors["ends_at"] = ["The session must end after it starts."]
        elif starts < low or ends > high:
            errors["starts_at"] = ["The session must be inside the event times."]
    if errors:
        raise validation_error(errors)
    return out


def check_session_limit(event):
    if event.sessions.count() >= MAX_SESSIONS:
        raise ApiError("plan_limit", "An event can have at most 60 sessions.", 403, data={"limit": MAX_SESSIONS})


# ---------------------------------------------------------------- calendar file
def _escape(value):
    text = str(value or "").replace("\r\n", "\n").replace("\r", "\n")
    return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _fold(line):
    """RFC 5545: lines are at most 75 octets; continue on the next line with a leading space (never split a UTF-8 character)."""
    raw = line.encode("utf-8")
    if len(raw) <= 75:
        return [line]
    out, current, size = [], "", 0
    for ch in line:
        width = len(ch.encode("utf-8"))
        if size + width > (75 if not out else 74):
            out.append(current if not out else " " + current)
            current, size = "", 0
        current += ch
        size += width
    out.append(current if not out else " " + current)
    return out


def _utc(value):
    return value.astimezone(ZoneInfo("UTC")).strftime("%Y%m%dT%H%M%SZ")


def _vevent(uid, stamp, starts, ends, title, description="", location="", url=""):
    lines = ["BEGIN:VEVENT", f"UID:{uid}", f"DTSTAMP:{stamp}", f"DTSTART:{_utc(starts)}", f"DTEND:{_utc(ends)}", f"SUMMARY:{_escape(title)}"]
    if description:
        lines.append(f"DESCRIPTION:{_escape(description)}")
    if location:
        lines.append(f"LOCATION:{_escape(location)}")
    if url:
        lines.append(f"URL:{url}")
    lines.append("END:VEVENT")
    return lines


def event_ics(event):
    """An iCalendar file with the event and one entry per session. Times are UTC (no VTIMEZONE needed); text is escaped; CRLF endings."""
    stamp = _utc(timezone.now())
    base = (settings.WEB_BASE_URL or "").rstrip("/")
    url = f"{base}/e/{event.id}"
    place = ", ".join(p for p in (event.location, event.city) if p)
    ends = event.ends_at or event.starts_at + timedelta(hours=1)
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", f"PRODID:-//{settings.PRODUCT_NAME}//Events//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"]
    lines += _vevent(f"event-{event.id}@{settings.PRODUCT_NAME.lower().replace(' ', '')}", stamp, event.starts_at, ends, event.title,
                     event.description, place, url)
    for row in event.sessions.order_by("starts_at", "sort_order", "id"):
        text = "\n".join(p for p in (row.speaker and f"Speaker: {row.speaker}", row.description) if p)
        where = ", ".join(p for p in (row.room, place) if p)
        lines += _vevent(f"session-{row.id}@{settings.PRODUCT_NAME.lower().replace(' ', '')}", stamp, row.starts_at, row.ends_at,
                         f"{event.title}: {row.title}", text, where, url)
    lines.append("END:VCALENDAR")
    folded = []
    for line in lines:
        folded += _fold(line)
    return "\r\n".join(folded) + "\r\n"
