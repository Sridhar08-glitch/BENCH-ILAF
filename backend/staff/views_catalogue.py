"""The staff Catalogue: the extras (and the base card) with their prices and limits, and the report of how many cards use each.

Reading needs the usual "view" role; creating and editing needs "plans" (admin). Every change is written to the staff audit log with
the old and the new values. A price change applies to NEW purchases at once and to existing buyers at their next renewal (their
price is a snapshot), the answer says how many buyers that concerns.
"""
import re

from django.db.models import Count
from django.utils import timezone
from rest_framework.response import Response

from billing import purchases
from billing.entitlements import purchase_live
from billing.models import CardExtra, CardPurchase, Extra, SubscriptionExtra
from ilaf.errors import ApiError, validation_error

from . import services
from .perms_map import roles_for
from .permissions import StaffView

CODE_RE = re.compile(r"^[a-z][a-z0-9_]{1,39}$")
KINDS_ALLOWED = ("section", "limit_pack", "feature")
EDITABLE = (
    "name_en", "name_ar", "description_en", "description_ar", "price_minor", "price_month_minor", "price_year_minor", "currency",
    "interval", "limit_value", "limit_unit",
    "applies_to", "active", "sort_order",
)
MAX_PRICE = 10_000_000


def _int(value, low, high):
    return isinstance(value, int) and not isinstance(value, bool) and low <= value <= high


def clean(data, creating, current=None):
    """Validate a catalogue body. On create every field takes a default; on update only the sent keys change."""
    errors, out = {}, {}

    def text(key, limit, required=False):
        if key not in data and not creating:
            return
        raw = data.get(key, "")
        raw = "" if raw is None else raw
        if not isinstance(raw, str) or len(raw.strip()) > limit:
            errors[key] = ["Use shorter text."]
        elif required and not raw.strip():
            errors[key] = ["This is required."]
        else:
            out[key] = raw.strip()

    text("name_en", 80, required=True)
    text("name_ar", 80)
    text("description_en", 200)
    text("description_ar", 200)
    text("limit_unit", 20)
    # price_minor is the price per card per year; price_year_minor is the same number under its new name. Sending either sets both.
    if "price_year_minor" in data:
        if _int(data["price_year_minor"], 0, MAX_PRICE):
            out["price_year_minor"] = data["price_year_minor"]
        else:
            errors["price_year_minor"] = ["Enter the price in minor units (a whole number, zero or more)."]
    if "price_month_minor" in data:
        if data["price_month_minor"] is None or _int(data["price_month_minor"], 0, MAX_PRICE):
            out["price_month_minor"] = data["price_month_minor"]
        else:
            errors["price_month_minor"] = ["Enter the price in minor units (a whole number, zero or more), or leave it empty."]
    if creating or "price_minor" in data or "price_year_minor" in data:
        if "price_minor" in data:
            if _int(data.get("price_minor"), 0, MAX_PRICE):
                out["price_minor"] = data["price_minor"]
            else:
                errors["price_minor"] = ["Enter the price in minor units (a whole number, zero or more)."]
        elif "price_year_minor" in out:
            out["price_minor"] = out["price_year_minor"]
        elif creating:
            errors["price_minor"] = ["Enter the price in minor units (a whole number, zero or more)."]
        if "price_year_minor" not in out and "price_minor" in out:
            out["price_year_minor"] = out["price_minor"]
    if creating or "currency" in data:
        raw = data.get("currency", "QAR")
        if isinstance(raw, str) and len(raw.strip()) == 3 and raw.strip().isalpha():
            out["currency"] = raw.strip().upper()
        else:
            errors["currency"] = ["Use a three-letter currency code such as QAR."]
    if creating or "interval" in data:
        raw = data.get("interval", "year")
        if raw in ("year", "one_time"):
            out["interval"] = raw
        else:
            errors["interval"] = ["Choose year or one_time."]
    if "limit_value" in data or creating:
        raw = data.get("limit_value")
        if raw is None or _int(raw, 0, 1_000_000):
            out["limit_value"] = raw
        else:
            errors["limit_value"] = ["Leave it empty or use a whole number."]
    if "applies_to" in data or creating:
        raw = data.get("applies_to", "personal")
        if raw == "personal":
            out["applies_to"] = raw
        else:
            errors["applies_to"] = ["Extras are only sold to personal cards. Company and Enterprise cards have everything included."]
    if "active" in data:
        if isinstance(data["active"], bool):
            out["active"] = data["active"]
        else:
            errors["active"] = ["Must be true or false."]
    if "sort_order" in data:
        if _int(data["sort_order"], 0, 9999):
            out["sort_order"] = data["sort_order"]
        else:
            errors["sort_order"] = ["Use a whole number."]
    if errors:
        raise validation_error(errors)
    return out


def usage():
    """{code: {"cards": n, "revenue_minor": yearly revenue}} over the live card purchases, and the same for the base card."""
    now = timezone.now()
    out, base = {}, {"cards": 0, "revenue_minor": 0}
    live = [p for p in CardPurchase.objects.filter(status="active").exclude(paid_until=None) if purchase_live(p, now)]
    ids = {p.id: p for p in live}
    base["cards"] = len(live)
    base["revenue_minor"] = sum(p.price_minor for p in live)
    for row in CardExtra.objects.filter(purchase_id__in=ids, started_at__isnull=False).select_related("extra"):
        if row.ends_at is not None and row.ends_at <= now:
            continue
        slot = out.setdefault(row.extra_id, {"cards": set(), "revenue_minor": 0})
        slot["cards"].add(row.purchase_id)
        if not row.complimentary and row.extra.interval == "year":
            slot["revenue_minor"] += row.price_minor * row.quantity
    return {code: {"cards": len(v["cards"]), "revenue_minor": v["revenue_minor"]} for code, v in out.items()}, base


def row_json(extra, counts):
    return {**purchases.catalogue_json(extra), "cards": counts.get(extra.code, {}).get("cards", 0),
            "revenue_minor": counts.get(extra.code, {}).get("revenue_minor", 0)}


class ExtrasView(StaffView):
    perm = "view"
    write_roles = roles_for("plans")

    def get(self, request):
        counts, base_use = usage()
        return Response({
            "extras": [row_json(e, counts) for e in Extra.objects.all()],
            "applies_note": "A price change applies to new purchases at once and to existing buyers from their next renewal.",
        })

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        code = data.get("code")
        if not isinstance(code, str) or not CODE_RE.match(code):
            raise validation_error({"code": ["Use a code of lower-case letters, numbers and underscores, starting with a letter."]})
        if Extra.objects.filter(code=code).exists():
            raise ApiError("validation_error", "This code is already used.", 400, {"code": ["This code is already used."]})
        kind = data.get("kind", "section")
        if kind not in KINDS_ALLOWED:
            raise validation_error({"kind": ["Choose section, limit_pack or feature."]})
        values = clean(data, creating=True)
        extra = Extra.objects.create(code=code, kind=kind, **values)
        services.log(request, "extra.created", "extra", code, extra.name_en, {"price_minor": extra.price_minor, "kind": kind})
        return Response(row_json(extra, {}), status=201)


class ExtraDetailView(StaffView):
    perm = "view"
    write_roles = roles_for("plans")

    def patch(self, request, code):
        extra = Extra.objects.filter(code=code).first()
        if extra is None:
            raise ApiError("not_found", "Not found.", 404)
        data = request.data if isinstance(request.data, dict) else {}
        if "kind" in data and data["kind"] != extra.kind:
            raise validation_error({"kind": ["The kind of an extra cannot change."]})
        if extra.kind == "base" and data.get("active") is False:
            raise validation_error({"active": ["The base card cannot be switched off."]})
        values = clean({k: v for k, v in data.items() if k in EDITABLE}, creating=False)
        before = {k: getattr(extra, k) for k in values}
        for key, value in values.items():
            setattr(extra, key, value)
        extra.save()
        changed = {k: {"from": before[k], "to": values[k]} for k in values if before[k] != values[k]}
        services.log(request, "extra.updated", "extra", extra.code, extra.name_en, {"changes": changed})
        price_changed = "price_minor" in changed
        buyers = 0
        if price_changed or "price_month_minor" in changed or "price_year_minor" in changed:
            if extra.kind == "base":
                buyers = CardPurchase.objects.filter(status="active").count()
            else:
                buyers = CardExtra.objects.filter(extra=extra, started_at__isnull=False, ends_at__isnull=True).values("purchase").distinct().count()
                buyers += SubscriptionExtra.objects.filter(extra=extra, ends_at__isnull=True).count()
        counts, _ = usage()
        return Response({
            **row_json(extra, counts),
            "price_change": {"from": changed["price_minor"]["from"], "to": changed["price_minor"]["to"], "applies": "next_renewal", "existing_buyers": buyers}
            if price_changed else None,
            # The monthly and yearly prices of the extra on a subscription plan, when they changed: {field: {from, to}}.
            "price_changes": {k: changed[k] for k in ("price_month_minor", "price_year_minor") if k in changed},
        })


class ExtrasReportView(StaffView):
    """How many cards use each extra and the yearly revenue per extra (live purchases, at their snapshot prices)."""

    perm = "view"

    def get(self, request):
        counts, base_use = usage()
        base = purchases.base_extra()
        rows = [{"code": base.code, "name_en": base.name_en, "name_ar": base.name_ar, "currency": base.currency, **base_use}]
        for extra in Extra.objects.exclude(kind="base"):
            rows.append({
                "code": extra.code, "name_en": extra.name_en, "name_ar": extra.name_ar, "currency": extra.currency,
                "cards": counts.get(extra.code, {}).get("cards", 0), "revenue_minor": counts.get(extra.code, {}).get("revenue_minor", 0),
            })
        return Response({
            "rows": rows, "currency": base.currency,
            "total_cards": base_use["cards"], "total_revenue_minor": sum(r["revenue_minor"] for r in rows),
        })
