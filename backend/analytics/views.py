from datetime import timezone as dt_timezone

from django.db.models import Count, Q
from django.db.models.functions import ExtractHour, ExtractIsoWeekDay
from django.http import Http404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.errors import ApiError, validation_error
from ilaf.utils import iso
from leads.models import Lead
from workspaces.access import MANAGER_ROLES, commerce_cards, get_workspace_and_member, visible_cards

from . import breakdowns, periods
from .models import Event, event_count

SOURCES = breakdowns.SOURCE_KEYS
DEVICES = ("ios", "android", "desktop", "other")
LOCATION_LIMIT = 60


def _counts():
    """The event counts of the overview, one definition for the totals and for the countries. Taps are NFC views plus explicit tap events."""
    return {
        "views": event_count(Q(type="view")),
        "scans": event_count(Q(type="view", source="qr")),
        "taps": event_count(Q(type="tap") | Q(type="view", source="nfc")),
        "saves": event_count(Q(type="save")),
        "link_clicks": event_count(Q(type="link_click")),
    }


def _grouped_keys(rows, field, keys):
    """{country: {key: count}} from rows of (country, field, n); a value outside `keys` counts as "other"."""
    out = {}
    for r in rows:
        key = r[field] if r[field] in keys else "other"
        bucket = out.setdefault(r["country"], {})
        bucket[key] = bucket.get(key, 0) + r["n"]
    return out


def location_rows(events, prev_events):
    """The top countries of the window by views, each with the numbers of the overview (same definitions as `_totals`), the views of
    the previous window (null when it had none, so no change can be shown) and the sources and devices of its views. A constant
    number of queries however many countries there are."""
    top = list(
        events.values("country").annotate(
            unique=Count("visitor_hash", filter=Q(type="view") & ~Q(visitor_hash=""), distinct=True), **_counts(),
        ).filter(views__gt=0).order_by("-views", "country")[:LOCATION_LIMIT]
    )
    codes = [r["country"] for r in top]
    views = events.filter(type="view", country__in=codes)
    sources = _grouped_keys(views.values("country", "source").annotate(n=event_count()), "source", SOURCES)
    devices = _grouped_keys(views.values("country", "device").annotate(n=event_count()), "device", DEVICES)
    previous = {
        r["country"]: r["n"]
        for r in prev_events.filter(type="view", country__in=codes).values("country").annotate(n=event_count())
    }

    def listed(by_country, keys, code):
        found = by_country.get(code, {})
        return [{"key": k, "count": found[k]} for k in keys if found.get(k)]

    return [
        {
            "country": r["country"], "count": r["views"], "unique_visitors": r["unique"], "scans": r["scans"], "taps": r["taps"],
            "saves": r["saves"], "link_clicks": r["link_clicks"], "prev_count": previous.get(r["country"]) or None,
            "sources": listed(sources, SOURCES, r["country"]), "devices": listed(devices, DEVICES, r["country"]),
        }
        for r in top
    ]


def unknown_location(events):
    """The numbers of the visits whose country is not known (they did not pass through Cloudflare, so there is no country header)."""
    agg = events.filter(country="unknown").aggregate(
        unique=Count("visitor_hash", filter=Q(type="view") & ~Q(visitor_hash=""), distinct=True), **_counts(),
    )
    return {
        "count": agg["views"], "unique_visitors": agg["unique"], "scans": agg["scans"], "taps": agg["taps"],
        "saves": agg["saves"], "link_clicks": agg["link_clicks"],
    }


def _totals(events, leads):
    """Totals for one period."""
    agg = events.aggregate(**_counts())
    unique = (
        events.filter(type="view").exclude(visitor_hash="").values("visitor_hash").distinct().count()
    )
    return {
        "views": agg["views"], "unique_visitors": unique, "scans": agg["scans"], "taps": agg["taps"],
        "saves": agg["saves"], "leads": leads.count(), "link_clicks": agg["link_clicks"],
    }


def funnel_json(leads):
    """How the contacts of a period moved through the stages. Each stage counts the contacts that reached it or went past it
    (a won contact was also contacted and qualified); `rate` is that count as a share of all contacts. Lost contacts are shown apart."""
    counts = {row["status"]: row["n"] for row in leads.values("status").annotate(n=Count("id"))}
    total = sum(counts.values())
    won = counts.get("won", 0)
    qualified = counts.get("qualified", 0) + won
    contacted = counts.get("contacted", 0) + qualified
    stages = [("new", total), ("contacted", contacted), ("qualified", qualified), ("won", won)]
    return {
        "total": total, "lost": counts.get("lost", 0),
        "stages": [{"key": k, "count": n, "rate": round(n / total, 4) if total else 0} for k, n in stages],
    }


def follow_up_json(member):
    """What is waiting for this person's follow-up: contacts with a date that are not won or lost."""
    from leads import workflow

    now = timezone.now()
    open_ = workflow.visible_leads(member).filter(follow_up_at__isnull=False).exclude(status__in=workflow.CLOSED_STATUSES)
    return open_.aggregate(
        pending=Count("id"),
        overdue=Count("id", filter=Q(follow_up_at__lt=now)),
        today=Count("id", filter=Q(follow_up_at__date=now.date())),
    )


def lead_cards_of(member, cards):
    """Of these cards, the ones whose contacts this person may see (their own, and the company card for owners and admins). Views, scans
    and saves are counted on every card; the number of contacts only on these, plus the contacts an employee shared (breakdowns.lead_scope), so
    an admin does not learn who got how many from an employee's card beyond what was shared."""
    return cards.filter(pk__in=commerce_cards(member).values("pk"))


def scoped_cards(request, workspace_id):
    """(workspace, member, cards): the cards the caller may see, narrowed by `card_id` when given."""
    workspace, member = get_workspace_and_member(request.user, workspace_id)
    cards = visible_cards(member)
    card_id = request.query_params.get("card_id")
    if card_id:
        try:
            cards = cards.filter(pk=card_id)
        except Exception:
            raise Http404
        if not cards.exists():
            raise Http404
    return workspace, member, cards


def full_analytics(workspace, cards):
    """The detailed analytics (sources, places, devices, hours, buttons, links) belong to the Full analytics extra on a personal
    card. A company has them in its plan. With several cards in view, one card with the extra is enough."""
    if workspace.kind != "personal":
        return True
    from billing.entitlements import card_allows

    return any(card_allows(card, "analytics") for card in cards)


def require_full_analytics(workspace, cards):
    if full_analytics(workspace, cards):
        return
    from billing.entitlements import extra_json
    from billing.models import Extra

    extra = Extra.objects.filter(code="analytics").first()
    raise ApiError(
        "extra_required", "This card needs an extra to use this. Add it from Manage extras.", 402,
        data={"extra": "analytics", **(extra_json(extra) if extra else {})},
    )


def period_json(window, group=None):
    data = {
        "from": window.start_date.isoformat(), "to": window.end_date.isoformat(), "days": window.days,
        "prev_from": window.prev_start_date.isoformat(), "tz": str(window.tz),
    }
    if group:
        data["group"] = group
    return data


class AnalyticsView(APIView):
    """The overview. `days=` or `from=&to=`, `group=day|week|month`, `tz=`, `card_id=` (see the contract)."""

    def get(self, request, workspace_id):
        workspace, member, cards = scoped_cards(request, workspace_id)
        full = full_analytics(workspace, cards)
        window = periods.parse_window(request.query_params)
        group = periods.parse_group(request.query_params, window)
        lead_cards = lead_cards_of(member, cards)

        all_events = Event.objects.filter(card__in=cards)
        all_leads = breakdowns.lead_scope(cards, lead_cards)
        events = all_events.filter(created_at__gte=window.start, created_at__lt=window.end)
        leads = all_leads.filter(created_at__gte=window.start, created_at__lt=window.end)
        prev_events = all_events.filter(created_at__gte=window.prev_start, created_at__lt=window.start)
        prev_leads = all_leads.filter(created_at__gte=window.prev_start, created_at__lt=window.start)

        views = events.filter(type="view")
        series = breakdowns.series(cards, window, group, lead_cards=lead_cards)

        source_counts = {key: 0 for key in SOURCES}
        for row in views.values("source").annotate(n=event_count()):
            source_counts[row["source"] if row["source"] in source_counts else "other"] += row["n"]
        device_counts = {"ios": 0, "android": 0, "desktop": 0, "other": 0}
        for row in views.values("device").annotate(n=event_count()):
            device_counts[row["device"] if row["device"] in device_counts else "other"] += row["n"]

        hours = [0] * 24
        for row in views.annotate(h=ExtractHour("created_at", tzinfo=window.tz)).values("h").annotate(n=event_count()):
            hours[int(row["h"])] = row["n"]  # PostgreSQL may hand the hour back as a Decimal

        # Weekday (Monday first) by hour of the views in the window, in the window's time zone.
        heatmap = [[0] * 24 for _ in range(7)]
        if full:
            for row in views.annotate(
                d=ExtractIsoWeekDay("created_at", tzinfo=window.tz), h=ExtractHour("created_at", tzinfo=window.tz),
            ).values("d", "h").annotate(n=event_count()):
                heatmap[int(row["d"]) - 1][int(row["h"])] = row["n"]

        per_card = {
            row["card_id"]: row
            for row in events.values("card_id").annotate(
                views=event_count(Q(type="view")), saves=event_count(Q(type="save"))
            )
        }
        lead_per_card = {r["card_id"]: r["n"] for r in leads.values("card_id").annotate(n=Count("id"))}
        lead_ids = set(lead_cards.values_list("id", flat=True))
        card_rows = []
        for card in cards.order_by("created_at"):
            row = per_card.get(card.id, {})
            card_rows.append({
                "card_id": str(card.id), "name": card.name, "views": row.get("views", 0),
                "saves": row.get("saves", 0), "leads": lead_per_card.get(card.id, 0), "leads_visible": card.id in lead_ids or card.id in lead_per_card,
            })
        card_rows.sort(key=lambda r: r["views"], reverse=True)

        return Response({
            "period": period_json(window, group),
            "full": full,
            "totals": _totals(events, leads),
            "prev_totals": _totals(prev_events, prev_leads),
            "series": series,
            "sources": [{"key": key, "count": source_counts[key]} for key in SOURCES] if full else [],
            "locations": location_rows(events, prev_events) if full else [],
            "locations_unknown": unknown_location(events) if full else {
                "count": 0, "unique_visitors": 0, "scans": 0, "taps": 0, "saves": 0, "link_clicks": 0,
            },
            "devices": [{"key": key, "count": count} for key, count in device_counts.items()] if full else [],
            "hours": hours if full else [0] * 24,
            "heatmap": heatmap,
            "top_buttons": [
                {"kind": r["kind"], "count": r["n"]}
                for r in events.filter(type="link_click").exclude(kind="").values("kind")
                .annotate(n=event_count()).order_by("-n")[:10]
            ] if full else [],
            "cards": card_rows,
            "follow_ups": follow_up_json(member),
            "funnel": funnel_json(leads),
        })


class LiveView(APIView):
    """The newest visitor actions on the cards the person may see, newest first (for the event-mode feed).

    `since=` is an ISO time: only newer actions come back, so the page can poll. `limit=` is 1 to 50 (default 30).
    No visitor identity is returned, only the card, the kind of action, the source and the country."""

    def get(self, request, workspace_id):
        workspace, _, cards = scoped_cards(request, workspace_id)
        require_full_analytics(workspace, cards)
        try:
            limit = max(1, min(50, int(request.query_params.get("limit", 30))))
        except ValueError:
            limit = 30
        events = Event.objects.filter(card__in=cards).select_related("card").order_by("-created_at", "-id")
        since = request.query_params.get("since")
        if since:
            moment = parse_datetime(since)
            if moment is None:
                raise validation_error({"since": ["Use an ISO date and time."]})
            if timezone.is_naive(moment):
                moment = timezone.make_aware(moment, dt_timezone.utc)
            events = events.filter(created_at__gt=moment)
        rows = [
            {
                "id": e.id, "card_id": str(e.card_id), "card_name": e.card.name, "type": e.type, "source": e.source,
                "kind": e.kind, "country": e.country, "count": e.weight, "at": iso(e.created_at),
            }
            for e in events[:limit]
        ]
        return Response({"now": iso(timezone.now()), "events": rows})


class PeopleView(APIView):
    """One row per person (or per card with `by=card`): the numbers, the previous period and the department.

    Managers see everyone; an employee sees only their own cards."""

    def get(self, request, workspace_id):
        _, member, cards = scoped_cards(request, workspace_id)
        window = periods.parse_window(request.query_params)
        by = "card" if request.query_params.get("by") == "card" else "person"
        rows = breakdowns.people_rows(cards, window, by=by, lead_cards=lead_cards_of(member, cards))
        return Response({
            "period": period_json(window), "by": by, "rows": rows,
            "totals": breakdowns.totals_of(rows), "prev_totals": breakdowns.totals_of(rows, "prev"),
        })


class DepartmentsView(APIView):
    """Owner and admin only: the same numbers added up per department."""

    def get(self, request, workspace_id):
        workspace, member = get_workspace_and_member(request.user, workspace_id)
        if member.role not in MANAGER_ROLES:
            raise ApiError("forbidden", "You do not have permission to do that.", 403)
        window = periods.parse_window(request.query_params)
        cards = visible_cards(member)
        rows = breakdowns.department_rows(workspace, cards, window, lead_cards=lead_cards_of(member, cards)) if workspace.kind == "company" else []
        return Response({
            "period": period_json(window), "rows": rows,
            "totals": breakdowns.totals_of(rows), "prev_totals": breakdowns.totals_of(rows, "prev"),
        })


class LinksView(APIView):
    def get(self, request, workspace_id):
        workspace, _, cards = scoped_cards(request, workspace_id)
        require_full_analytics(workspace, cards)
        window = periods.parse_window(request.query_params)
        rows, total = breakdowns.link_rows(cards, window)
        prev_total = sum(r["prev_clicks"] for r in rows)
        return Response({"period": period_json(window), "rows": rows, "total": total, "prev_total": prev_total})


class SourcesView(APIView):
    def get(self, request, workspace_id):
        workspace, member, cards = scoped_cards(request, workspace_id)
        require_full_analytics(workspace, cards)
        window = periods.parse_window(request.query_params)
        group = periods.parse_group(request.query_params, window)
        lead_cards = lead_cards_of(member, cards)
        rows, total = breakdowns.source_rows(cards, window, lead_cards=lead_cards)
        return Response({
            "period": period_json(window, group), "rows": rows, "total": total,
            "series": breakdowns.series(cards, window, group, by_source=True, lead_cards=lead_cards),
        })
