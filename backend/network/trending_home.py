"""The "Trending now" row of the dashboard home: the best few trending cards, for every signed-in person.

Unlike Discover this needs no plan feature; it keeps the staff switch (the view sits behind NetworkAllowed) and every rule of
Discover: only eligible listings (published, listed, not hidden, owner active and not banned, company allows), the viewer's blocked
people left out, the viewer's own cards left out. The ranked list is cached briefly so the home page never costs more than a lookup.
"""
from django.core.cache import cache

from accounts.services import owner_verified

from . import services
from .discover import eligible_listings
from .models import TrendingEntry

HOME_SIZE = 8
CACHE_SECONDS = 120
CACHE_KEY = "network:trending-home:%s"


def ranked_card_ids(period="week"):
    """Card ids of the eligible trending cards in rank order (cached; the viewer's own exclusions come after)."""
    key = CACHE_KEY % period
    ids = cache.get(key)
    if ids is None:
        ranks = dict(TrendingEntry.objects.filter(period=period).order_by("rank").values_list("card_id", "rank"))
        if ranks:
            allowed = set(eligible_listings().filter(card_id__in=list(ranks)).values_list("card_id", flat=True))
            ids = [card_id for card_id in sorted(ranks, key=ranks.get) if card_id in allowed]
        else:
            ids = []
        cache.set(key, ids, CACHE_SECONDS)
    return ids


def clear_cache():
    for period in ("week", "month"):
        cache.delete(CACHE_KEY % period)


def trending_home(user, request, period="week", size=HOME_SIZE):
    ids = ranked_card_ids(period)
    if not ids:
        return {"results": [], "period": period}
    hidden = services.hidden_user_ids(user)
    rows = {
        row.card_id: row
        for row in eligible_listings().filter(card_id__in=ids[: size * 3]).select_related("card__owner", "card__workspace")
    }
    results = []
    for rank, card_id in enumerate(ids, start=1):
        row = rows.get(card_id)
        if row is None or row.card.owner_id == user.pk or row.card.owner_id in hidden:
            continue
        card = row.card
        summary = services.card_summary(card, request)
        results.append({
            "rank": rank, "card_id": summary["card_id"], "slug": summary["slug"], "public_url": summary["public_url"],
            "name": summary["name"], "title": summary["title"], "company": summary["company"], "photo_url": summary["photo_url"],
            "city": row.city, "industry": row.industry, "verified": owner_verified(card),
        })
        if len(results) >= size:
            break
    return {"results": results, "period": period}
