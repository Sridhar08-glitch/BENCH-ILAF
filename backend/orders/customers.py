"""Customers of a shop, derived from its orders: one row per phone (last 8 digits), counted by the database in one GROUP BY.

Only owners and admins see them. The orders come from `commerce_orders`, so a company never sees another company's customers.
Money is summed over the orders that were not cancelled, per currency: `totals` is a list of {currency, total}, largest first.
The customer's primary currency is the one of their latest order; `currency` is that one, `spent` is the total in it, and sorting by
"spent" sorts by that primary total (never by a sum of different currencies)."""
import csv
import re
from decimal import Decimal

from django.db.models import Count, Max, Min, OuterRef, Q, Subquery, Sum
from django.http import Http404, StreamingHttpResponse
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.errors import validation_error
from ilaf.utils import iso
from operations import audit
from leads.views import _csv_safe, _Echo, lead_access
from workspaces.access import MANAGER_ROLES, commerce_orders

from . import automation, loyalty, services as order_services
from .models import CustomerLabel, LoyaltyEntry

SORTS = {
    "last": ("-last_order_at", "phone_key"),
    "spent": ("-spent", "-last_order_at", "phone_key"),
    "orders": ("-orders", "-last_order_at", "phone_key"),
}
CSV_HEADER = ["name", "phone", "email", "orders", "spent", "currency", "totals", "first_order_at", "last_order_at", "labels", "accepts_offers"]
CSV_MAX_ROWS = 50000


def _int(params, name, default, lo, hi):
    try:
        return max(lo, min(int(params.get(name, default)), hi))
    except (TypeError, ValueError):
        raise validation_error({name: ["Must be a number."]})


def scoped(member, params):
    qs = commerce_orders(member).exclude(phone_key="").order_by()
    card_id = params.get("card")
    if card_id:
        try:
            qs = qs.filter(card_id=card_id)
        except Exception:
            raise validation_error({"card": ["Not a valid card id."]})
    q = (params.get("q") or "").strip()
    if q:
        digits = re.sub(r"\D", "", q)
        match = Q(customer_name__icontains=q) | Q(customer_email__icontains=q) | Q(customer_phone__icontains=q)
        if len(digits) >= 3:
            match |= Q(phone_key__endswith=digits[-8:]) if len(digits) >= 8 else Q(customer_phone__icontains=digits)
        qs = qs.filter(phone_key__in=qs.filter(match).values("phone_key"))
    label = (params.get("label") or "").strip()
    if label:
        qs = qs.filter(phone_key__in=CustomerLabel.objects.filter(workspace_id=member.workspace_id, label__iexact=label).values("phone_key"))
    if str(params.get("offers") or "") in ("1", "true"):
        qs = qs.filter(phone_key__in=qs.filter(marketing_ok=True).values("phone_key"))
    return qs


def grouped(qs):
    """One row per phone key with its counts and sums, plus the name, phone, e-mail and currency of the latest order."""
    latest = qs.filter(phone_key=OuterRef("phone_key")).order_by("-created_at", "-id")
    return qs.values("phone_key").annotate(
        orders=Count("id"),
        offers=Count("id", filter=Q(marketing_ok=True)),
        spent=Sum("total", filter=~Q(status="cancelled") & Q(currency=Subquery(latest.values("currency")[:1]))),
        first_order_at=Min("created_at"),
        last_order_at=Max("created_at"),
        name=Subquery(latest.values("customer_name")[:1]),
        phone=Subquery(latest.values("customer_phone")[:1]),
        email=Subquery(latest.exclude(customer_email="").values("customer_email")[:1]),
        currency=Subquery(latest.values("currency")[:1]),
    )


def totals_by_key(qs, keys=None):
    """{phone_key: [{currency, total}, ...]} for the given customers, cancelled orders left out, largest total first."""
    if keys is not None:
        qs = qs.filter(phone_key__in=list(keys))
    rows = qs.exclude(status="cancelled").order_by().values("phone_key", "currency").annotate(total=Sum("total"))
    out = {}
    for r in rows:
        out.setdefault(r["phone_key"], []).append({"currency": r["currency"], "total": order_services.money(r["total"] or 0)})
    for items in out.values():
        items.sort(key=lambda i: (-Decimal(i["total"]), i["currency"]))
    return out


def customer_json(row, totals=None, labels=None):
    return {
        "labels": (labels or {}).get(row["phone_key"]) or [], "marketing_ok": bool(row.get("offers")),
        "phone_key": row["phone_key"], "name": row["name"] or "", "phone": row["phone"] or "", "email": row["email"] or "",
        "orders": row["orders"], "spent": order_services.money(row["spent"] or 0), "currency": row["currency"] or "",
        "totals": (totals or {}).get(row["phone_key"]) or [],
        "first_order_at": iso(row["first_order_at"]), "last_order_at": iso(row["last_order_at"]),
    }


def _open(request, workspace_id, export=False):
    workspace, member = lead_access(request.user, workspace_id, roles=MANAGER_ROLES, export=export)
    return workspace, member


class CustomersView(APIView):
    def get(self, request, workspace_id):
        _, member = _open(request, workspace_id)
        params = request.query_params
        sort = params.get("sort", "last")
        if sort not in SORTS:
            raise validation_error({"sort": ["Choose last, spent or orders."]})
        qs = grouped(scoped(member, params)).order_by(*SORTS[sort])
        page = _int(params, "page", 1, 1, 10**6)
        size = _int(params, "page_size", 50, 1, 200)
        count = scoped(member, params).values("phone_key").distinct().count()
        rows = list(qs[(page - 1) * size: page * size])
        totals = totals_by_key(scoped(member, params), [r["phone_key"] for r in rows])
        labels = automation.labels_for(member.workspace_id, [r["phone_key"] for r in rows])
        return Response({
            "count": count, "page": page, "pages": max(1, (count + size - 1) // size), "page_size": size,
            "results": [customer_json(r, totals, labels) for r in rows],
            "all_labels": sorted(set(CustomerLabel.objects.filter(workspace_id=member.workspace_id).values_list("label", flat=True)), key=str.lower),
        })


class CustomerDetailView(APIView):
    def get(self, request, workspace_id, phone_key):
        _, member = _open(request, workspace_id)
        qs = scoped(member, {}).filter(phone_key=phone_key)
        rows = list(grouped(qs)[:1])
        row = rows[0] if rows else None
        if row is None:
            raise Http404
        orders = qs.select_related("card").order_by("-created_at", "-id")[:200]
        labels = automation.labels_for(member.workspace_id, [phone_key])
        return Response({
            **customer_json(row, totals_by_key(qs, [phone_key]), labels), "history": [order_services.order_json(o) for o in orders],
            "loyalty": loyalty_cards(qs, phone_key),
        })


def loyalty_cards(qs, key):
    """Per card of this customer's orders where points are on or already exist: the balance and the last 30 ledger lines."""
    from cards.models import Card

    card_ids = set(qs.exclude(card__isnull=True).values_list("card_id", flat=True))
    card_ids |= set(LoyaltyEntry.objects.filter(phone_key=key, card_id__in=card_ids).values_list("card_id", flat=True))
    out = []
    for card in Card.objects.filter(pk__in=card_ids):
        row = loyalty.automation_of(card)
        entries = list(LoyaltyEntry.objects.filter(card=card, phone_key=key).select_related("order", "by_user")[:30])
        if not row.loyalty_enabled and not entries:
            continue
        out.append({
            "card_id": str(card.pk), "card_name": card.name or "", "enabled": bool(row.loyalty_enabled),
            "balance": loyalty.balance(card.pk, key), "history": [loyalty.entry_json(e) for e in entries],
        })
    return out


class CustomerLabelsView(APIView):
    """POST {label}: add a label (up to 10, 24 characters); DELETE ?label=: take it off."""

    def _customer(self, request, workspace_id, phone_key):
        workspace, member = _open(request, workspace_id)
        if not scoped(member, {}).filter(phone_key=phone_key).exists():
            raise Http404
        return workspace, member

    def post(self, request, workspace_id, phone_key):
        workspace, member = self._customer(request, workspace_id, phone_key)
        data = request.data if isinstance(request.data, dict) else {}
        automation.add_label(workspace.pk, phone_key, data.get("label"))
        return Response({"labels": automation.labels_for(workspace.pk, [phone_key]).get(phone_key, [])}, status=201)

    def delete(self, request, workspace_id, phone_key):
        workspace, member = self._customer(request, workspace_id, phone_key)
        label = (request.query_params.get("label") or "").strip()
        CustomerLabel.objects.filter(workspace=workspace, phone_key=phone_key, label__iexact=label).delete()
        return Response({"labels": automation.labels_for(workspace.pk, [phone_key]).get(phone_key, [])})


class CustomerLoyaltyAdjustView(APIView):
    """POST {card_id, points, note}: the owner adds or takes points by hand. The ledger keeps who did it and why."""

    def post(self, request, workspace_id, phone_key):
        from cards.models import Card

        workspace, member = _open(request, workspace_id)
        qs = scoped(member, {}).filter(phone_key=phone_key)
        data = request.data if isinstance(request.data, dict) else {}
        card = Card.objects.filter(pk__in=qs.exclude(card__isnull=True).values("card_id"), pk=str(data.get("card_id") or "")).first() if _is_uuid(data.get("card_id")) else None
        if card is None:
            raise Http404
        new_balance = loyalty.adjust(workspace, card, phone_key, data.get("points"), data.get("note"), request.user)
        audit.log(request, workspace, "customer.points_adjusted", "customer", phone_key, phone_key, {"card": str(card.pk), "points": data.get("points")})
        return Response({"balance": new_balance}, status=201)


def _is_uuid(value):
    import uuid

    try:
        uuid.UUID(str(value))
        return True
    except ValueError:
        return False


class CustomersExportView(APIView):
    def get(self, request, workspace_id):
        _, member = _open(request, workspace_id, export=True)
        sort = request.query_params.get("sort", "last")
        qs = grouped(scoped(member, request.query_params)).order_by(*SORTS.get(sort, SORTS["last"]))[:CSV_MAX_ROWS]
        writer = csv.writer(_Echo())

        def lines():
            yield "﻿" + writer.writerow(CSV_HEADER)
            rows = list(qs)
            totals = totals_by_key(scoped(member, request.query_params))  # all of them at once: no huge IN list
            labels = automation.labels_for(member.workspace_id, [r["phone_key"] for r in rows])
            for row in rows:
                c = customer_json(row, totals, labels)
                yield writer.writerow([
                    _csv_safe(c["name"]), _csv_safe(c["phone"]), _csv_safe(c["email"]), c["orders"], c["spent"], c["currency"],
                    " + ".join(f"{i['total']} {i['currency']}" for i in c["totals"]),
                    c["first_order_at"], c["last_order_at"], _csv_safe(", ".join(c["labels"])), "yes" if c["marketing_ok"] else "no",
                ])

        response = StreamingHttpResponse(lines(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="customers.csv"'
        response["Cache-Control"] = "no-store"
        return response
