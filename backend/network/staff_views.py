"""The people network in the staff area (permission key `network`, roles admin and support): reports, listings and bans.

A report shows the reported message and up to 10 messages before it, nothing else of the conversation. Every write is in the staff audit
log (network.report_handled, network.listing_hidden, network.listing_restored, network.user_banned, network.user_unbanned)."""
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework.response import Response

from accounts.models import User
from ilaf.errors import ApiError, validation_error
from ilaf.utils import iso
from staff import services as staff_services
from staff.common import paged, person_json
from staff.perms_map import roles_for
from staff.permissions import StaffView

from . import services
from .models import Block, CardListing, Connection, Message, NetworkEvent, Report

ACTIONS = ("hide_listing", "ban_user", "none")


def not_found():
    return ApiError("not_found", "Not found.", 404)


def note_of(data):
    note = services.clean_text(data.get("note"), 501, multiline=True)
    if len(note) > 500:
        raise validation_error({"note": ["The note can have up to 500 characters."]})
    return note


def body_of(request):
    return request.data if isinstance(request.data, dict) else {}


def report_json(report):
    return {
        "id": report.pk, "kind": report.kind, "reason": report.reason, "note": report.note, "status": report.status,
        "created_at": iso(report.created_at),
        "reporter": person_json(report.reporter), "target": person_json(report.target_user),
        "target_banned": bool(report.target_user_id and report.target_user.network_banned),
        "card": {"id": str(report.card_id), "name": report.card.name, "slug": report.card.slug or report.card.public_code} if report.card_id else None,
        "messages": report.snapshot or [],
        "handled_by": person_json(report.handled_by), "handled_at": iso(report.handled_at), "handled_action": report.handled_action,
        "handled_note": report.handled_note,
    }


def listing_row(listing):
    card = listing.card
    return {
        "card_id": str(card.id), "slug": card.slug or card.public_code, "name": card.name, "title": card.title, "company": card.company,
        "owner": person_json(card.owner), "owner_banned": bool(card.owner_id and card.owner.network_banned),
        "listed": listing.listed, "state": listing.state, "industry": listing.industry, "city": listing.city, "country": listing.country,
        "headline": listing.headline, "tags": list(listing.tags or []), "listed_at": iso(listing.listed_at),
        "hidden_note": listing.hidden_note, "hidden_at": iso(listing.hidden_at),
    }


class NetworkStaffView(StaffView):
    perm = "network"
    write_roles = roles_for("network")


# ---------------------------------------------------------------- reports
class ReportsView(NetworkStaffView):
    def get(self, request):
        status = request.query_params.get("status") or "open"
        qs = Report.objects.select_related("reporter", "target_user", "card", "handled_by").order_by("created_at" if status == "open" else "-created_at", "id")
        if status in ("open", "dismissed", "actioned"):
            qs = qs.filter(status=status)
        return Response(paged(request, qs, report_json, 25))


def _open_report(report_id):
    report = Report.objects.select_related("reporter", "target_user", "card", "handled_by").filter(pk=report_id).first()
    if report is None:
        raise not_found()
    if report.status != "open":
        raise ApiError("not_open", "This report is already closed.", 409)
    return report


def _hide(request, listing, note):
    listing.state, listing.hidden_by, listing.hidden_at, listing.hidden_note = "hidden", request.user, timezone.now(), note
    listing.save(update_fields=["state", "hidden_by", "hidden_at", "hidden_note", "updated_at"])
    staff_services.log(request, "network.listing_hidden", "card", listing.card_id, listing.card.name, {"note": note})


def _ban(request, user, note):
    if not user.network_banned:
        user.network_banned = True
        user.save(update_fields=["network_banned"])
    CardListing.objects.filter(card__owner=user, listed=True).update(listed=False)
    staff_services.log(request, "network.user_banned", "user", user.pk, user.email, {"note": note})


class DismissView(NetworkStaffView):
    @transaction.atomic
    def post(self, request, report_id):
        report = _open_report(report_id)
        note = note_of(body_of(request))
        report.status, report.handled_by, report.handled_at, report.handled_action, report.handled_note = "dismissed", request.user, timezone.now(), "dismiss", note
        report.save()
        staff_services.log(request, "network.report_handled", "report", report.pk, report.reason, {"action": "dismiss", "note": note})
        return Response(report_json(report))


class ActionView(NetworkStaffView):
    @transaction.atomic
    def post(self, request, report_id):
        report = _open_report(report_id)
        data = body_of(request)
        action = data.get("action")
        if action not in ACTIONS:
            raise validation_error({"action": ["Choose hide_listing, ban_user or none."]})
        note = note_of(data)
        if action == "hide_listing":
            listing = CardListing.objects.select_related("card").filter(card_id=report.card_id).first() if report.card_id else None
            if listing is None:
                raise validation_error({"action": ["This report has no listed card to hide."]})
            _hide(request, listing, note)
        elif action == "ban_user":
            if report.target_user is None:
                raise validation_error({"action": ["This report has no person to ban."]})
            _ban(request, report.target_user, note)
        report.status, report.handled_by, report.handled_at, report.handled_action, report.handled_note = "actioned", request.user, timezone.now(), action, note
        report.save()
        staff_services.log(request, "network.report_handled", "report", report.pk, report.reason, {"action": action, "note": note})
        return Response(report_json(report))


# ---------------------------------------------------------------- listings
class ListingsView(NetworkStaffView):
    def get(self, request):
        qs = CardListing.objects.select_related("card__owner").order_by("-updated_at", "-id")
        state = request.query_params.get("state")
        if state in ("ok", "hidden"):
            qs = qs.filter(state=state)
        if request.query_params.get("listed") in ("true", "1"):
            qs = qs.filter(listed=True)
        q = (request.query_params.get("q") or "").strip()[:80]
        if q:
            qs = qs.filter(
                Q(card__name__icontains=q) | Q(card__title__icontains=q) | Q(card__company__icontains=q) | Q(headline__icontains=q)
                | Q(card__owner__email__icontains=q)
            )
        return Response(paged(request, qs, listing_row, 25))


class ListingDetailView(NetworkStaffView):
    @transaction.atomic
    def patch(self, request, card_id):
        listing = CardListing.objects.select_related("card__owner").filter(card_id=card_id).first()
        if listing is None:
            raise not_found()
        data = body_of(request)
        state = data.get("state")
        if state not in ("ok", "hidden"):
            raise validation_error({"state": ["Choose ok or hidden."]})
        note = note_of(data)
        if state != listing.state:
            if state == "hidden":
                _hide(request, listing, note)
            else:
                listing.state, listing.hidden_by, listing.hidden_at, listing.hidden_note = "ok", None, None, ""
                listing.save(update_fields=["state", "hidden_by", "hidden_at", "hidden_note", "updated_at"])
                staff_services.log(request, "network.listing_restored", "card", listing.card_id, listing.card.name, {"note": note})
        else:
            staff_services.log(request, "network.listing_hidden" if state == "hidden" else "network.listing_restored", "card", listing.card_id, listing.card.name, {"note": note, "unchanged": True})
        return Response(listing_row(listing))


# ---------------------------------------------------------------- bans
class BanView(NetworkStaffView):
    @transaction.atomic
    def post(self, request, user_id):
        user = User.objects.filter(pk=user_id).first()
        if user is None:
            raise not_found()
        _ban(request, user, note_of(body_of(request)))
        return Response({"user": person_json(user), "network_banned": True})


class UnbanView(NetworkStaffView):
    @transaction.atomic
    def post(self, request, user_id):
        user = User.objects.filter(pk=user_id).first()
        if user is None:
            raise not_found()
        user.network_banned = False
        user.save(update_fields=["network_banned"])
        staff_services.log(request, "network.user_unbanned", "user", user.pk, user.email, {"note": note_of(body_of(request))})
        return Response({"user": person_json(user), "network_banned": False})


# ---------------------------------------------------------------- numbers
class StatsView(NetworkStaffView):
    def get(self, request):
        now = timezone.now()
        week = now - timedelta(days=7)
        listings = CardListing.objects.aggregate(
            listed=Count("id", filter=Q(listed=True)), hidden=Count("id", filter=Q(state="hidden")),
        )
        connections = Connection.objects.aggregate(
            accepted=Count("id", filter=Q(status="accepted")), pending=Count("id", filter=Q(status="pending")),
            new_week=Count("id", filter=Q(created_at__gte=week)),
        )
        return Response({
            "listings": listings,
            "connections": connections,
            "messages_week": Message.objects.filter(created_at__gte=week).count(),
            "open_reports": Report.objects.filter(status="open").count(),
            "banned_users": User.objects.filter(network_banned=True).count(),
            "blocks": Block.objects.count(),
            "events_kept": NetworkEvent.objects.count(),
        })
