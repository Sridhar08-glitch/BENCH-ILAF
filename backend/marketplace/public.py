"""The public marketplace (no sign-in): what the API returns and how it is searched, filtered and sorted.

Only the shop's public face leaves here: name, tagline, category, city, photos, rating, product count, three sample products and the
card link. Never an e-mail address, a phone number, the street address, an order or a customer.

`sort=popular` (the default) uses one score computed in the same query, from three parts that are all public facts:
    min(orders of the last 30 days that were not cancelled, 50) * 2
  + average rating * min(number of visible reviews, 10) / 2          (a shop nobody reviewed adds 0)
  + 3 when the listing is less than 60 days old                      (a small push for new shops)
Ties are broken by the last activity, then the id. `sort=new` is the newest listing first, `sort=rating` the best average first.
"""
from datetime import timedelta
from decimal import Decimal

from django.db.models import (
    Avg, Case, Count, Exists, ExpressionWrapper, F, FloatField, IntegerField, OuterRef, Q, Subquery, Value, When, Window,
)
from django.db.models.functions import Coalesce, Least, RowNumber
from django.utils import timezone

from . import categories, services

PAGE_SIZE = 24
MAX_CITIES = 60
MAX_COMBOS = 1000
MAX_FEATURED = 6
SORTS = ("popular", "new", "rating")


def int_param(params, key, default, low, high):
    try:
        return max(low, min(high, int(params.get(key, default))))
    except (TypeError, ValueError):
        return default


def annotated(qs, now=None):
    """Adds the numbers the cards and the sorts need, as sub-queries (one query for the whole page, no row-by-row lookups)."""
    from orders.models import Order
    from reviews.models import Review

    now = now or timezone.now()
    orders = Subquery(
        Order.objects.filter(card_id=OuterRef("card_id"), created_at__gte=now - timedelta(days=30)).exclude(status="cancelled")
        .order_by().values("card_id").annotate(n=Count("id")).values("n"), output_field=IntegerField())
    avg = Subquery(
        Review.objects.filter(card_id=OuterRef("card_id"), status="visible").order_by().values("card_id").annotate(a=Avg("rating")).values("a"),
        output_field=FloatField())
    count = Subquery(
        Review.objects.filter(card_id=OuterRef("card_id"), status="visible").order_by().values("card_id").annotate(n=Count("id")).values("n"),
        output_field=IntegerField())
    qs = qs.annotate(
        n_products=services.product_count_sq(), orders30=Coalesce(orders, 0),
        rating_avg=Coalesce(avg, 0.0, output_field=FloatField()), rating_n=Coalesce(count, 0),
    )
    return qs.annotate(score=ExpressionWrapper(
        Least(F("orders30"), Value(50)) * 2.0 + F("rating_avg") * Least(F("rating_n"), Value(10)) / 2.0
        + Case(When(created_at__gte=now - timedelta(days=60), then=Value(3.0)), default=Value(0.0), output_field=FloatField()),
        output_field=FloatField()))


def apply_search(qs, query):
    from cards.models import Product
    from support.assistant.textnorm import normalise

    for word in (query or "").strip()[:80].split()[:5]:
        plain = normalise(word)
        in_products = Exists(Product.objects.filter(card_id=OuterRef("card_id"), on=True).filter(Q(title__icontains=word) | Q(description__icontains=word)))
        cond = Q(card__name__icontains=word) | Q(card__company__icontains=word) | Q(tagline__icontains=word) | Q(in_products)
        if plain:
            cond |= Q(search_text__contains=plain)
        qs = qs.filter(cond)
    return qs


def apply_filters(qs, params, skip=()):
    category = (params.get("category") or "").strip().lower()
    if category and "category" not in skip:
        qs = qs.filter(category=category) if category in categories.KEYS else qs.none()
    city = (params.get("city") or "").strip()
    if city and "city" not in skip:
        qs = qs.filter(city__iexact=city[:60])
    country = (params.get("country") or "").strip().upper()
    if country and "country" not in skip:
        qs = qs.filter(country=country[:2])
    if params.get("delivery") in ("1", "true"):
        qs = qs.exclude(card__store_settings__pickup_only=True)
    if params.get("open") in ("1", "true"):
        qs = qs.exclude(card__store_settings__closed=True)  # closed shops are never listed; kept so the filter stays true if that changes
    return qs


def order_options(store):
    """Delivery and pickup from the shop's store settings; dine-in only when the settings have such a switch (read defensively)."""
    out = {"delivery": not bool(store and store.pickup_only), "pickup": True}
    if store is not None and hasattr(store, "pickup_enabled"):
        out["pickup"] = bool(store.pickup_enabled)
    for name in ("dine_in", "dine_in_enabled"):
        if store is not None and hasattr(store, name):
            out["dine_in"] = bool(getattr(store, name))
            break
    return out


def sample_products(card_ids, request):
    from cards.models import Product
    from cards.product_details import cover_url

    rows = (
        Product.objects.filter(card_id__in=card_ids, on=True)
        .annotate(rn=Window(RowNumber(), partition_by=F("card_id"), order_by=[F("order").asc(), F("created_at").asc()]))
        .filter(rn__lte=3).prefetch_related("images").order_by("card_id", "rn")
    )
    out = {}
    for p in rows:
        out.setdefault(p.card_id, []).append({
            "title": p.title, "price": str(Decimal(p.price).quantize(Decimal("0.01"))), "currency": p.currency, "image_url": cover_url(p, request),
        })
    return out


def _store_of(card):
    try:
        return card.store_settings
    except Exception:  # no store row: the shop is open with no fee
        return None


def items_json(rows, request):
    from ilaf.utils import file_url

    samples = sample_products([r.card_id for r in rows], request)
    out = []
    for r in rows:
        card = r.card
        store = _store_of(card)
        slug = card.slug or card.public_code
        out.append({
            "slug": slug, "name": card.company or card.name, "tagline": r.tagline, "category": r.category, "city": r.city, "country": r.country,
            "cover_url": file_url(request, card.cover) or file_url(request, card.photo), "photo_url": file_url(request, card.photo),
            "rating": {"average": round(float(getattr(r, "rating_avg", 0) or 0), 1), "count": int(getattr(r, "rating_n", 0) or 0)},
            "product_count": int(getattr(r, "n_products", 0) or 0), "sample_products": samples.get(r.card_id, []),
            "open_now": not bool(store and store.closed), "order_options": order_options(store),
            "featured": bool(r.featured), "public_url": f"/c/{slug}", "report_url": f"/c/{slug}/report",
        })
    return out


def facets(base, params):
    cats = {
        row["category"]: row["n"]
        for row in apply_filters(base, params, skip=("category", "city")).exclude(category="").values("category").annotate(n=Count("id"))
    }
    cities = {}
    for row in apply_filters(base, params, skip=("city",)).exclude(city="").values("city").annotate(n=Count("id")):
        slot = cities.setdefault(row["city"].strip().lower(), {"city": row["city"].strip(), "count": 0})
        slot["count"] += row["n"]
    top = sorted(cities.values(), key=lambda c: (-c["count"], c["city"].lower()))[:MAX_CITIES]
    return {"categories": [{"category": k, "count": cats[k]} for k in categories.KEYS if k in cats], "cities": top}


def combos(base):
    """Every (category, city) pair that has shops, with its count: the pages the sitemap lists, in one query."""
    pairs = {}
    for row in base.exclude(category="").exclude(city="").values("category", "city").annotate(n=Count("id")):
        slot = pairs.setdefault((row["category"], row["city"].strip().lower()), {"category": row["category"], "city": row["city"].strip(), "count": 0})
        slot["count"] += row["n"]
    order = {k: i for i, k in enumerate(categories.KEYS)}
    return sorted(pairs.values(), key=lambda c: (order.get(c["category"], len(order)), -c["count"], c["city"].lower()))[:MAX_COMBOS]


def marketplace(request, params):
    base = services.eligible()
    qs = annotated(apply_search(apply_filters(base, params), params.get("q")))
    try:
        min_rating = float(params.get("min_rating") or 0)
    except (TypeError, ValueError):
        min_rating = 0
    if min_rating > 0:
        qs = qs.filter(rating_n__gt=0, rating_avg__gte=min(min_rating, 5))
    sort = params.get("sort") if params.get("sort") in SORTS else "popular"
    order = {"popular": ("-score", "-last_activity_at", "-id"), "new": ("-created_at", "-id"), "rating": ("-rating_avg", "-rating_n", "-id")}[sort]
    qs = qs.order_by(*order).select_related("card", "card__store_settings")
    page = int_param(params, "page", 1, 1, 10_000)
    total = qs.count()
    rows = list(qs[(page - 1) * PAGE_SIZE: page * PAGE_SIZE])
    featured_rows = []
    if page == 1 and not (params.get("q") or "").strip():
        featured = annotated(apply_filters(base.filter(featured=True), params)).order_by("-featured_at", "-id")
        featured_rows = list(featured.select_related("card", "card__store_settings")[:MAX_FEATURED])
    items = items_json(rows + featured_rows, request)
    out = {
        "results": items[:len(rows)], "featured": items[len(rows):],
        "total": total, "page": page, "page_size": PAGE_SIZE, "has_more": page * PAGE_SIZE < total,
        "facets": facets(base, params),
    }
    if params.get("combos") == "1":
        out["facets"]["combos"] = combos(base)
    return out
