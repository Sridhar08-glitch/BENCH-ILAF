"""Events: the rules (limits, validation, registration) kept apart from the views."""
import secrets
from datetime import timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.core import signing
from django.core.exceptions import ValidationError as DjangoValidation
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import ValidationError as DRFValidationError

from ilaf.errors import ApiError, validation_error
from ilaf.utils import clean_line, clean_multiline, iso
from leads import workflow
from leads.models import Lead

from .models import Event, EventRegistration

# How many upcoming events a workspace may hold at once, by workspace kind (free and personal spaces: 1; companies, Enterprise
# included: 20). The one place to change the numbers.
UPCOMING_LIMITS = {"personal": 1, "company": 20}


def upcoming_limit(workspace):
    return UPCOMING_LIMITS.get(workspace.kind, UPCOMING_LIMITS["personal"])


def is_upcoming(event, now=None):
    now = now or timezone.now()
    return (event.ends_at or event.starts_at) >= now


def upcoming_qs(workspace, now=None):
    now = now or timezone.now()
    return Event.objects.filter(workspace=workspace).filter(Q(ends_at__gte=now) | Q(ends_at__isnull=True, starts_at__gte=now))


def check_limit(workspace, exclude=None):
    qs = upcoming_qs(workspace)
    if exclude is not None:
        qs = qs.exclude(pk=exclude.pk)
    limit = upcoming_limit(workspace)
    if qs.count() >= limit:
        raise ApiError("plan_limit", "You have reached the number of upcoming events your plan allows.", 403, data={"limit": limit})


def _datetime(value, name, errors):
    if value in (None, ""):
        return None
    try:
        return serializers.DateTimeField().run_validation(value)
    except DRFValidationError:
        errors[name] = ["Enter a valid date and time."]
        return None


def _text(data, name, limit, errors, multiline=False):
    raw = data.get(name)
    if raw is None:
        return ""
    if not isinstance(raw, str):
        errors[name] = ["Must be text."]
        return ""
    try:
        return clean_multiline(raw, limit) if multiline else clean_line(raw, limit)
    except DRFValidationError as exc:
        errors[name] = [str(m) for m in exc.detail]
        return ""


DEFAULT_TIMEZONE = "Asia/Qatar"


def valid_timezone(name):
    """True for a real IANA zone name such as "Asia/Qatar" (checked against the zoneinfo database)."""
    if not isinstance(name, str) or not name or len(name) > 64 or name.startswith("/") or ".." in name:
        return False
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return False
    return True


def clean_event(data, current=None):
    """The fields of a create (all required ones) or an update (only what was sent). Returns {field: value}."""
    errors, out = {}, {}
    partial = current is not None
    for name, limit, multiline in (("title", 140, False), ("description", 4000, True), ("location", 160, False), ("city", 60, False)):
        if name in data or not partial:
            out[name] = _text(data, name, limit, errors, multiline)
    if "title" in out and not out["title"] and "title" not in errors:
        errors["title"] = ["Enter a title."]
    if "country" in data or not partial:
        country = str(data.get("country") or "").strip().upper()
        if country and (len(country) != 2 or not country.isalpha()):
            errors["country"] = ["Use a two-letter country code."]
        out["country"] = country
    if "starts_at" in data or not partial:
        starts = _datetime(data.get("starts_at"), "starts_at", errors)
        if starts is None and "starts_at" not in errors:
            errors["starts_at"] = ["Enter when the event starts."]
        out["starts_at"] = starts
    if "ends_at" in data or not partial:
        out["ends_at"] = _datetime(data.get("ends_at"), "ends_at", errors)
    starts = out.get("starts_at", current.starts_at if current else None)
    ends = out.get("ends_at", current.ends_at if current else None)
    if starts and ends and ends < starts and "ends_at" not in errors:
        errors["ends_at"] = ["The event cannot end before it starts."]
    if "timezone" in data or not partial:
        zone = data.get("timezone") or DEFAULT_TIMEZONE
        if not valid_timezone(zone):
            errors["timezone"] = ["Choose a valid time zone, for example Asia/Qatar."]
        out["timezone"] = zone
    if "public" in data or not partial:
        value = data.get("public", True)
        if not isinstance(value, bool):
            errors["public"] = ["Must be true or false."]
        out["public"] = value
    if "directory_enabled" in data or not partial:
        value = data.get("directory_enabled", False)
        if not isinstance(value, bool):
            errors["directory_enabled"] = ["Must be true or false."]
        out["directory_enabled"] = value
    if "reminders_enabled" in data or not partial:
        value = data.get("reminders_enabled", True)
        if not isinstance(value, bool):
            errors["reminders_enabled"] = ["Must be true or false."]
        out["reminders_enabled"] = value
    if "capacity" in data or not partial:
        raw = data.get("capacity")
        if raw in (None, ""):
            out["capacity"] = None
        elif isinstance(raw, bool) or not isinstance(raw, int) or not 1 <= raw <= 100000:
            errors["capacity"] = ["Use a whole number from 1 to 100000, or leave it empty."]
        else:
            out["capacity"] = raw
    if errors:
        raise validation_error(errors)
    return out


CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I, so a code read out at the door is not mistaken
CODE_LENGTH = 8
FOLLOW_UP_GAP = timedelta(hours=24)
FOLLOW_UP_MAX = 1000
UNSUB_SALT = "events.followup.unsubscribe"


def new_code():
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def normalise_code(value):
    """What the door staff typed or pasted, as a stored code: spaces and dashes dropped, upper case."""
    return "".join(ch for ch in str(value or "").upper() if ch.isalnum())


def event_json(event, *, owner=False, now=None):
    count = event.registrations.count()
    data = {
        "id": str(event.id), "workspace_id": str(event.workspace_id), "title": event.title, "description": event.description,
        "starts_at": iso(event.starts_at), "ends_at": iso(event.ends_at), "timezone": event.timezone, "location": event.location, "city": event.city,
        "country": event.country, "capacity": event.capacity,
        "spots_left": None if event.capacity is None else max(0, event.capacity - count),
        "directory_enabled": event.directory_enabled,
    }
    if owner:
        data.update({
            "public": event.public, "registration_count": count, "upcoming": is_upcoming(event, now), "created_at": iso(event.created_at),
            "checked_in_count": event.registrations.filter(checked_in_at__isnull=False).count(),
            "follow_up_sent_at": iso(event.follow_up_sent_at), "follow_up_count": event.follow_up_count,
            "reminders_enabled": event.reminders_enabled, "session_count": event.sessions.count(),
        })
    return data


def registration_json(row):
    return {
        "id": str(row.id), "event_id": str(row.event_id), "name": row.name, "email": row.email, "phone": row.phone, "company": row.company,
        "note": row.note, "consented": row.consented_at is not None, "consented_at": iso(row.consented_at),
        "lead_id": str(row.lead_id) if row.lead_id else None, "created_at": iso(row.created_at),
        "checkin_code": row.checkin_code, "checked_in_at": iso(row.checked_in_at), "directory_opt_in": row.directory_opt_in,
    }


def clean_registration(data):
    errors = {}
    name = _text(data, "name", 120, errors)
    email = _text(data, "email", 254, errors).lower()
    phone = _text(data, "phone", 40, errors)
    company = _text(data, "company", 120, errors)
    note = _text(data, "note", 1000, errors, multiline=True)
    if not name and "name" not in errors:
        errors["name"] = ["Enter your name."]
    if not email and "email" not in errors:
        errors["email"] = ["Enter your email address."]
    elif email and "email" not in errors:
        try:
            serializers.EmailField().run_validation(email)
        except DRFValidationError:
            errors["email"] = ["Enter a valid email address."]
    opt_in = data.get("directory_opt_in", False)
    if not isinstance(opt_in, bool):
        errors["directory_opt_in"] = ["Must be true or false."]
    if errors:
        raise validation_error(errors)
    return {"name": name, "email": email, "phone": phone, "company": company, "note": note, "directory_opt_in": opt_in}


def register(event, data, card=None):
    """Register one person. Returns (registration, created). The same e-mail again answers with the first registration."""
    fields = clean_registration(data)
    opt_in = fields.pop("directory_opt_in") and event.directory_enabled  # no tick is kept when the directory is off
    with transaction.atomic():
        locked = Event.objects.select_for_update().get(pk=event.pk)
        existing = EventRegistration.objects.filter(event=locked, email__iexact=fields["email"]).first()
        if existing is not None:
            return existing, False
        if locked.capacity is not None and locked.registrations.count() >= locked.capacity:
            raise validation_error({"event": ["This event is full."]})
        now = timezone.now()
        lead = Lead.objects.create(
            card=card, workspace_id=locked.workspace_id, card_name=(card.name if card else "")[:120], source="event",
            event_name=locked.title[:120], consented_at=now, **fields,
        )
        row = None
        for _ in range(5):  # a clash of two random codes is very rare; draw again
            try:
                with transaction.atomic():
                    row = EventRegistration.objects.create(event=locked, consented_at=now, lead=lead, checkin_code=new_code(), directory_opt_in=opt_in, **fields)
                break
            except IntegrityError:
                continue
        if row is None:
            raise ApiError("server_busy", "Could not finish your registration. Try again.", 503)
    try:
        workflow.note_created(lead)
    except Exception:  # the lead timeline must never lose a registration
        pass
    return row, True


def csv_rows(event):
    yield ["registered_at", "name", "email", "phone", "company", "note", "consented_at", "checkin_code", "checked_in_at"]
    for row in event.registrations.order_by("created_at", "id").iterator(chunk_size=500):
        yield [iso(row.created_at), row.name, row.email, row.phone, row.company, row.note, iso(row.consented_at) or "", row.checkin_code, iso(row.checked_in_at) or ""]


# ---------------------------------------------------------------- check-in
def find_by_code(event, code):
    """The registration of `event` with this code. A code that belongs to another event answers with a clear message."""
    clean = normalise_code(code)
    if not clean:
        raise validation_error({"code": ["Enter the check-in code."]})
    row = EventRegistration.objects.filter(event=event, checkin_code=clean).first()
    if row is not None:
        return row
    if EventRegistration.objects.filter(checkin_code=clean).exclude(event=event).exists():
        raise ApiError("not_found", "This code is for a different event.", 404)
    raise ApiError("not_found", "No one has this check-in code.", 404)


def check_in(event, code):
    """Mark the person as arrived. Idempotent: a second scan keeps the first time. Returns (registration, first_time)."""
    row = find_by_code(event, code)
    if row.checked_in_at is not None:
        return row, False
    now = timezone.now()
    # One UPDATE decides who is first, so two scans at the same moment cannot both count as the first one.
    first = bool(EventRegistration.objects.filter(pk=row.pk, checked_in_at__isnull=True).update(checked_in_at=now))
    row.refresh_from_db(fields=["checked_in_at"])
    return row, first


def undo_check_in(event, code):
    row = find_by_code(event, code)
    if row.checked_in_at is not None:
        row.checked_in_at = None
        row.save(update_fields=["checked_in_at"])
    return row


# ---------------------------------------------------------------- follow-up mail
def clean_follow_up(data):
    errors = {}
    subject = _text(data, "subject", 140, errors)
    message = _text(data, "message", 4000, errors, multiline=True)
    only = data.get("only_checked_in", False)
    if not isinstance(only, bool):
        errors["only_checked_in"] = ["Must be true or false."]
    if not subject and "subject" not in errors:
        errors["subject"] = ["Enter a subject."]
    if not message and "message" not in errors:
        errors["message"] = ["Write your message."]
    if errors:
        raise validation_error(errors)
    return subject, message, only


def follow_up_recipients(event, only_checked_in):
    qs = event.registrations.filter(mail_optout=False).order_by("created_at", "id")
    if only_checked_in:
        qs = qs.filter(checked_in_at__isnull=False)
    return qs


def unsubscribe_token(registration_id):
    return signing.dumps(str(registration_id), salt=UNSUB_SALT)


def registration_from_token(token):
    try:
        reg_id = signing.loads(str(token or "")[:300], salt=UNSUB_SALT)
    except signing.BadSignature:
        return None
    try:
        return EventRegistration.objects.select_related("event").filter(pk=reg_id).first()
    except (ValueError, DjangoValidation):
        return None


def unsubscribe_url(registration_id):
    base = settings.API_BASE_URL or "http://localhost:8100"
    return f"{base}/api/v1/public/events/unsubscribe?token={unsubscribe_token(registration_id)}"


def reserve_follow_up(event, subject, message, only_checked_in):
    """Check the 24-hour rule and the size, then record the send, all under a lock so two clicks cannot send twice.
    Returns the list of registration ids to mail."""
    with transaction.atomic():
        locked = Event.objects.select_for_update().get(pk=event.pk)
        now = timezone.now()
        if locked.follow_up_sent_at and now - locked.follow_up_sent_at < FOLLOW_UP_GAP:
            raise ApiError("follow_up_too_soon", "You already sent a message for this event in the last 24 hours. Try again tomorrow.", 429)
        ids = list(follow_up_recipients(locked, only_checked_in).values_list("pk", flat=True))
        # One workspace cannot get round the per-event rule by making many events: a day's mail from all its events is capped too.
        sent_today = sum(Event.objects.filter(workspace_id=locked.workspace_id, follow_up_sent_at__gte=now - FOLLOW_UP_GAP).exclude(pk=locked.pk)
                         .values_list("follow_up_count", flat=True))
        if ids and sent_today and sent_today + len(ids) > FOLLOW_UP_MAX:
            raise ApiError("follow_up_too_soon", "You already sent a message for this event in the last 24 hours. Try again tomorrow.", 429)
        if not ids:
            raise validation_error({"event": ["There is no one to send this to yet."]})
        if len(ids) > FOLLOW_UP_MAX:
            raise validation_error({"event": [f"A message can go to at most {FOLLOW_UP_MAX} people. Choose only the people who checked in."]})
        locked.follow_up_sent_at, locked.follow_up_count = now, len(ids)
        locked.save(update_fields=["follow_up_sent_at", "follow_up_count"])
    return ids


def set_optout(row, optout):
    """Stop (or restart) thank-you mails for everyone with this e-mail address who registered with the same host."""
    EventRegistration.objects.filter(event__workspace_id=row.event.workspace_id, email__iexact=row.email).update(mail_optout=optout)
