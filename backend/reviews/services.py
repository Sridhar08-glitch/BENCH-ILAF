"""Reviews: checking what a buyer sends, the averages, and what the public and the owner see.

Averages only count visible reviews. The public JSON holds the buyer's first name, never the last name, phone or e-mail."""
from datetime import timedelta

from django.db.models import Avg, Count
from django.utils import timezone

from ilaf.errors import validation_error
from ilaf.utils import clean_line, clean_multiline, iso
from rest_framework.exceptions import ValidationError as DRFValidationError

from .models import Review

EDIT_DAYS = 7
LATEST = 5


def first_name(full):
    parts = (full or "").split()
    return (parts[0] if parts else "")[:40]


def _rating(value):
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= 5:
        return None
    return value


def clean_review(order, data):
    """The fields of a review from what the buyer sent: rating (1 to 5), optional title and text, optional product ratings."""
    errors = {}
    rating = _rating(data.get("rating"))
    if rating is None:
        errors["rating"] = ["Choose between 1 and 5 stars."]

    def text(name, limit, multiline):
        raw = data.get(name)
        if raw in (None, ""):
            return ""
        if not isinstance(raw, str):
            errors[name] = ["Must be text."]
            return ""
        try:
            return (clean_multiline if multiline else clean_line)(raw, limit)
        except DRFValidationError as exc:
            errors[name] = [str(m) for m in exc.detail]
            return ""

    title, body = text("title", 60, False), text("text", 600, True)
    ratings = {}
    raw = data.get("product_ratings")
    if raw not in (None, ""):
        ids = {str(i.get("product_id")) for i in (order.items or []) if isinstance(i, dict)}
        if not isinstance(raw, dict):
            errors["product_ratings"] = ["Must be an object of product ids and stars."]
        else:
            for key, value in raw.items():
                stars = _rating(value)
                if str(key) not in ids or stars is None:
                    errors["product_ratings"] = ["Rate only the products of this order, from 1 to 5 stars."]
                    break
                ratings[str(key)] = stars
    if errors:
        raise validation_error(errors)
    return {"rating": rating, "title": title, "text": body, "product_ratings": ratings}


def can_edit(review, now=None):
    return (now or timezone.now()) - review.created_at <= timedelta(days=EDIT_DAYS)


def buyer_json(review):
    """The buyer's own review, for the status page."""
    return {
        "rating": review.rating, "title": review.title, "text": review.text, "product_ratings": review.product_ratings,
        "owner_reply": review.owner_reply, "can_edit": can_edit(review), "created_at": iso(review.created_at),
    }


def public_json(review):
    """A review on the public page: first name, stars, words and the owner's answer. `verified_purchase` is always true."""
    return {
        "id": str(review.id), "name": review.buyer_name, "rating": review.rating, "title": review.title, "text": review.text,
        "owner_reply": review.owner_reply, "replied_at": iso(review.replied_at), "created_at": iso(review.created_at),
        "verified_purchase": True,
    }


def owner_json(review):
    order = review.order
    return {
        "id": str(review.id), "order_id": str(order.id), "order_number": order.number,
        "card_id": str(review.card_id) if review.card_id else None,
        "card_name": review.card.name if review.card_id else order.card_name,
        "name": review.buyer_name, "rating": review.rating, "title": review.title, "text": review.text,
        "product_ratings": [
            {"product_id": pid, "title": next((i.get("title", "") for i in order.items or [] if str(i.get("product_id")) == pid), ""), "rating": r}
            for pid, r in (review.product_ratings or {}).items()
        ],
        "status": review.status, "owner_reply": review.owner_reply, "replied_at": iso(review.replied_at),
        "verified_purchase": True, "created_at": iso(review.created_at),
    }


def _round(value):
    return round(float(value or 0), 1)


def shop_rating(card):
    """{average, count} of a card's visible reviews."""
    row = Review.objects.filter(card=card, status="visible").aggregate(avg=Avg("rating"), n=Count("id"))
    return {"average": _round(row["avg"]), "count": row["n"]}


def product_ratings(card):
    """{product_id: {average, count}} from the visible reviews of a card."""
    sums = {}
    for ratings in Review.objects.filter(card=card, status="visible").exclude(product_ratings={}).values_list("product_ratings", flat=True):
        for pid, stars in (ratings or {}).items():
            if isinstance(stars, int):
                total, n = sums.get(pid, (0, 0))
                sums[pid] = (total + stars, n + 1)
    return {pid: {"average": _round(t / n), "count": n} for pid, (t, n) in sums.items()}


NO_RATING = {"average": 0, "count": 0}


def attach_ratings(items, card):
    """Add `rating` {average, count} to each public product dict of a card (a product nobody rated has count 0)."""
    if not items:
        return items
    ratings = product_ratings(card)
    for item in items:
        item["rating"] = ratings.get(item["id"], NO_RATING)
    return items


def public_list(card):
    rows = Review.objects.filter(card=card, status="visible").order_by("-created_at")[:LATEST]
    return {"rating": shop_rating(card), "reviews": [public_json(r) for r in rows]}


def summary(qs):
    """Average, count and the number of reviews per star over the visible reviews in `qs`."""
    visible = qs.filter(status="visible")
    row = visible.aggregate(avg=Avg("rating"), n=Count("id"))
    counts = {r["rating"]: r["n"] for r in visible.values("rating").annotate(n=Count("id"))}
    return {"average": _round(row["avg"]), "count": row["n"], "distribution": {str(s): counts.get(s, 0) for s in range(1, 6)},
            "needs_reply": qs.filter(status="visible", owner_reply="").count(), "hidden": qs.filter(status="hidden").count()}
