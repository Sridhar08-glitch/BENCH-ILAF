"""Where we met: the optional place, position and time saved on a contact collected by hand (scan or event mode),
and the look-up that warns about a contact that already exists."""
import re
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.errors import validation_error
from ilaf.utils import clean_line

PLACE_MAX = 120


def _coordinate(raw, low, high):
    """A number from a JSON number or text, rounded to 6 places (about 10 cm), or None when it is not usable."""
    if isinstance(raw, bool) or raw is None or raw == "":
        return None
    try:
        value = Decimal(str(raw).strip())
    except (InvalidOperation, ValueError):
        return None
    if not value.is_finite() or value < low or value > high:
        return None
    return value.quantize(Decimal("0.000001"))


def read_met(data):
    """(values, errors) for the met_* fields of a create request. Both coordinates are given, or none."""
    values = {"met_place": "", "met_lat": None, "met_lng": None, "met_at": None}
    errors = {}
    place = data.get("met_place")
    if place is not None:
        if not isinstance(place, str):
            errors["met_place"] = ["Must be text."]
        else:
            try:
                values["met_place"] = clean_line(place, PLACE_MAX)
            except DRFValidationError as exc:
                errors["met_place"] = [str(m) for m in exc.detail]
    lat_raw, lng_raw = data.get("met_lat"), data.get("met_lng")
    has_lat = lat_raw not in (None, "")
    has_lng = lng_raw not in (None, "")
    if has_lat != has_lng:
        errors["met_lat" if not has_lat else "met_lng"] = ["Send both the latitude and the longitude, or neither."]
    elif has_lat:
        lat = _coordinate(lat_raw, Decimal(-90), Decimal(90))
        lng = _coordinate(lng_raw, Decimal(-180), Decimal(180))
        if lat is None:
            errors["met_lat"] = ["Latitude must be a number from -90 to 90."]
        if lng is None:
            errors["met_lng"] = ["Longitude must be a number from -180 to 180."]
        if lat is not None and lng is not None:
            values["met_lat"], values["met_lng"] = lat, lng
    met_at = data.get("met_at")
    if met_at not in (None, ""):
        parsed = parse_datetime(met_at) if isinstance(met_at, str) else None
        if parsed is None:
            errors["met_at"] = ["Use a date and time such as 2026-05-01T10:30:00Z."]
        else:
            if timezone.is_naive(parsed):
                parsed = timezone.make_aware(parsed, timezone.utc)
            # A phone's clock may be a little fast; more than a day ahead is not a real meeting time.
            if parsed > timezone.now() + timedelta(days=1):
                errors["met_at"] = ["The time you met cannot be in the future."]
            else:
                values["met_at"] = parsed
    return values, errors


def coordinates_json(lead):
    return {
        "met_place": lead.met_place,
        "met_lat": float(lead.met_lat) if lead.met_lat is not None else None,
        "met_lng": float(lead.met_lng) if lead.met_lng is not None else None,
    }


def phone_key(phone):
    """The last 8 digits of a phone number (so +974 5555 1234 and 0097455551234 match), or "" when there are too few digits."""
    digits = re.sub(r"\D", "", phone or "")
    return digits[-8:] if len(digits) >= 7 else ""


class LeadDuplicatesView(APIView):
    """GET workspaces/<id>/leads/duplicates?email=&phone= : contacts this person may see with the same e-mail or the same last
    8 digits of a phone. Only what is needed to warn (id, name, company, source, date) is returned."""

    def get(self, request, workspace_id):
        from .views import lead_access, scoped_leads

        _, member = lead_access(request.user, workspace_id)
        email = (request.query_params.get("email") or "").strip().lower()[:254]
        key = phone_key((request.query_params.get("phone") or "")[:40])
        if not email and not key:
            raise validation_error({"email": ["Send an e-mail or a phone number."]})
        visible = scoped_leads(member, {})
        found = {}
        if email:
            for lead in visible.filter(email__iexact=email)[:10]:
                found[lead.id] = lead
        if key:
            for lead in visible.exclude(phone="").iterator(chunk_size=500):
                if phone_key(lead.phone) == key:
                    found[lead.id] = lead
                if len(found) >= 10:
                    break
        rows = sorted(found.values(), key=lambda l: l.created_at, reverse=True)[:10]
        return Response({"matches": [
            {"id": str(l.id), "name": l.name, "company": l.company, "source": l.source, "created_at": l.created_at.isoformat().replace("+00:00", "Z")}
            for l in rows
        ]})
