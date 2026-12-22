"""The public business directory (no sign-in). It lists exactly the cards Discover may list (`discover.eligible_listings`: opt-in,
published, plan live, not a company card, company network switch) and shows only name, title, company, city, country, industry,
photo and the card link. Never an e-mail address, a phone number, the headline or tags. Behind the `public_directory` switch."""
from django.db.models import Count

from . import discover
from .models import INDUSTRIES

PAGE_SIZE = 24
MAX_CITIES = 60
MAX_COMBOS = 1000


def listings():
    return discover.eligible_listings().filter(paused=False)


def item_json(listing, request):
    from cards.services import public_url
    from ilaf.utils import file_url

    card = listing.card
    return {
        "name": card.name, "title": card.title, "company": card.company,
        "city": listing.city, "country": listing.country, "industry": listing.industry,
        "photo_url": file_url(request, card.photo), "slug": card.slug or card.public_code, "public_url": public_url(card),
    }


def facets(qs):
    industries = {row["industry"]: row["n"] for row in qs.exclude(industry="").values("industry").annotate(n=Count("id"))}
    cities = {}
    for row in qs.exclude(city="").values("city", "industry", "country").annotate(n=Count("id")):
        key = row["city"].strip().lower()
        slot = cities.setdefault(key, {"city": row["city"].strip(), "count": 0})
        slot["count"] += row["n"]
    top = sorted(cities.values(), key=lambda c: (-c["count"], c["city"].lower()))[:MAX_CITIES]
    return {
        "industries": [{"industry": i, "count": industries[i]} for i in INDUSTRIES if i in industries],
        "cities": top,
    }


def combos(qs):
    """Every (industry, city) pair that has people, with its count: the pages the sitemap lists, in one query. Cities that differ only by
    case or spaces are one pair; the industries come in the fixed INDUSTRIES order, the biggest cities first."""
    pairs = {}
    for row in qs.exclude(industry="").exclude(city="").values("industry", "city").annotate(n=Count("id")):
        slot = pairs.setdefault((row["industry"], row["city"].strip().lower()), {"industry": row["industry"], "city": row["city"].strip(), "count": 0})
        slot["count"] += row["n"]
    order = {name: i for i, name in enumerate(INDUSTRIES)}
    ranked = sorted(pairs.values(), key=lambda c: (order.get(c["industry"], len(order)), -c["count"], c["city"].lower()))
    return ranked[:MAX_COMBOS]


def directory(request, params):
    qs = discover.apply_filters(listings(), params, public=True).select_related("card__workspace", "card__owner")
    qs = qs.order_by("card__name", "id")
    page = discover.int_param(params, "page", 1, 1, 10_000)
    total = qs.count()
    rows = list(qs[(page - 1) * PAGE_SIZE: page * PAGE_SIZE])
    out = {
        "results": [item_json(r, request) for r in rows],
        "total": total, "page": page, "page_size": PAGE_SIZE, "has_more": page * PAGE_SIZE < total,
        "facets": facets(discover.apply_filters(listings(), {k: v for k, v in params.items() if k in ("industry", "country")})),
    }
    if params.get("combos") == "1":  # for the sitemap: all (industry, city) pairs without one request per industry
        out["facets"]["combos"] = combos(listings())
    return out
