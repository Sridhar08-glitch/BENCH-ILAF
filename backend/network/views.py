"""The people network for signed-in customers. Every view is behind the `network` feature switch (404 while it is off) and refuses a
banned person (403 network_banned). See network.services for the rules."""
import time
import uuid

from django.conf import settings
from django.core.cache import cache
from django.db.models import Q
from django.http import Http404
from django.utils import timezone
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from cards.models import Card
from billing.features import require_user_feature
from ilaf.errors import ApiError, validation_error
from notify.models import InAppNotice

from . import discover, services
from .models import Block, CardListing, Connection, NetworkEvent


class NetworkAllowed(BasePermission):
    """The switch is on for this person (else a plain 404) and the person is not banned from the network (403)."""

    def has_permission(self, request, view):
        user = request.user
        if not services.enabled_for(user):
            raise Http404
        if user.network_banned:
            raise ApiError("network_banned", "You cannot use the network right now.", 403)
        return True


class NetworkView(APIView):
    permission_classes = [IsAuthenticated, NetworkAllowed]


def body_of(request):
    return request.data if isinstance(request.data, dict) else {}


def int_or_none(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- the listing
def own_card_or_404(user, card_id):
    try:
        uuid.UUID(str(card_id))
    except ValueError:
        raise Http404
    card = Card.objects.select_related("workspace", "owner", "member").filter(pk=card_id, owner=user).first()
    if card is None:
        raise Http404
    return card


class CardListingView(NetworkView):
    """GET/PUT cards/{id}/listing: only the person who holds the card (a company manager cannot list an employee's card)."""

    def get(self, request, card_id):
        card = own_card_or_404(request.user, card_id)
        listing = CardListing.objects.filter(card=card).first()
        return Response(services.listing_json(card, listing))

    def put(self, request, card_id):
        card = own_card_or_404(request.user, card_id)
        listing = services.save_listing(card, body_of(request))
        return Response(services.listing_json(card, listing))


class DiscoverView(NetworkView):
    def get(self, request):
        require_user_feature(request.user, "network")  # a plan feature (billing.features)
        return Response(discover.discover(request.user, request, request.query_params))


class TrendingHomeView(NetworkView):
    """GET network/trending-home: the few best trending cards for the dashboard home. Every signed-in person gets it (no plan
    feature needed); the staff switch and all Discover rules still apply."""

    def get(self, request):
        from . import trending_home

        period = request.query_params.get("period") or "week"
        if period not in discover.PERIODS:
            period = "week"
        return Response(trending_home.trending_home(request.user, request, period))


class SuggestionsView(NetworkView):
    """GET network/suggestions: up to 10 cards the person could connect with, each with a score and `reasons`."""

    def get(self, request):
        from . import suggest

        require_user_feature(request.user, "suggestions")

        return Response({"results": suggest.suggestions(request.user, request)})


class AskView(NetworkView):
    """GET network/ask?q=...: the listed people who fit a request written in plain words, best first, with `parsed` (what we understood)
    and for each result `reasons` and `matched`. Needs the same switch as the suggestions."""

    def get(self, request):
        from . import ask

        require_user_feature(request.user, "suggestions")
        text = (request.query_params.get("q") or "").strip()
        if not text:
            raise validation_error({"q": ["Write what you are looking for."]})
        if len(text) > 300:
            raise validation_error({"q": ["Keep it under 300 characters."]})
        return Response(ask.ask(request.user, request, text))


class IntroDraftView(NetworkView):
    """POST network/intro-draft {"card_id": "..."}: a short first message to a listed person, in the caller's language. Nothing is sent."""

    def post(self, request):
        from . import ask

        require_user_feature(request.user, "suggestions")
        try:
            card_id = uuid.UUID(str(body_of(request).get("card_id")))
        except ValueError:
            raise validation_error({"card_id": ["Choose a person from the list."]})
        listing = discover.eligible_listings().filter(card_id=card_id).exclude(card__owner=request.user).select_related("card").first()
        if listing is None:
            raise Http404
        mine = Card.objects.filter(owner=request.user, is_company=False).order_by("-is_default", "created_at").first()
        return Response({"text": ask.draft_intro(request.user, listing.card, mine)})


# ---------------------------------------------------------------- connections
class ConnectionsView(NetworkView):
    def get(self, request):
        status = request.query_params.get("status") or "accepted"
        if status not in ("accepted", "pending_in", "pending_out"):
            raise validation_error({"status": ["Choose accepted, pending_in or pending_out."]})
        user = request.user
        qs = Connection.objects.select_related("requester", "target", "requester_card", "target_card", "conversation")
        if status == "accepted":
            qs = qs.filter(status="accepted").filter(Q(requester=user) | Q(target=user))
        elif status == "pending_in":
            qs = qs.filter(status="pending", target=user)
        else:
            qs = qs.filter(status="pending", requester=user)
        hidden = services.hidden_user_ids(user)
        rows = [c for c in qs.order_by("-created_at", "-id")[:300] if services.other_of(c, user).pk not in hidden]
        return Response({"results": [services.connection_json(c, user, request) for c in rows]})

    def post(self, request):
        require_user_feature(request.user, "network")
        data = body_of(request)
        connection, created, auto = services.request_connection(request.user, data.get("card_id"), data.get("message", ""), data.get("from_card_id"))
        connection = services.find_connection(request.user, connection.pk)
        payload = services.connection_json(connection, request.user, request)
        payload["auto_accepted"] = auto
        return Response(payload, status=201 if created else 200)


class ConnectionActionView(NetworkView):
    """POST network/connections/{id}/accept|decline|cancel."""

    action = ""

    def post(self, request, connection_id):
        connection = services.find_connection(request.user, connection_id)
        connection = services.respond(connection, request.user, self.action)
        connection = services.find_connection(request.user, connection.pk)
        return Response(services.connection_json(connection, request.user, request))


class AcceptView(ConnectionActionView):
    action = "accept"


class DeclineView(ConnectionActionView):
    action = "decline"


class CancelView(ConnectionActionView):
    action = "cancel"


class ConnectionDetailView(NetworkView):
    def delete(self, request, connection_id):
        connection = services.find_connection(request.user, connection_id)
        services.remove_connection(connection, request.user)
        return Response(status=204)


# ---------------------------------------------------------------- blocks, reports, settings
class BlocksView(NetworkView):
    def get(self, request):
        rows = Block.objects.filter(blocker=request.user).select_related("blocked").order_by("-created_at")
        return Response({"results": [
            {"user_id": str(b.blocked_id), "name": services.public_name(b.blocked), "created_at": services.iso(b.created_at)} for b in rows
        ]})

    def post(self, request):
        other = User.objects.filter(pk=body_of(request).get("user_id")).first() if _uuid(body_of(request).get("user_id")) else None
        if other is None:
            raise services.not_available()
        services.add_block(request.user, other)
        return Response({"user_id": str(other.pk), "blocked": True}, status=201)


def _uuid(value):
    try:
        uuid.UUID(str(value))
        return True
    except ValueError:
        return False


class BlockDetailView(NetworkView):
    def delete(self, request, user_id):
        Block.objects.filter(blocker=request.user, blocked_id=user_id).delete() if _uuid(user_id) else None
        return Response(status=204)


class ReportsView(NetworkView):
    def post(self, request):
        report, created = services.make_report(request.user, body_of(request), request)
        return Response({"id": report.pk, "status": report.status}, status=201 if created else 200)


class SettingsView(NetworkView):
    def get(self, request):
        return Response(settings_json(request.user))

    def patch(self, request):
        data = body_of(request)
        errors = {}
        if "network_messages" in data and data["network_messages"] != "connections":
            errors["network_messages"] = ["Choose who may write to you."]
        if "network_requests" in data and data["network_requests"] not in ("everyone", "nobody"):
            errors["network_requests"] = ["Choose who may send you requests."]
        if errors:
            raise validation_error(errors)
        user = request.user
        for key in ("network_messages", "network_requests"):
            if key in data:
                setattr(user, key, data[key])
        user.save(update_fields=["network_messages", "network_requests"])
        return Response(settings_json(user))


def settings_json(user):
    return {"network_messages": user.network_messages, "network_requests": user.network_requests}


# ---------------------------------------------------------------- conversations
class ConversationsView(NetworkView):
    def get(self, request):
        return Response({"results": services.conversations_json(request.user, request)})


class MessagesView(NetworkView):
    def get(self, request, conversation_id):
        conversation = services.find_conversation(request.user, conversation_id, for_writing=False)
        limit = max(1, min(50, int_or_none(request.query_params.get("limit")) or 30))
        before = int_or_none(request.query_params.get("before"))
        messages, more = services.messages_page(request.user, conversation, before, limit)
        return Response({"results": messages, "has_more": more})

    def post(self, request, conversation_id):
        conversation = services.find_conversation(request.user, conversation_id)
        message = services.send_message(request.user, conversation, body_of(request).get("body"))
        return Response(services.message_json(message, request.user), status=201)


class ReadView(NetworkView):
    def post(self, request, conversation_id):
        conversation = services.find_conversation(request.user, conversation_id, for_writing=False)
        upto = int_or_none(body_of(request).get("upto_message_id"))
        if upto is None or upto < 1:
            raise validation_error({"upto_message_id": ["Send the id of the last message you read."]})
        count = services.mark_read(request.user, conversation, upto)
        return Response({"marked": count, "unread_total": services.unread_total(request.user)})


class MessageDetailView(NetworkView):
    def delete(self, request, message_id):
        services.delete_message(request.user, message_id)
        return Response(status=204)


class TypingView(NetworkView):
    def post(self, request, conversation_id):
        conversation = services.find_conversation(request.user, conversation_id)
        services.send_typing(request.user, conversation)
        return Response(status=204)


# ---------------------------------------------------------------- long-polling
def poll_key(user_id):
    return f"network:poll:{user_id}"


def sleep(seconds):
    time.sleep(seconds)


class EventsView(NetworkView):
    """GET network/events?cursor=<int>&wait=<0..20>: the events newer than the cursor, as soon as there are any; else, after `wait`
    seconds, an empty list. Without a cursor the answer is the current cursor and no events. A newer poll of the same person
    takes over: the older one is answered with 204 and nothing, and the app simply polls again.

    Cost: while it waits, a request holds one server thread and makes one indexed query per `NETWORK_LONGPOLL_INTERVAL` seconds."""

    def get(self, request):
        user = request.user
        limit = max(0, min(20, int(settings.NETWORK_LONGPOLL_MAX_SECONDS)))
        wait = max(0, min(limit, int_or_none(request.query_params.get("wait")) or 0))
        cursor = int_or_none(request.query_params.get("cursor"))
        if cursor is None or cursor < 0:
            last = NetworkEvent.objects.filter(user=user).order_by("-id").values_list("id", flat=True).first() or 0
            services.mark_polling(user.pk)
            return Response(self.body(user, last, []))
        token = uuid.uuid4().hex
        key = poll_key(user.pk)
        if wait:
            cache.set(key, token, wait + 30)  # a poll that does not wait must not push a waiting one out
        deadline = time.monotonic() + wait
        fresh_after = timezone.now() - services.TYPING_FRESH
        while True:
            services.mark_polling(user.pk)
            rows = list(NetworkEvent.objects.filter(user=user, id__gt=cursor).order_by("id")[: services.EVENTS_PER_ANSWER])
            rows = [e for e in rows if e.type != "typing" or e.created_at >= fresh_after]
            if rows:
                return Response(self.body(user, rows[-1].id, rows))
            if time.monotonic() >= deadline:
                return Response(self.body(user, cursor, []))
            if wait and self.taken_over(key, token):
                return Response(status=204)
            sleep(max(0.0, min(float(settings.NETWORK_LONGPOLL_INTERVAL), deadline - time.monotonic())))
            if wait and self.taken_over(key, token):
                return Response(status=204)

    @staticmethod
    def taken_over(key, token):
        """True when a newer poll of the same person put its own token there (a missing token, for example after a cache
        restart, is not a take-over)."""
        current = cache.get(key)
        return current is not None and current != token

    @staticmethod
    def body(user, cursor, rows):
        return {
            "cursor": cursor, "events": [services.event_json(e) for e in rows],
            "unread_total": services.unread_total(user), "pending_requests": services.pending_requests(user),
        }


# ---------------------------------------------------------------- the bell
class InboxView(APIView):
    """GET notifications/inbox: the person's latest in-app notices (any signed-in person; empty while the network is off)."""

    def get(self, request):
        user = request.user
        rows = list(InAppNotice.objects.filter(user=user).order_by("-id")[:30])
        unread = InAppNotice.objects.filter(user=user, read_at__isnull=True).count()
        return Response({"unread": unread, "results": [
            {"id": n.pk, "kind": n.kind, "data": n.data, "created_at": services.iso(n.created_at), "read": n.read_at is not None} for n in rows
        ]})


class InboxReadView(APIView):
    def post(self, request):
        InAppNotice.objects.filter(user=request.user, read_at__isnull=True).update(read_at=timezone.now())
        return Response(status=204)
