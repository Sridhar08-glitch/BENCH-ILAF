"""The marketplace of shops: who may be listed, and what the owner can change.

A shop is listed (the public pages and API show it) only while ALL of these hold:
  * the owner turned the listing on (`enabled`) and our team did not hide it (`hidden_by_staff`);
  * the card is published and not held by our team, and its owner account is active (a company card needs no person);
  * the company is not suspended or being deleted;
  * the card's plan is live and the plan includes the `store` feature (`paused` is refreshed on save and hourly by `refresh_marketplace`,
    so a public read needs no billing lookup per row);
  * at least 3 active products (switched on; sold-out ones count as active), counted live in the query;
  * the shop's "closed" switch is off (no store row means open), read live in the query.
"""
from django.db.models import Count, OuterRef, Q, Subquery
from django.db.models.functions import Coalesce
from django.utils import timezone

from ilaf.errors import validation_error
from ilaf.utils import clean_line

from . import categories
from .models import ShopListing

MIN_PRODUCTS = 3
TAGLINE_MAX = 80
CITY_MAX = 60


def product_count_sq():
    from cards.models import Product

    return Coalesce(Subquery(
        Product.objects.filter(card_id=OuterRef("card_id"), on=True).order_by().values("card_id").annotate(n=Count("id")).values("n")
    ), 0)


def eligible():
    """Listings the public marketplace may show right now (a plain queryset: no annotations, so it can be counted and grouped)."""
    base = (
        ShopListing.objects.filter(
            enabled=True, hidden_by_staff=False, paused=False,
            card__status="published", card__staff_hold=False,
            workspace__suspended_at__isnull=True, workspace__deleted_at__isnull=True, workspace__deletion_due_at__isnull=True,
        )
        .filter(
            Q(card__is_company=True, card__owner__isnull=True)
            | Q(card__owner__is_active=True, card__owner__deleted_at__isnull=True, card__owner__deletion_due_at__isnull=True)
        )
        .exclude(card__store_settings__closed=True)
        .annotate(n_products=product_count_sq())
        .filter(n_products__gte=MIN_PRODUCTS)
    )
    return ShopListing.objects.filter(pk__in=base.values("pk"))


def shop_state(card):
    from cards.models import StoreSettings

    row = StoreSettings.objects.filter(card=card).first()
    return row


def checklist(card):
    """What the owner sees: each condition on the card itself, and the number of active products."""
    from billing.entitlements import card_is_live
    from billing.features import workspace_allows

    store = shop_state(card)
    products = card.products.filter(on=True).count()
    live = card.status == "published" and not card.staff_hold and card_is_live(card)
    return {
        "published_card": bool(live),
        "three_products": products >= MIN_PRODUCTS,
        "shop_open": not (store and store.closed),
        "plan_store": bool(workspace_allows(card.workspace, "store")),
        "products": products,
    }


def is_paused(card):
    from billing.entitlements import card_is_live
    from billing.features import workspace_allows

    return not (card_is_live(card) and workspace_allows(card.workspace, "store"))


def search_text_of(card, listing):
    from support.assistant.textnorm import normalise

    titles = list(card.products.filter(on=True).order_by("order", "created_at").values_list("title", flat=True)[:60])
    parts = [card.company, card.name, listing.tagline, *titles]
    return normalise(" ".join(p for p in parts if p))[:2000]


def refresh_listing(listing):
    """Recompute `paused` and the search text of one listing (called on save and hourly)."""
    card = listing.card
    paused = is_paused(card)
    text = search_text_of(card, listing)
    if paused != listing.paused or text != listing.search_text:
        ShopListing.objects.filter(pk=listing.pk).update(paused=paused, search_text=text)
        listing.paused, listing.search_text = paused, text
        return True
    return False


def sweep():
    changed = 0
    for listing in ShopListing.objects.select_related("card__workspace").iterator():
        if refresh_listing(listing):
            changed += 1
    return changed


def _text(data, name, limit, errors, message):
    raw = data.get(name)
    if raw is None:
        return None
    if not isinstance(raw, str):
        errors[name] = [message]
        return None
    value = clean_line(raw, limit + 1)
    if len(value) > limit:
        errors[name] = [message]
        return None
    return value


def listing_json(card, listing, request):
    from ilaf.utils import file_url

    row = listing or ShopListing(card=card, workspace=card.workspace)
    checks = checklist(card)
    ready = all(checks[k] for k in ("published_card", "three_products", "shop_open", "plan_store"))
    return {
        "enabled": bool(row.enabled), "category": row.category, "tagline": row.tagline, "city": row.city, "country": row.country,
        "hidden_by_staff": bool(row.hidden_by_staff), "checklist": checks, "ready": ready,
        "listed": bool(row.enabled and ready and not row.hidden_by_staff),
        "categories": categories.labels(),
        "preview": {
            "name": card.company or card.name, "slug": card.slug or card.public_code,
            "cover_url": file_url(request, card.cover) or file_url(request, card.photo), "photo_url": file_url(request, card.photo),
        },
        "market_path": "/marketplace",
    }


def save_listing(card, data):
    """Create or update the listing of a card from the owner's request. A shop turned on without a category is refused."""
    data = data if isinstance(data, dict) else {}
    errors = {}
    listing = ShopListing.objects.filter(card=card).first() or ShopListing(card=card, workspace=card.workspace)
    if "enabled" in data:
        if isinstance(data["enabled"], bool):
            listing.enabled = data["enabled"]
        else:
            errors["enabled"] = ["Must be on or off."]
    if "category" in data:
        value = data["category"]
        if value in ("", None):
            listing.category = ""
        elif value in categories.KEYS:
            listing.category = value
        else:
            errors["category"] = ["Choose one of the categories."]
    tagline = _text(data, "tagline", TAGLINE_MAX, errors, "Keep the tagline to 80 characters.")
    if tagline is not None and "tagline" not in errors:
        listing.tagline = tagline
    city = _text(data, "city", CITY_MAX, errors, "Keep the city to 60 characters.")
    if city is not None and "city" not in errors:
        listing.city = city
    if "country" in data:
        value = data["country"]
        if value in ("", None):
            listing.country = ""
        elif isinstance(value, str) and len(value.strip()) == 2 and value.strip().isalpha():
            listing.country = value.strip().upper()
        else:
            errors["country"] = ["Use a 2-letter country code, like QA."]
    if listing.enabled and not listing.category and "category" not in errors:
        errors["category"] = ["Choose a category to list your shop."]
    if errors:
        raise validation_error(errors)
    listing.last_activity_at = timezone.now()
    listing.save()
    refresh_listing(listing)
    return listing
