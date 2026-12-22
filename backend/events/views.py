"""Events. Owner side: managers of a workspace manage events and read registrations. Public side: anybody lists the upcoming
public events of a card's workspace, reads one, and registers (honeypot, throttle and a consent tick like the contact form)."""
import csv
import uuid

from html import escape

from django.conf import settings
from django.http import Http404, HttpResponse, StreamingHttpResponse
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from cards.slugs import resolve_card
from ilaf.errors import ApiError, validation_error
from ilaf.throttles import PublicLeadThrottle, PublicReadThrottle
from ilaf.utils import run_after_response
from leads import services as lead_services
from leads.views import _csv_safe, _Echo, lead_access
from operations import audit
from public.views import PublicBase, card_state
from workspaces.access import MANAGER_ROLES

from . import organiser, services
from .models import Event


def _body(request):
    return request.data if isinstance(request.data, dict) else {}


def _event_or_404(workspace, event_id):
    event = Event.objects.filter(workspace=workspace, pk=event_id).first()
    if event is None:
        raise Http404
    return event


# ---------------------------------------------------------------- owner side
class EventsView(APIView):
    def get(self, request, workspace_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        which = request.query_params.get("when") or "all"
        if which not in ("all", "upcoming", "past"):
            raise validation_error({"when": ["Choose all, upcoming or past."]})
        now = timezone.now()
        qs = Event.objects.filter(workspace=workspace)
        upcoming_ids = set(services.upcoming_qs(workspace, now).values_list("pk", flat=True))
        if which == "upcoming":
            qs = qs.filter(pk__in=upcoming_ids)
        elif which == "past":
            qs = qs.exclude(pk__in=upcoming_ids)
        rows = list(qs.order_by("-starts_at", "id")[:500])
        return Response({"results": [services.event_json(e, owner=True, now=now) for e in rows], "limit": services.upcoming_limit(workspace)})

    def post(self, request, workspace_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        fields = services.clean_event(_body(request))
        if services.is_upcoming(Event(workspace=workspace, **fields)):
            services.check_limit(workspace)
        event = Event.objects.create(workspace=workspace, created_by=request.user, **fields)
        return Response(services.event_json(event, owner=True), status=201)


class EventDetailView(APIView):
    def get(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        return Response(services.event_json(_event_or_404(workspace, event_id), owner=True))

    def patch(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        was_upcoming = services.is_upcoming(event)
        fields = services.clean_event(_body(request), current=event)
        if fields.get("capacity") is not None and fields["capacity"] < event.registrations.count():
            raise validation_error({"capacity": ["The capacity cannot be lower than the people already registered."]})
        for key, value in fields.items():
            setattr(event, key, value)
        if services.is_upcoming(event) and not was_upcoming:
            services.check_limit(workspace, exclude=event)
        event.save()
        return Response(services.event_json(event, owner=True))

    def delete(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        _event_or_404(workspace, event_id).delete()
        return Response(status=204)


class RegistrationsView(APIView):
    def get(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        rows = event.registrations.order_by("created_at", "id")[:2000]
        return Response({"event": services.event_json(event, owner=True), "results": [services.registration_json(r) for r in rows]})


class CheckInView(APIView):
    """POST .../events/{id}/check-in {code}: mark the person with that code as arrived (a second call changes nothing).
    PATCH with the same body undoes it. 404 for an unknown code or a code of another event."""

    def post(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        row, first = services.check_in(event, _body(request).get("code"))
        return Response({"registration": services.registration_json(row), "already_checked_in": not first,
                         "checked_in_count": event.registrations.filter(checked_in_at__isnull=False).count()})

    def patch(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        row = services.undo_check_in(event, _body(request).get("code"))
        return Response({"registration": services.registration_json(row),
                        "checked_in_count": event.registrations.filter(checked_in_at__isnull=False).count()})


class ReportView(APIView):
    """GET .../events/{id}/report: the organiser numbers (totals, registrations per day, by company, no-shows)."""

    def get(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        return Response(organiser.organiser_report(_event_or_404(workspace, event_id)))


class ReportExportView(APIView):
    """GET .../events/{id}/report/export: the pack as one CSV (registrations with check-in, then the team's leads)."""

    def get(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES, export=True)
        event = _event_or_404(workspace, event_id)
        audit.log(request, workspace, "event.pack_exported", "events", str(event.id), event.title, {"registrations": event.registrations.count()})
        writer = csv.writer(_Echo())

        def lines():
            for index, row in enumerate(organiser.pack_csv_rows(event)):
                cells = row if index == 0 else [_csv_safe(c) for c in row]
                yield ("﻿" if index == 0 else "") + writer.writerow(cells)

        response = StreamingHttpResponse(lines(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="event-pack.csv"'
        response["Cache-Control"] = "no-store"
        return response


class FollowUpView(APIView):
    """POST .../events/{id}/follow-up {subject, message, only_checked_in?}: mail the registrants after the response. Once per event
    per 24 hours (429 rate_limited), at most 1000 people, never to those who unsubscribed."""

    def post(self, request, workspace_id, event_id):
        from .mail import send_follow_up

        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        subject, message, only = services.clean_follow_up(_body(request))
        ids = services.reserve_follow_up(event, subject, message, only)
        run_after_response(send_follow_up, event.pk, ids, subject, message)
        audit.log(request, workspace, "event.follow_up_sent", "events", str(event.id), event.title, {"recipients": len(ids)})
        event.refresh_from_db()
        return Response({"queued": len(ids), "event": services.event_json(event, owner=True)})


class RegistrationsExportView(APIView):
    def get(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES, export=True)
        event = _event_or_404(workspace, event_id)
        audit.log(request, workspace, "event.registrations_exported", "events", str(event.id), event.title, {"rows": event.registrations.count()})
        writer = csv.writer(_Echo())

        def lines():
            for index, row in enumerate(services.csv_rows(event)):
                cells = row if index == 0 else [_csv_safe(c) for c in row]
                yield ("﻿" if index == 0 else "") + writer.writerow(cells)

        response = StreamingHttpResponse(lines(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="event-registrations.csv"'
        response["Cache-Control"] = "no-store"
        return response


# ---------------------------------------------------------------- public side
def _public_ok(workspace):
    return workspace.suspended_at is None and workspace.deleted_at is None and workspace.deletion_due_at is None


class PublicCardEventsView(PublicBase):
    """GET public/cards/{key}/upcoming-events: the upcoming public events of the card's workspace, soonest first."""

    def get(self, request, key):
        card = resolve_card(key)
        if card is None or card_state(card) != "live" or not _public_ok(card.workspace):
            raise Http404
        rows = services.upcoming_qs(card.workspace).filter(public=True).order_by("starts_at", "id")[:50]
        return Response({"results": [services.event_json(e) for e in rows]})


class PublicWorkspaceEventsView(PublicBase):
    """GET public/workspaces/{id}/events: the same list by workspace id."""

    def get(self, request, workspace_id):
        from workspaces.models import Workspace

        workspace = Workspace.objects.filter(pk=workspace_id).first()
        if workspace is None or not _public_ok(workspace):
            raise Http404
        rows = services.upcoming_qs(workspace).filter(public=True).order_by("starts_at", "id")[:50]
        return Response({"results": [services.event_json(e) for e in rows]})


def _public_event_or_404(event_id):
    event = Event.objects.select_related("workspace").filter(pk=event_id, public=True).first()
    if event is None or not _public_ok(event.workspace):
        raise Http404
    return event


class PublicEventView(PublicBase):
    def get(self, request, event_id):
        event = _public_event_or_404(event_id)
        data = services.event_json(event)
        data["upcoming"] = services.is_upcoming(event)
        data["host"] = event.workspace.name if event.workspace.kind == "company" else ""
        return Response(data)


class PublicPeopleView(PublicBase):
    """POST public/events/{id}/people {code}: the attendee directory (name and company of the people who opted in) for someone who
    holds a check-in code of this event. Never an e-mail or phone. 404 for a wrong code or a directory that is off."""

    throttle_classes = [PublicLeadThrottle]

    def post(self, request, event_id):
        event = _public_event_or_404(event_id)
        rows = organiser.directory_for(event, _body(request).get("code"))
        return Response({"event": {"id": str(event.id), "title": event.title}, "count": len(rows), "results": rows})


class PublicRegisterView(PublicBase):
    """POST public/events/{id}/register. Body: name, email, phone?, company?, note?, directory_opt_in? (list me in the attendee directory; kept only when the event has one), consent (must be true), card? (a card key the
    visitor came from), website_url (honeypot, leave empty). 201 for a new registration, 200 with the same body when the e-mail
    had already registered. 400 validation_error on field "event" ("This event is full.") when there is no room."""

    throttle_classes = [PublicLeadThrottle]

    def post(self, request, event_id):
        data = _body(request)
        if lead_services.is_honeypot(data):
            # Same shape as a real new registration (a bot learns nothing), but nothing is stored and the code is not real.
            return Response({"id": str(uuid.uuid4()), "registered": True, "event_id": str(event_id), "checkin_code": services.new_code()}, status=201)
        event = _public_event_or_404(event_id)
        if not services.is_upcoming(event):
            raise ApiError("not_found", "This event is over.", 404)
        lead_services.check_not_too_fast(data)
        lead_services.check_consent(data)
        card = None
        key = data.get("card")
        if isinstance(key, str) and key.strip():
            found = resolve_card(key)
            if found is not None and found.workspace_id == event.workspace_id:
                card = found
        row, created = services.register(event, data, card)
        if created:  # a repeat registration changes nothing and tells nobody
            from notify.owner_mail import notify_new_registration

            run_after_response(notify_new_registration, row.pk)
        out = {"id": str(row.id), "registered": True, "event_id": str(event.id)}
        if created:  # the code is only handed to the person who just registered, never to a repeat request with just an e-mail
            out["checkin_code"] = row.checkin_code
        return Response(out, status=201 if created else 200)


def _unsub_page(title, message, token="", undo=False):
    form = ""
    if undo and token:
        form = (f'<form method="post"><input type="hidden" name="token" value="{escape(token, quote=True)}">'
                f'<input type="hidden" name="resubscribe" value="1"><button>Undo</button></form>')
    html = (
        f'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<title>{escape(title)}</title></head><body style="font-family:{settings.BRAND_FONT};color:{settings.BRAND_BLACK};">'
        f'<div style="max-width:460px;margin:12vh auto;padding:0 24px;"><h1 style="font-size:22px;">{escape(title)}</h1>'
        f'<p style="line-height:1.6;color:{settings.BRAND_MUTED};">{escape(message)}</p>{form}</div></body></html>'
    )
    return HttpResponse(html, content_type="text/html; charset=utf-8")


@method_decorator(csrf_exempt, name="dispatch")
class UnsubscribeView(PublicBase):
    """GET public/events/unsubscribe?token=: stops thank-you mails to this person for this event's host. POST does the same (one-click
    mail programs); POST with resubscribe=1 undoes it."""

    authentication_classes = []
    permission_classes = []
    throttle_classes = [PublicReadThrottle]

    def _set(self, token, optout):
        row = services.registration_from_token(token)
        if row is None:
            return None
        services.set_optout(row, optout)
        return row

    def get(self, request):
        token = request.query_params.get("token", "")
        row = self._set(token, True)
        if row is None:
            return _unsub_page("This link is not valid", "It may be incomplete.")
        return _unsub_page("You are unsubscribed", "You will not get more messages from this event's host.", token, undo=True)

    def post(self, request):
        data = _body(request)
        token = data.get("token") or request.query_params.get("token", "")
        again = str(data.get("resubscribe", "")) == "1"
        row = self._set(token, not again)
        if row is None:
            return _unsub_page("This link is not valid", "It may be incomplete.")
        if again:
            return _unsub_page("You are subscribed again", "You will get messages from this event's host.")
        return _unsub_page("You are unsubscribed", "You will not get more messages from this event's host.", token, undo=True)
