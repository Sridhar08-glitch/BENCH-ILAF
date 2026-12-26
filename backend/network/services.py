"""The people network: the switch, who may take part, the opt-in card listing, connections, blocks, reports, chat and the event table.

Rules in one place
  * Everything is behind the `network` feature switch (off until our staff switch it on). A customer asking while it is off gets a plain 404.
  * A person takes part when the account is active and not marked for deletion. A person our staff banned (`network_banned`) is refused (403).
  * A blocked pair is invisible to each other; the answer is the same "not found" as for a card that does not exist.
  * Every event for a person's open app is one row of NetworkEvent, written in the same transaction as its cause.
"""
import re
from datetime import timedelta

from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import Count, Q
from django.utils import timezone

from cards.models import Card
from ilaf.countries import country_or_none
from ilaf.errors import ApiError, validation_error
from ilaf.utils import file_url, iso
from staff import flags
from workspaces.models import Member

from .models import INDUSTRIES, Block, CardListing, Connection, Conversation, Message, NetworkEvent, Report

# ---------------------------------------------------------------- limits
MAX_REQUESTS_PER_DAY = 20
MAX_PENDING_OUT = 100
DECLINE_COOLDOWN = timedelta(days=30)
REQUEST_NOTE_MAX = 300
MESSAGE_MAX = 2000
MESSAGE_PER_MINUTE = 30
MESSAGE_PER_DAY = 200
MAX_LINKS = 3
DUPLICATE_WINDOW = timedelta(seconds=60)
SPREAD_WINDOW = timedelta(minutes=10)
SPREAD_LIMIT = 3  # the same text to this many conversations inside SPREAD_WINDOW is spam
REPORTS_PER_DAY = 10
SNAPSHOT_BEFORE = 10
PREVIEW_CHARS = 80
HEADLINE_MAX, CITY_MAX, TAG_MAX, TAGS_MAX, NOTE_MAX = 120, 60, 24, 5, 500
OFFLINE_AFTER_SECONDS = 120
NOTICE_GAP = timedelta(minutes=10)
TYPING_GAP = timedelta(seconds=3)
TYPING_KEEP = timedelta(minutes=2)
EVENT_KEEP = timedelta(days=3)
TYPING_FRESH = timedelta(seconds=30)
EVENTS_PER_ANSWER = 100

REASONS = ("spam", "harassment", "fake", "inappropriate", "other")
LINK_RE = re.compile(r"(?:https?://|www\.)", re.IGNORECASE)
# Control characters (except new line and tab) and the invisible "bidi override" marks that are used to disguise text.
CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]")
TAG_RE = re.compile(r"^[a-z0-9\u0600-\u06ff][a-z0-9\u0600-\u06ff-]*$")


# ---------------------------------------------------------------- the switch and who may take part
def enabled_for(user):
    """Is the network on for this person? On for everybody, or (state "selected") for people of the chosen companies."""
    if flags.flag_enabled("network", None):
        return True
    row = flags._rows().get("network")
    if row and row["state"] == "selected" and row["companies"] and user is not None:
        return Member.objects.filter(user=user, status="active", workspace_id__in=row["companies"]).exists()
    return False


def user_ok(user):
    """An account that can be found and written to: active and not scheduled for erasure."""
    return bool(user and user.is_active and user.deleted_at is None and user.deletion_due_at is None)


def public_name(user):
    return (user.full_name or "").strip() or "Member"


# ---------------------------------------------------------------- text helpers
def clean_text(value, limit, *, multiline=False):
    """The text without control characters, trimmed; whitespace is folded unless the text may have several lines."""
    text = CONTROL_RE.sub("", str(value or ""))
    text = "\n".join(" ".join(line.split()) for line in text.splitlines()) if multiline else " ".join(text.split())
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text


def search_text(card, listing):
    from support.assistant.textnorm import normalise

    parts = [card.name, card.title, card.company, listing.headline, " ".join(listing.tags or [])]
    return normalise(" ".join(p for p in parts if p))[:600]


# ---------------------------------------------------------------- card summaries
def card_summary(card, request, owner=None):
    """What anybody who may see this person learns: the public card. Never an e-mail address or a phone number."""
    from cards.services import public_url

    owner = owner or card.owner
    return {
        "user_id": str(owner.id) if owner else None,
        "card_id": str(card.id), "slug": card.slug or card.public_code, "public_url": public_url(card),
        "name": card.name or (public_name(owner) if owner else ""), "title": card.title, "company": card.company,
        "photo_url": file_url(request, card.photo),
    }


def person_summary(user, card, request):
    """The other person of a connection: their card when it still exists, else just the name."""
    if card is not None:
        return card_summary(card, request, owner=user)
    return {
        "user_id": str(user.id), "card_id": None, "slug": None, "public_url": None, "name": public_name(user), "title": "",
        "company": "", "photo_url": file_url(request, user.photo),
    }


# ---------------------------------------------------------------- blocks
def blocked_between(a, b):
    return Block.objects.filter(Q(blocker=a, blocked=b) | Q(blocker=b, blocked=a)).exists()


def hidden_user_ids(user):
    """Users the person must not see: the ones they blocked and the ones who blocked them."""
    ids = set(Block.objects.filter(blocker=user).values_list("blocked_id", flat=True))
    ids.update(Block.objects.filter(blocked=user).values_list("blocker_id", flat=True))
    return ids


def not_available():
    return ApiError("not_found", "Not found.", 404)


def add_block(user, other):
    if other.pk == user.pk:
        raise validation_error({"user_id": ["You cannot do this to yourself."]})
    with transaction.atomic():
        row, made = Block.objects.get_or_create(blocker=user, blocked=other)
        now = timezone.now()
        # The connection ends without a signal to the blocked person (no event, no notice).
        Connection.objects.filter(pair_key=Connection.make_pair_key(user.pk, other.pk), status="accepted").update(status="removed", responded_at=now)
        Connection.objects.filter(pair_key=Connection.make_pair_key(user.pk, other.pk), status="pending").update(status="cancelled", responded_at=now)
    return row, made


# ---------------------------------------------------------------- the listing
def listing_problem(card):
    """None when this card may be listed in Discover now, else a reason code the app words:
    no_owner, company_card, not_published, suspended, paused, banned, company_setting_off, not_member, hidden_by_staff."""
    from billing.entitlements import card_is_live

    owner = card.owner
    if owner is None or not user_ok(owner):
        return "no_owner"
    if card.is_company:
        return "company_card"
    if card.status == "suspended" or card.staff_hold:
        return "suspended"
    if card.status != "published":
        return "not_published"
    ws = card.workspace
    if ws.suspended_at is not None or ws.deleted_at is not None or ws.deletion_due_at is not None or not card_is_live(card):
        return "paused"
    if owner.network_banned:
        return "banned"
    if ws.kind == "company":
        if not ws.network_discover:
            return "company_setting_off"
        member = card.member
        if member is None or member.status != "active" or member.user_id != card.owner_id:
            return "not_member"
    return None


def not_allowed(reason):
    return ApiError("network_not_allowed", "This is not possible right now.", 403, data={"reason": reason})


def clean_listing(data, current):
    """Validate a PUT body over the stored listing. Returns the new values (a dict)."""
    errors = {}
    out = {
        "industry": current.industry, "city": current.city, "country": current.country, "headline": current.headline,
        "tags": list(current.tags or []),
    }
    if "industry" in data:
        value = str(data["industry"] or "").strip().lower()
        if value and value not in INDUSTRIES:
            errors["industry"] = ["Choose an industry from the list."]
        else:
            out["industry"] = value
    if "city" in data:
        value = clean_text(data["city"], CITY_MAX)
        if len(value) > CITY_MAX:
            errors["city"] = ["The city can have up to 60 characters."]
        else:
            out["city"] = value
    if "country" in data:
        code = country_or_none(data["country"]) if isinstance(data["country"], (str, type(None))) else None
        if code is None:
            errors["country"] = ["Choose a country from the list."]
        else:
            out["country"] = code
    if "headline" in data:
        value = clean_text(data["headline"], HEADLINE_MAX)
        if len(value) > HEADLINE_MAX:
            errors["headline"] = ["The headline can have up to 120 characters."]
        elif "<" in value or ">" in value:
            errors["headline"] = ["Use plain text, without the signs < and >."]
        else:
            out["headline"] = value
    if "tags" in data:
        raw = data["tags"]
        tags = []
        if not isinstance(raw, list):
            errors["tags"] = ["Add up to 5 tags."]
        else:
            for item in raw:
                tag = re.sub(r"\s+", "-", clean_text(item if isinstance(item, str) else "", 60).lower()).strip("-")
                if not tag or len(tag) > TAG_MAX or not TAG_RE.match(tag):
                    errors["tags"] = ["A tag can have up to 24 letters, numbers or dashes."]
                    break
                if tag not in tags:
                    tags.append(tag)
            if "tags" not in errors and len(tags) > TAGS_MAX:
                errors["tags"] = ["Add up to 5 tags."]
        if "tags" not in errors:
            out["tags"] = tags
    if errors:
        raise validation_error(errors)
    return out


def listing_json(card, listing):
    problem = listing_problem(card)
    if listing is not None and listing.state == "hidden":
        problem = "hidden_by_staff"
    return {
        "card_id": str(card.id),
        "listed": bool(listing and listing.listed and listing.state == "ok"),
        "industry": listing.industry if listing else "",
        "city": listing.city if listing else "",
        "country": listing.country if listing else "",
        "headline": listing.headline if listing else "",
        "tags": list(listing.tags or []) if listing else [],
        "state": listing.state if listing else "ok",
        "can_list": problem is None,
        "reason": problem,
        "listed_at": iso(listing.listed_at) if listing else None,
        "industries": INDUSTRIES,
    }


@transaction.atomic
def save_listing(card, data):
    listing, _ = CardListing.objects.select_for_update().get_or_create(card=card)
    values = clean_listing(data, listing)
    wants = data.get("listed", listing.listed)
    if not isinstance(wants, bool):
        raise validation_error({"listed": ["Choose yes or no."]})
    if wants:
        if listing.state == "hidden":
            raise not_allowed("hidden_by_staff")
        # A draft card may be listed ahead of time: Discover only shows published cards (see discover.visible), so the listing
        # simply appears once the card is published. Every other problem still refuses.
        problem = listing_problem(card)
        if problem and problem != "not_published":
            raise not_allowed(problem)
        if not values["industry"]:
            raise validation_error({"industry": ["Choose an industry from the list."]})
    for key, value in values.items():
        setattr(listing, key, value)
    if wants and not listing.listed:
        listing.listed_at = timezone.now()
    listing.listed = wants
    listing.paused = False
    listing.search_text = search_text(card, listing)
    listing.save()
    return listing


def unlist_company(workspace):
    """The company switched Discover off: every card of the company leaves it at once."""
    return CardListing.objects.filter(card__workspace=workspace, listed=True).update(listed=False)


# ---------------------------------------------------------------- events
def add_event(user, kind, **payload):
    return NetworkEvent.objects.create(user=user, type=kind, payload=payload)


def event_json(event):
    return {"id": event.id, "type": event.type, **(event.payload or {}), "created_at": iso(event.created_at)}


def seen_key(user_id):
    return f"network:seen:{user_id}"


def mark_polling(user_id):
    cache.set(seen_key(user_id), int(timezone.now().timestamp()), OFFLINE_AFTER_SECONDS)


def is_online(user_id):
    """True while the person's app has polled in the last 2 minutes."""
    return cache.get(seen_key(user_id)) is not None


def unread_total(user):
    return (
        Message.objects.filter(
            conversation__connection__status="accepted", read_at__isnull=True, deleted=False,
        ).filter(Q(conversation__connection__requester=user) | Q(conversation__connection__target=user))
        .exclude(sender=user).count()
    )


def pending_requests(user):
    return Connection.objects.filter(target=user, status="pending").count()


def prune_events(now=None):
    now = now or timezone.now()
    old = NetworkEvent.objects.filter(created_at__lt=now - EVENT_KEEP).delete()[0]
    typing = NetworkEvent.objects.filter(type="typing", created_at__lt=now - TYPING_KEEP).delete()[0]
    return old + typing


# ---------------------------------------------------------------- connections
def active_connection(a, b):
    return Connection.objects.filter(pair_key=Connection.make_pair_key(a.pk, b.pk), status__in=Connection.ACTIVE).first()


def own_card(user, card_id=None):
    """The card a person asks with: the one they name, else their first published card (None without one)."""
    qs = Card.objects.filter(owner=user, status="published", is_company=False)
    if card_id:
        return qs.filter(pk=card_id).first()
    return qs.order_by("sort_order", "created_at").first()


def connection_json(connection, viewer, request):
    """A connection from `viewer`'s side: who the other person is, their public card, the direction and the state."""
    mine = connection.requester_id == viewer.pk
    other = connection.target if mine else connection.requester
    other_card = connection.target_card if mine else connection.requester_card
    conversation_id = None
    if connection.status == "accepted":
        conversation_id = getattr(connection, "conversation", None) and connection.conversation.pk
    return {
        "id": connection.pk,
        "status": connection.status,
        "direction": "out" if mine else "in",
        "message": connection.message,
        "created_at": iso(connection.created_at),
        "responded_at": iso(connection.responded_at),
        "conversation_id": conversation_id,
        "person": person_summary(other, other_card, request),
    }


def _live_target_card(card_id):
    from public.views import card_state

    card = Card.objects.select_related("workspace", "owner").filter(pk=card_id).first() if _is_uuid(card_id) else None
    if card is None or card.owner is None or card.is_company or card_state(card) != "live":
        raise not_available()
    return card


def request_connection(user, card_id, message="", from_card_id=None):
    """Ask the holder of a public card to connect. Returns (connection, created, auto_accepted)."""
    note = clean_text(message, REQUEST_NOTE_MAX + 1, multiline=False)
    if len(note) > REQUEST_NOTE_MAX:
        raise validation_error({"message": ["The note can have up to 300 characters."]})
    card = _live_target_card(card_id)
    target = card.owner
    if target.pk == user.pk:
        raise validation_error({"card_id": ["You cannot connect with yourself."]})
    if not user_ok(user) or not user_ok(target) or target.network_banned or blocked_between(user, target):
        raise not_available()
    mine = None
    if from_card_id:
        mine = own_card(user, from_card_id)
        if mine is None:
            raise validation_error({"from_card_id": ["Choose one of your published cards."]})
    else:
        mine = own_card(user)
    now = timezone.now()
    with transaction.atomic():
        existing = active_connection(user, target)
        if existing is not None:
            if existing.status == "pending" and existing.requester_id == target.pk:
                _accept(existing, user, now)
                return existing, False, True
            return existing, False, False
        if target.network_requests == "nobody":
            raise not_allowed("requests_closed")
        last_decline = Connection.objects.filter(requester=user, target=target, status="declined", responded_at__gte=now - DECLINE_COOLDOWN).exists()
        if last_decline:
            raise not_allowed("cooldown")
        if Connection.objects.filter(requester=user, created_at__gte=now - timedelta(days=1)).count() >= MAX_REQUESTS_PER_DAY:
            raise ApiError("rate_limited", "You have sent many requests today. Please try again tomorrow.", 429)
        if Connection.objects.filter(requester=user, status="pending").count() >= MAX_PENDING_OUT:
            raise not_allowed("too_many_pending")
        try:
            with transaction.atomic():
                connection = Connection.objects.create(
                    requester=user, target=target, requester_card=mine, target_card=card, message=note,
                    pair_key=Connection.make_pair_key(user.pk, target.pk),
                )
        except IntegrityError:
            existing = active_connection(user, target)
            if existing is None:
                raise
            return existing, False, False
        add_event(target, "request", connection_id=connection.pk, from_user_id=str(user.pk))
    _notify_request(connection)
    return connection, True, False


def _accept(connection, by, now=None):
    now = now or timezone.now()
    connection.status = "accepted"
    connection.responded_at = now
    connection.save(update_fields=["status", "responded_at"])
    conversation, _ = Conversation.objects.get_or_create(connection=connection)
    add_event(connection.requester, "request_accepted", connection_id=connection.pk, conversation_id=conversation.pk, by_user_id=str(by.pk))
    return conversation


def respond(connection, user, action):
    """accept | decline (the person asked) or cancel (the person who asked). 409 `not_pending` when it was already decided."""
    with transaction.atomic():
        connection = Connection.objects.select_for_update().get(pk=connection.pk)
        if connection.status != "pending":
            raise ApiError("not_pending", "This change has already been decided or withdrawn.", 409)
        now = timezone.now()
        if action == "cancel":
            if connection.requester_id != user.pk:
                raise not_available()
            connection.status, connection.responded_at = "cancelled", now
            connection.save(update_fields=["status", "responded_at"])
            return connection
        if connection.target_id != user.pk:
            raise not_available()
        if action == "accept":
            if blocked_between(connection.requester, user):
                raise not_available()
            _accept(connection, user, now)
        else:
            connection.status, connection.responded_at = "declined", now
            connection.save(update_fields=["status", "responded_at"])
            add_event(connection.requester, "request_declined", connection_id=connection.pk)
    if action == "accept":
        _notify_accepted(connection)
    return connection


def remove_connection(connection, user):
    """DELETE: end an accepted connection (quietly), or withdraw/decline a pending one."""
    if connection.status == "accepted":
        connection.status, connection.responded_at = "removed", timezone.now()
        connection.save(update_fields=["status", "responded_at"])
        return connection
    if connection.status == "pending":
        return respond(connection, user, "cancel" if connection.requester_id == user.pk else "decline")
    raise not_available()


def find_connection(user, connection_id):
    try:
        connection = (
            Connection.objects.select_related("requester", "target", "requester_card", "target_card", "conversation")
            .filter(pk=int(connection_id)).filter(Q(requester=user) | Q(target=user)).first()
        )
    except (TypeError, ValueError):
        connection = None
    if connection is None:
        raise not_available()
    return connection


def network_status(viewer, owner_ids):
    """{owner user id: none | pending_out | pending_in | connected} for the people on a Discover page."""
    out = {}
    rows = Connection.objects.filter(status__in=Connection.ACTIVE).filter(
        Q(requester=viewer, target_id__in=owner_ids) | Q(target=viewer, requester_id__in=owner_ids)
    ).values_list("requester_id", "target_id", "status")
    for requester_id, target_id, status in rows:
        if status == "accepted":
            out[target_id if requester_id == viewer.pk else requester_id] = "connected"
        elif requester_id == viewer.pk:
            out[target_id] = "pending_out"
        else:
            out[requester_id] = "pending_in"
    return out


# ---------------------------------------------------------------- notices and e-mail
def _notify_request(connection):
    from notify.models import InAppNotice, NotificationPrefs

    InAppNotice.objects.create(
        user=connection.target, kind="network_request", data={"connection_id": connection.pk, "from_user_id": str(connection.requester_id)},
    )
    prefs = NotificationPrefs.objects.filter(user=connection.target, network_email=True).first()
    if prefs is not None and connection.target.email and connection.target.is_active:
        from django.conf import settings

        from ilaf.emails import send_brand_email
        from ilaf.i18n import language_or_default, tr
        from ilaf.utils import run_after_response

        lang = language_or_default(connection.target.language)
        who = (connection.requester_card.name if connection.requester_card_id else "") or public_name(connection.requester)
        run_after_response(
            send_brand_email, connection.target.email, tr(lang, "{name} wants to connect with you", name=who),
            tr(lang, "A new connection request"), [tr(lang, "{name} sent you a connection request.", name=who)],
            tr(lang, "Open your requests"), f"{settings.WEB_BASE_URL}/app/network?tab=requests", lang,
        )


def _notify_accepted(connection):
    from notify.models import InAppNotice

    InAppNotice.objects.create(
        user=connection.requester, kind="network_accepted", data={"connection_id": connection.pk, "by_user_id": str(connection.target_id)},
    )


def _notify_message(conversation, recipient, message):
    """A message for a person whose app is not open (no poll for 2 minutes): one in-app notice per conversation per 10 minutes."""
    from notify.models import InAppNotice

    if is_online(recipient.pk):
        return None
    since = timezone.now() - NOTICE_GAP
    if InAppNotice.objects.filter(user=recipient, kind="network_message", data__conversation_id=conversation.pk, created_at__gte=since).exists():
        return None
    return InAppNotice.objects.create(
        user=recipient, kind="network_message", data={"conversation_id": conversation.pk, "from_user_id": str(message.sender_id)},
    )


# ---------------------------------------------------------------- conversations and messages
def other_of(connection, user):
    return connection.target if connection.requester_id == user.pk else connection.requester


def find_conversation(user, conversation_id, for_writing=True):
    """The conversation when the person is one of its two people and the connection is accepted (404 otherwise)."""
    try:
        conversation = (
            Conversation.objects.select_related("connection__requester", "connection__target", "connection__requester_card", "connection__target_card")
            .filter(pk=int(conversation_id)).filter(Q(connection__requester=user) | Q(connection__target=user)).first()
        )
    except (TypeError, ValueError):
        conversation = None
    if conversation is None or conversation.connection.status != "accepted":
        raise not_available()
    other = other_of(conversation.connection, user)
    if for_writing and (not user_ok(other) or other.network_banned or blocked_between(user, other)):
        raise not_available()
    return conversation


def preview(message):
    if message is None:
        return None
    text = "" if message.deleted else message.body
    return {
        "id": message.pk, "sender_id": str(message.sender_id), "preview": " ".join(text.split())[:PREVIEW_CHARS], "deleted": message.deleted,
        "created_at": iso(message.created_at),
    }


def conversations_json(user, request, limit=200):
    rows = list(
        Conversation.objects.filter(connection__status="accepted").filter(Q(connection__requester=user) | Q(connection__target=user))
        .select_related("connection__requester", "connection__target", "connection__requester_card", "connection__target_card")
        .annotate(unread=Count("messages", filter=Q(messages__read_at__isnull=True, messages__deleted=False) & ~Q(messages__sender=user)))
        .order_by("-last_message_at", "-created_at")[:limit]
    )
    hidden = hidden_user_ids(user)
    rows = [c for c in rows if other_of(c.connection, user).pk not in hidden]
    last = {m.pk: m for m in Message.objects.filter(pk__in=[c.last_message_id for c in rows if c.last_message_id])}
    out = []
    for c in rows:
        conn = c.connection
        mine = conn.requester_id == user.pk
        out.append({
            "id": c.pk, "connection_id": conn.pk,
            "person": person_summary(conn.target if mine else conn.requester, conn.target_card if mine else conn.requester_card, request),
            "last_message": preview(last.get(c.last_message_id)), "last_message_at": iso(c.last_message_at), "unread_count": c.unread,
        })
    return out


def message_json(message, viewer):
    return {
        "id": message.pk, "conversation_id": message.conversation_id, "sender_id": str(message.sender_id),
        "mine": message.sender_id == viewer.pk, "body": "" if message.deleted else message.body, "deleted": message.deleted,
        "created_at": iso(message.created_at), "read_at": iso(message.read_at),
    }


def check_body(value):
    if not isinstance(value, str):
        raise validation_error({"body": ["Write a message first."]})
    body = clean_text(value, MESSAGE_MAX + 1, multiline=True)
    if not body:
        raise validation_error({"body": ["Write a message first."]})
    if len(body) > MESSAGE_MAX:
        raise validation_error({"body": ["A message can have up to 2000 characters."]})
    if len(LINK_RE.findall(body)) > MAX_LINKS:
        raise validation_error({"body": ["A message can have up to 3 links."]})
    return body


def send_message(user, conversation, raw_body):
    body = check_body(raw_body)
    now = timezone.now()
    sent = Message.objects.filter(sender=user)
    if sent.filter(created_at__gte=now - timedelta(minutes=1)).count() >= MESSAGE_PER_MINUTE or sent.filter(created_at__gte=now - timedelta(days=1)).count() >= MESSAGE_PER_DAY:
        raise ApiError("rate_limited", "You are sending messages too fast. Please wait a moment.", 429)
    if sent.filter(conversation=conversation, body=body, created_at__gte=now - DUPLICATE_WINDOW, deleted=False).exists():
        raise ApiError("rate_limited", "You just sent this message.", 429)
    spread = sent.filter(body=body, created_at__gte=now - SPREAD_WINDOW, deleted=False).values("conversation_id").distinct().count()
    if spread >= SPREAD_LIMIT:
        raise ApiError("rate_limited", "You just sent this message.", 429)
    recipient = other_of(conversation.connection, user)
    with transaction.atomic():
        message = Message.objects.create(conversation=conversation, sender=user, body=body)
        Conversation.objects.filter(pk=conversation.pk).update(last_message_at=message.created_at, last_message_id=message.pk)
        add_event(recipient, "message", conversation_id=conversation.pk, connection_id=conversation.connection_id, message=message_json(message, recipient))
    _notify_message(conversation, recipient, message)
    return message


def messages_page(user, conversation, before=None, limit=30):
    qs = Message.objects.filter(conversation=conversation)
    if before is not None:
        qs = qs.filter(pk__lt=before)
    rows = list(qs.order_by("-id")[: limit + 1])
    return [message_json(m, user) for m in rows[:limit]], len(rows) > limit


def mark_read(user, conversation, upto):
    other = other_of(conversation.connection, user)
    now = timezone.now()
    with transaction.atomic():
        count = Message.objects.filter(conversation=conversation, sender=other, read_at__isnull=True, pk__lte=upto).update(read_at=now)
        if count:
            add_event(other, "read", conversation_id=conversation.pk, upto_message_id=upto, reader_id=str(user.pk))
    return count


def delete_message(user, message_id):
    try:
        message = (
            Message.objects.select_related("conversation__connection").filter(pk=int(message_id), sender=user)
            .filter(conversation__connection__status="accepted").first()
        )
    except (TypeError, ValueError):
        message = None
    if message is None:
        raise not_available()
    if not message.deleted:
        with transaction.atomic():
            message.deleted, message.body = True, ""
            message.save(update_fields=["deleted", "body"])
            conversation = message.conversation
            recipient = other_of(conversation.connection, user)
            add_event(recipient, "message", conversation_id=conversation.pk, connection_id=conversation.connection_id, message=message_json(message, recipient))
    return message


def send_typing(user, conversation, now=None):
    now = now or timezone.now()
    recipient = other_of(conversation.connection, user)
    NetworkEvent.objects.filter(type="typing", created_at__lt=now - TYPING_KEEP).delete()
    recent = NetworkEvent.objects.filter(user=recipient, type="typing", created_at__gte=now - TYPING_GAP, payload__conversation_id=conversation.pk).exists()
    if not recent:
        add_event(recipient, "typing", conversation_id=conversation.pk, user_id=str(user.pk))
    return not recent


# ---------------------------------------------------------------- reports
def make_report(user, data, request=None):
    kind = data.get("kind")
    reason = data.get("reason")
    note = clean_text(data.get("note"), NOTE_MAX + 1, multiline=True)
    errors = {}
    if kind not in ("message", "profile"):
        errors["kind"] = ["Choose what you are reporting."]
    if reason not in REASONS:
        errors["reason"] = ["Choose a reason from the list."]
    if len(note) > NOTE_MAX:
        errors["note"] = ["The note can have up to 500 characters."]
    if errors:
        raise validation_error(errors)
    now = timezone.now()
    if Report.objects.filter(reporter=user, created_at__gte=now - timedelta(days=1)).count() >= REPORTS_PER_DAY:
        raise ApiError("rate_limited", "You have sent many reports today. Please try again tomorrow.", 429)
    from accounts.models import User

    if kind == "message":
        try:
            message = Message.objects.select_related("conversation__connection", "sender").filter(pk=int(data.get("message_id"))).first()
        except (TypeError, ValueError):
            message = None
        if message is None or message.sender_id == user.pk:
            raise not_available()
        conn = message.conversation.connection
        if user.pk not in (conn.requester_id, conn.target_id):
            raise not_available()
        existing = Report.objects.filter(reporter=user, message=message, status="open").first()
        if existing:
            return existing, False
        earlier = list(
            Message.objects.filter(conversation=message.conversation, pk__lt=message.pk).select_related("sender").order_by("-id")[:SNAPSHOT_BEFORE]
        )
        snapshot = [
            {"id": m.pk, "sender_id": str(m.sender_id), "sender_name": public_name(m.sender), "body": "" if m.deleted else m.body, "deleted": m.deleted, "created_at": iso(m.created_at)}
            for m in reversed(earlier)
        ] + [{
            "id": message.pk, "sender_id": str(message.sender_id), "sender_name": public_name(message.sender), "body": message.body,
            "deleted": message.deleted, "created_at": iso(message.created_at), "reported": True,
        }]
        card = conn.requester_card if conn.requester_id == message.sender_id else conn.target_card
        report = Report.objects.create(
            reporter=user, kind="message", message=message, target_user=message.sender, card=card, reason=reason, note=note, snapshot=snapshot,
        )
        return report, True
    try:
        target = User.objects.filter(pk=data.get("user_id")).first()
    except Exception:
        target = None
    if target is None or target.pk == user.pk:
        raise not_available()
    existing = Report.objects.filter(reporter=user, kind="profile", target_user=target, status="open").first()
    if existing:
        return existing, False
    card = None
    if data.get("card_id"):
        card = Card.objects.filter(pk=data["card_id"], owner=target).first() if _is_uuid(data["card_id"]) else None
    report = Report.objects.create(reporter=user, kind="profile", target_user=target, card=card, reason=reason, note=note)
    return report, True


def _is_uuid(value):
    import uuid

    try:
        uuid.UUID(str(value))
        return True
    except ValueError:
        return False


# ---------------------------------------------------------------- privacy: export and erasure
def export_for_user(user):
    """What the person's data export holds about the network: listings, connections, their own and received messages, blocks."""
    from privacy.exporter import dump_row

    cards = list(Card.objects.filter(owner=user).values_list("id", flat=True))
    connections = list(Connection.objects.filter(Q(requester=user) | Q(target=user)).order_by("id"))
    conversations = {c.connection_id: c for c in Conversation.objects.filter(connection__in=connections)}
    messages = Message.objects.filter(conversation__in=list(conversations.values())).order_by("id")
    return {
        "listings": [dump_row(row) for row in CardListing.objects.filter(card_id__in=cards)],
        "connections": [dump_row(c) for c in connections],
        "messages": [
            {**dump_row(m), "direction": "sent" if m.sender_id == user.pk else "received"} for m in messages
        ],
        "blocks": [dump_row(b) for b in Block.objects.filter(blocker=user)],
        "settings": {"network_messages": user.network_messages, "network_requests": user.network_requests},
    }


def erase_user(user):
    """Account erasure: messages the person sent are emptied (the other side would see "message removed"), their connections, listings
    and events are deleted. Reports are kept without the reporter and without the note."""
    with transaction.atomic():
        Message.objects.filter(sender=user).update(body="", deleted=True)
        CardListing.objects.filter(card__owner=user).delete()
        NetworkEvent.objects.filter(user=user).delete()
        Connection.objects.filter(Q(requester=user) | Q(target=user)).delete()
        Block.objects.filter(Q(blocker=user) | Q(blocked=user)).delete()
        Report.objects.filter(reporter=user).update(reporter=None, note="")
    return True


def erase_workspace(workspace):
    """Company erasure: the listings of its cards go (the cards are deleted next); nothing else of the network is the company's."""
    return CardListing.objects.filter(card__workspace=workspace).delete()[0]
