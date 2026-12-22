"""Event agenda, calendar file, live polls and questions. Owners (managers) use the workspace routes; attendees use the public
routes with their check-in code."""
import uuid

from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.throttles import IpThrottle
from ilaf.utils import iso
from leads import services as lead_services
from leads.views import lead_access
from public.views import PublicBase
from workspaces.access import MANAGER_ROLES

from . import agenda, live
from .models import EventSession, Poll, Question
from .views import _body, _event_or_404, _public_event_or_404


class LiveReadThrottle(IpThrottle):
    scope = "public_live"


class LiveWriteThrottle(IpThrottle):
    scope = "public_live_write"


# ---------------------------------------------------------------- owner: agenda
class SessionsView(APIView):
    def get(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        return Response({"results": [agenda.session_json(s) for s in event.sessions.all()], "limit": agenda.MAX_SESSIONS})

    def post(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        fields = agenda.clean_session(event, _body(request))
        agenda.check_session_limit(event)
        return Response(agenda.session_json(EventSession.objects.create(event=event, **fields)), status=201)


class SessionDetailView(APIView):
    def _row(self, request, workspace_id, event_id, session_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        return event, get_object_or_404(EventSession, event=event, pk=session_id)

    def patch(self, request, workspace_id, event_id, session_id):
        event, row = self._row(request, workspace_id, event_id, session_id)
        for key, value in agenda.clean_session(event, _body(request), current=row).items():
            setattr(row, key, value)
        row.save()
        return Response(agenda.session_json(row))

    def delete(self, request, workspace_id, event_id, session_id):
        _, row = self._row(request, workspace_id, event_id, session_id)
        row.delete()
        return Response(status=204)


# ---------------------------------------------------------------- owner: live
def _owner_state(event):
    questions = event.questions.select_related("registration").order_by("-upvotes", "created_at", "id")
    return {
        "event": {"id": str(event.id), "title": event.title, "starts_at": iso(event.starts_at), "ends_at": iso(event.ends_at),
                  "timezone": event.timezone},
        "live": live.is_live(event),
        "registered": event.registrations.count(),
        "polls": [live.poll_json(p, owner=True) for p in event.polls.all()],
        "questions": [live.question_json(q, owner=True) for q in questions],
        "limits": {"polls": live.MAX_POLLS},
    }


class OwnerLiveView(APIView):
    """GET workspaces/{ws}/events/{id}/live: every poll with its results and every question (hidden ones too), for the live page."""

    def get(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        return Response(_owner_state(_event_or_404(workspace, event_id)))


class PollsView(APIView):
    def post(self, request, workspace_id, event_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        fields = live.clean_poll(_body(request))
        live.check_poll_limit(event)
        return Response(live.poll_json(Poll.objects.create(event=event, **fields), owner=True), status=201)


class PollDetailView(APIView):
    def _row(self, request, workspace_id, event_id, poll_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        return get_object_or_404(Poll, event=event, pk=poll_id)

    def patch(self, request, workspace_id, event_id, poll_id):
        row = self._row(request, workspace_id, event_id, poll_id)
        for key, value in live.clean_poll(_body(request), current=row).items():
            setattr(row, key, value)
        row.save()
        return Response(live.poll_json(row, owner=True))

    def delete(self, request, workspace_id, event_id, poll_id):
        self._row(request, workspace_id, event_id, poll_id).delete()
        return Response(status=204)


class QuestionDetailView(APIView):
    def _row(self, request, workspace_id, event_id, question_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        event = _event_or_404(workspace, event_id)
        return get_object_or_404(Question.objects.select_related("registration"), event=event, pk=question_id)

    def patch(self, request, workspace_id, event_id, question_id):
        row = self._row(request, workspace_id, event_id, question_id)
        row.status = live.clean_question_patch(_body(request))
        row.save(update_fields=["status"])
        return Response(live.question_json(row, owner=True))

    def delete(self, request, workspace_id, event_id, question_id):
        self._row(request, workspace_id, event_id, question_id).delete()
        return Response(status=204)


# ---------------------------------------------------------------- public
class PublicCalendarView(PublicBase):
    """GET public/events/{id}/calendar.ics: the event and its sessions as an iCalendar file."""

    def get(self, request, event_id):
        event = _public_event_or_404(event_id)
        response = HttpResponse(agenda.event_ics(event), content_type="text/calendar; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="event.ics"'
        return response


class PublicAgendaView(PublicBase):
    """GET public/events/{id}/agenda: the sessions of a public event, in time order."""

    def get(self, request, event_id):
        event = _public_event_or_404(event_id)
        return Response({"timezone": event.timezone, "results": [agenda.session_json(s) for s in event.sessions.all()]})


class LiveBase(PublicBase):
    """Public live routes: POST with {code}. A wrong code is 404 (the same answer for every failure), outside the live window 403."""

    throttle_classes = [LiveWriteThrottle]

    def attendee(self, event_id, data):
        event = _public_event_or_404(event_id)
        row = live.registration_for(event, data.get("code"))
        live.require_live(event)
        return event, row


class PublicLiveStateView(LiveBase):
    """POST public/events/{id}/live {code}: the open and closed polls (results after the person voted, or when closed) and the
    questions that are not hidden, most upvoted first."""

    throttle_classes = [LiveReadThrottle]

    def post(self, request, event_id):
        event, row = self.attendee(event_id, _body(request))
        polls = event.polls.exclude(status=Poll.DRAFT).order_by("-created_at", "id")
        return Response({
            "event": {"id": str(event.id), "title": event.title},
            "polls": [live.poll_json(p, registration=row) for p in polls],
            "questions": [live.question_json(q, registration=row) for q in live.visible_questions(event)[:200]],
            "limits": {"questions_per_person": live.MAX_QUESTIONS_PER_PERSON},
        })


class PublicPollVoteView(LiveBase):
    def post(self, request, event_id, poll_id):
        data = _body(request)
        event, row = self.attendee(event_id, data)
        poll = get_object_or_404(Poll, event=event, pk=poll_id)
        if poll.status == Poll.DRAFT:
            raise Http404
        live.vote(poll, row, data.get("option"))
        return Response(live.poll_json(poll, registration=row), status=201)


class PublicAskView(LiveBase):
    """POST public/events/{id}/live/questions {code, text, website_url (honeypot), opened_at}: at most 3 questions per person."""

    def post(self, request, event_id):
        data = _body(request)
        if lead_services.is_honeypot(data):  # same shape as success, nothing stored
            return Response({"id": str(uuid.uuid4()), "text": str(data.get("text") or "")[:300], "status": "visible", "upvotes": 0,
                             "mine": True, "voted": False}, status=201)
        event, row = self.attendee(event_id, data)
        lead_services.check_not_too_fast(data)
        question = live.ask(event, row, data.get("text"))
        return Response(live.question_json(question, registration=row), status=201)


class PublicUpvoteView(LiveBase):
    def post(self, request, event_id, question_id):
        data = _body(request)
        event, row = self.attendee(event_id, data)
        question = get_object_or_404(Question, event=event, pk=question_id)
        return Response(live.question_json(live.upvote(question, row), registration=row))
