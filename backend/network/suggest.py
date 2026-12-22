"""Suggested connections: cards a person could connect with, ranked by simple rules (no external AI).

Points: same industry +3, same city +2, same country +1, a card that is trending this week +1. A candidate with no point at all
is left out. The reasons come back as short codes the app words in the person's language."""
from . import discover, services
from .models import CardListing, Connection, TrendingEntry

LIMIT = 10
POINTS = {"same_industry": 3, "same_city": 2, "same_country": 1, "trending": 1}
POOL = 400  # how many eligible listings are scored at most


def _same(a, b):
    a, b = (a or "").strip().lower(), (b or "").strip().lower()
    return bool(a) and a == b


def score(mine, other, trending=False):
    """(points, reasons) for one candidate. `mine` and `other` are dicts with industry, city and country (a listing works too via
    `profile`). Pure: no database access."""
    reasons = []
    if _same(mine.get("industry"), other.get("industry")):
        reasons.append("same_industry")
    if _same(mine.get("city"), other.get("city")):
        reasons.append("same_city")
    if _same(mine.get("country"), other.get("country")):
        reasons.append("same_country")
    if trending:
        reasons.append("trending")
    return sum(POINTS[r] for r in reasons), reasons


def rank(mine, candidates, limit=LIMIT):
    """candidates: [(key, profile dict, trending bool)]. Returns [(key, points, reasons)] best first, points above zero only.
    Ties break on the key, so the order is stable."""
    scored = []
    for key, profile, trending in candidates:
        points, reasons = score(mine, profile, trending)
        if points > 0:
            scored.append((key, points, reasons))
    scored.sort(key=lambda row: (-row[1], str(row[0])))
    return scored[:limit]


def profile(listing):
    return {"industry": listing.industry, "city": listing.city, "country": listing.country}


def suggestions(user, request, limit=LIMIT):
    mine_rows = list(CardListing.objects.filter(card__owner=user, listed=True, state="ok").exclude(card__is_company=True))
    # The person's own listed cards give the profile; with several, the one listed first wins field by field.
    mine = {"industry": "", "city": "", "country": ""}
    for row in sorted(mine_rows, key=lambda r: (r.listed_at is None, r.listed_at)):
        for key, value in profile(row).items():
            mine[key] = mine[key] or value
    skip = services.hidden_user_ids(user)
    skip.add(user.pk)
    skip.update(
        Connection.objects.filter(status__in=Connection.ACTIVE, requester=user).values_list("target_id", flat=True)
    )
    skip.update(
        Connection.objects.filter(status__in=Connection.ACTIVE, target=user).values_list("requester_id", flat=True)
    )
    qs = discover.eligible_listings().exclude(card__owner_id__in=skip).select_related("card__workspace", "card__owner").order_by("id")[:POOL]
    listings = list(qs)
    trending = set(TrendingEntry.objects.filter(period="week", card_id__in=[r.card_id for r in listings]).values_list("card_id", flat=True))
    by_card = {r.card_id: r for r in listings}
    chosen, seen_owners = [], set()
    ranked = rank(mine, [(r.card_id, profile(r), r.card_id in trending) for r in listings], limit=POOL)
    for card_id, points, reasons in ranked:
        row = by_card[card_id]
        if row.card.owner_id in seen_owners:
            continue  # one suggestion per person, even with several cards
        seen_owners.add(row.card.owner_id)
        chosen.append((row, points, reasons))
        if len(chosen) >= limit:
            break
    return [
        {**discover.result_json(row, request, "none", None), "score": points, "reasons": reasons} for row, points, reasons in chosen
    ]
