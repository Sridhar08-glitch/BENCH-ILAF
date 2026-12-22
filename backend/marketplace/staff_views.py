"""The marketplace in the staff area: look at every listing, hide or restore a shop, feature a shop (read: all staff; write: admins).
Every write is in the staff audit log (marketplace.hidden, marketplace.unhidden, marketplace.featured, marketplace.unfeatured)."""
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.response import Response

from ilaf.errors import ApiError
from ilaf.utils import clean_line, iso
from staff import services as staff_services
from staff.common import paged, person_json
from staff.permissions import StaffView

from . import services
from .models import ShopListing


def row_json(listing):
    card = listing.card
    return {
        "card_id": str(card.id), "slug": card.slug or card.public_code, "name": card.company or card.name, "owner": person_json(card.owner),
        "enabled": listing.enabled, "category": listing.category, "tagline": listing.tagline, "city": listing.city, "country": listing.country,
        "hidden_by_staff": listing.hidden_by_staff, "hidden_note": listing.hidden_note, "hidden_at": iso(listing.hidden_at),
        "featured": listing.featured, "featured_at": iso(listing.featured_at), "paused": listing.paused,
        "card_status": card.status, "updated_at": iso(listing.updated_at), "last_activity_at": iso(listing.last_activity_at),
    }


def _listing(card_id):
    listing = ShopListing.objects.select_related("card__owner").filter(card_id=card_id).first()
    if listing is None:
        raise ApiError("not_found", "Not found.", 404)
    return listing


def _note(request):
    data = request.data if isinstance(request.data, dict) else {}
    return clean_line(data.get("note") or "", 300) if isinstance(data.get("note") or "", str) else ""


class ListingsView(StaffView):
    def get(self, request):
        qs = ShopListing.objects.select_related("card__owner").order_by("-updated_at", "-id")
        state = request.query_params.get("state")
        if state == "hidden":
            qs = qs.filter(hidden_by_staff=True)
        elif state == "featured":
            qs = qs.filter(featured=True)
        elif state == "listed":
            qs = services.eligible().select_related("card__owner").order_by("-updated_at", "-id")
        elif state == "enabled":
            qs = qs.filter(enabled=True)
        q = (request.query_params.get("q") or "").strip()[:80]
        if q:
            qs = qs.filter(Q(card__name__icontains=q) | Q(card__company__icontains=q) | Q(tagline__icontains=q) | Q(city__icontains=q) | Q(card__owner__email__icontains=q))
        return Response(paged(request, qs, row_json, 25))


class _Action(StaffView):
    action = ""

    @transaction.atomic
    def post(self, request, card_id):
        listing = _listing(card_id)
        note = _note(request)
        self.apply(request, listing, note)
        listing.save()
        staff_services.log(request, f"marketplace.{self.action}", "card", listing.card_id, listing.card.company or listing.card.name, {"note": note})
        return Response(row_json(listing))

    def apply(self, request, listing, note):
        raise NotImplementedError


class HideView(_Action):
    action = "hidden"

    def apply(self, request, listing, note):
        listing.hidden_by_staff, listing.hidden_by, listing.hidden_at, listing.hidden_note = True, request.user, timezone.now(), note


class UnhideView(_Action):
    action = "unhidden"

    def apply(self, request, listing, note):
        listing.hidden_by_staff, listing.hidden_by, listing.hidden_at, listing.hidden_note = False, None, None, ""


class FeatureView(_Action):
    action = "featured"

    def apply(self, request, listing, note):
        listing.featured, listing.featured_at = True, timezone.now()


class UnfeatureView(_Action):
    action = "unfeatured"

    def apply(self, request, listing, note):
        listing.featured, listing.featured_at = False, None
