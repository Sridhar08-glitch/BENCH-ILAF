"""Discover (the list of opt-in cards) and Trending (the hourly score table).

Trending, in plain words
  A listed card gets a score from the visits of the last 7 days (week) or 30 days (month), taken from the anonymous analytics events:
    * per visitor and per day, a visit counts 1 (view or tap), a save 3 and a button click 0.5, each at most once, so one visitor adds
      at most 4.5 points a day to a card, however often they reload;
    * a card needs at least 3 different visitor hashes in the window to be eligible at all;
    * every connection a card gained in the window adds 5 points, at most 5 connections (25 points) count;
    * ranks go from 1 up; only the best 200 cards of a period are kept.
  Limits that cannot be removed: events are anonymous, so the visits of a card's own owner (or of a friend who reloads on several
  days, each day having its own hash) cannot be told from other people's. The 3-visitor minimum, the one-contribution-per-day cap and the
  cap on connections only make cheating slow; they do not prevent it. The table is rebuilt by `manage.py refresh_trending` every hour.
"""
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.db.models.functions import TruncDate
from django.utils import timezone

from accounts.services import owner_verified
from analytics.models import Event

from . import services
from .models import CardListing, Connection, TrendingEntry

PERIODS = {"week": 7, "month": 30}
MIN_VISITORS = 3
KEEP_RANKS = 200
VISIT_POINTS, SAVE_POINTS, CLICK_POINTS, CONNECTION_POINTS, CONNECTION_CAP = 1.0, 3.0, 0.5, 5.0, 5
DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE = 12, 24
NEW_DAYS = 30


def eligible_listings():
    """Listings that Discover and Trending may show right now (the staff view of "state" is separate)."""
    return CardListing.objects.filter(
        listed=True, state="ok", paused=False,
        card__status="published", card__is_company=False, card__staff_hold=False,
        card__owner__isnull=False, card__owner__is_active=True, card__owner__deleted_at__isnull=True,
        card__owner__deletion_due_at__isnull=True, card__owner__network_banned=False,
        card__workspace__suspended_at__isnull=True, card__workspace__deleted_at__isnull=True, card__workspace__deletion_due_at__isnull=True,
    ).filter(
        Q(card__workspace__kind="personal") | Q(card__workspace__network_discover=True, card__member__status="active")
    )


# ---------------------------------------------------------------- the hourly table
def sweep(now=None):
    """Refresh what Discover reads without a billing lookup per row: `paused` (plan not live) and the search text."""
    from billing.entitlements import card_is_live

    changed = 0
    for listing in CardListing.objects.filter(listed=True).select_related("card__workspace"):
        paused = not card_is_live(listing.card)
        text = services.search_text(listing.card, listing)
        if paused != listing.paused or text != listing.search_text:
            CardListing.objects.filter(pk=listing.pk).update(paused=paused, search_text=text)
            changed += 1
    return changed


def scores(card_ids, days, now):
    """{card_id: (score, visitor count)} for the cards that have any visit in the window."""
    since = now - timedelta(days=days)
    per = {}  # (card, visitor, day) -> set of kinds
    visitors = {}
    ids = list(card_ids)
    for i in range(0, len(ids), 500):
        rows = (
            Event.objects.filter(card_id__in=ids[i:i + 500], created_at__gte=since, rolled=False, type__in=("view", "tap", "save", "link_click"))
            .exclude(visitor_hash="").annotate(day=TruncDate("created_at")).values_list("card_id", "visitor_hash", "day", "type").distinct()
        )
        for card_id, visitor, day, kind in rows:
            per.setdefault((card_id, visitor, day), set()).add("visit" if kind in ("view", "tap") else kind)
            visitors.setdefault(card_id, set()).add(visitor)
    out = {}
    for (card_id, _visitor, _day), kinds in per.items():
        points = (VISIT_POINTS if "visit" in kinds else 0) + (SAVE_POINTS if "save" in kinds else 0) + (CLICK_POINTS if "link_click" in kinds else 0)
        out[card_id] = out.get(card_id, 0.0) + points
    return {card_id: (score, len(visitors[card_id])) for card_id, score in out.items()}


def gained_connections(days, now):
    since = now - timedelta(days=days)
    counts = {}
    for requester_card, target_card in Connection.objects.filter(status="accepted", responded_at__gte=since).values_list("requester_card_id", "target_card_id"):
        for card_id in (requester_card, target_card):
            if card_id:
                counts[card_id] = counts.get(card_id, 0) + 1
    return counts


def refresh(now=None):
    """Rebuild the trending table for both periods (one transaction per period). Returns {period: rows written}."""
    now = now or timezone.now()
    sweep(now)
    card_ids = list(eligible_listings().values_list("card_id", flat=True))
    written = {}
    for period, days in PERIODS.items():
        board = scores(card_ids, days, now)
        gained = gained_connections(days, now)
        rows = []
        for card_id, (score, visitors) in board.items():
            if visitors < MIN_VISITORS:
                continue
            rows.append((card_id, score + CONNECTION_POINTS * min(gained.get(card_id, 0), CONNECTION_CAP)))
        rows.sort(key=lambda row: (-row[1], str(row[0])))
        rows = rows[:KEEP_RANKS]
        with transaction.atomic():
            TrendingEntry.objects.filter(period=period).delete()
            TrendingEntry.objects.bulk_create([
                TrendingEntry(card_id=card_id, period=period, score=score, rank=rank) for rank, (card_id, score) in enumerate(rows, start=1)
            ])
        written[period] = len(rows)
    from .trending_home import clear_cache

    clear_cache()  # the home row reads a short-lived copy of this table
    return written


# ---------------------------------------------------------------- the list
def apply_filters(qs, params, public=False):
    industry = (params.get("industry") or "").strip().lower()
    if industry:
        qs = qs.filter(industry=industry)
    city = (params.get("city") or "").strip()
    if city:
        qs = qs.filter(city__iexact=city[:60])
    country = (params.get("country") or "").strip().upper()
    if country:
        qs = qs.filter(country=country[:2])
    query = (params.get("q") or "").strip()[:80]
    if query:
        from support.assistant.textnorm import normalise

        for word in query.split()[:5]:
            plain = normalise(word)
            cond = Q(card__name__icontains=word) | Q(card__title__icontains=word) | Q(card__company__icontains=word)
            if not public:  # the public page never shows the headline or tags, so it must not let people search them either
                cond |= Q(headline__icontains=word)
            if plain and not public:
                cond |= Q(search_text__contains=plain)
            qs = qs.filter(cond)
    return qs


def int_param(params, key, default, low, high):
    try:
        return max(low, min(high, int(params.get(key, default))))
    except (TypeError, ValueError):
        return default


def result_json(listing, request, status, rank):
    card = listing.card
    return {
        **{k: v for k, v in services.card_summary(card, request).items() if k not in ("user_id",)},
        "headline": listing.headline, "industry": listing.industry, "city": listing.city, "country": listing.country,
        "tags": list(listing.tags or []), "verified": owner_verified(card), "trending_rank": rank, "connected": status, "listed_at": services.iso(listing.listed_at),
    }


def discover(user, request, params):
    tab = params.get("tab") or "all"
    if tab not in ("trending", "new", "all"):
        tab = "all"
    period = params.get("period") or "week"
    if period not in PERIODS:
        period = "week"
    size = int_param(params, "page_size", DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE)
    page = int_param(params, "page", 1, 1, 10_000)

    # Your own listed cards are in the list too, marked `is_you`, so you can see how you appear to others (no Connect for yourself).
    qs = eligible_listings()
    hidden = services.hidden_user_ids(user)
    if hidden:
        qs = qs.exclude(card__owner_id__in=hidden)
    qs = apply_filters(qs, params).select_related("card__workspace", "card__owner")

    ranks = {}
    if tab == "trending":
        ranks = dict(TrendingEntry.objects.filter(period=period).values_list("card_id", "rank"))
        listings = sorted(qs.filter(card_id__in=list(ranks)), key=lambda row: ranks[row.card_id])
        total = len(listings)
        rows = listings[(page - 1) * size: page * size]
    else:
        if tab == "new":
            qs = qs.filter(listed_at__gte=timezone.now() - timedelta(days=NEW_DAYS)).order_by("-listed_at", "-id")
        else:
            qs = qs.order_by("card__name", "id")
        total = qs.count()
        rows = list(qs[(page - 1) * size: page * size])
        ranks = dict(TrendingEntry.objects.filter(period=period, card_id__in=[r.card_id for r in rows]).values_list("card_id", "rank"))
    status = services.network_status(user, [r.card.owner_id for r in rows])
    results = [
        {**result_json(r, request, status.get(r.card.owner_id, "none"), ranks.get(r.card_id)), "is_you": r.card.owner_id == user.pk}
        for r in rows
    ]
    return {"results": results, "total": total, "page": page, "page_size": size, "has_more": page * size < total}
