"""The fields that organise a contact: category, industry, interest, requirements and the follow-up date.

`read_organise` is shared by "save a contact" and "edit a contact": it returns only the keys that were sent, cleaned, plus any errors.
"""
from datetime import datetime, timedelta, timezone as dt_tz

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import ValidationError as DRFValidationError

from ilaf.utils import clean_line, clean_multiline

TEXT_FIELDS = (("category", 40, False), ("industry", 80, False), ("interest", 200, False), ("requirements", 1000, True))
MAX_FOLLOW_UP_DAYS = 3660


def read_organise(data):
    """(values, errors) for the organising fields present in `data`. `follow_up_at` may be an ISO date or date-time, or null to clear it."""
    values, errors = {}, {}
    for name, limit, multiline in TEXT_FIELDS:
        if name not in data:
            continue
        raw = data[name]
        if raw is None:
            values[name] = ""
        elif not isinstance(raw, str):
            errors[name] = ["Must be text."]
        else:
            try:
                values[name] = clean_multiline(raw, limit) if multiline else clean_line(raw, limit)
            except DRFValidationError as exc:
                errors[name] = [str(m) for m in exc.detail]
    if "follow_up_at" in data:
        raw = data["follow_up_at"]
        if raw in (None, ""):
            values["follow_up_at"] = None
        elif not isinstance(raw, str):
            errors["follow_up_at"] = ["Use a date such as 2026-12-27."]
        else:
            try:
                when = parse_datetime(raw)
            except ValueError:
                when = None
            if when is None:
                try:
                    day = datetime.strptime(raw[:10], "%Y-%m-%d")
                except ValueError:
                    day = None
                # A date alone means "that morning, 09:00 UTC".
                when = day.replace(hour=9, tzinfo=dt_tz.utc) if day else None
            if when is None:
                errors["follow_up_at"] = ["Use a date such as 2026-12-27."]
            else:
                if timezone.is_naive(when):
                    when = when.replace(tzinfo=dt_tz.utc)
                if when > timezone.now() + timedelta(days=MAX_FOLLOW_UP_DAYS):
                    errors["follow_up_at"] = ["Choose a date in the next ten years."]
                else:
                    values["follow_up_at"] = when
    return values, errors
