"""Partnership proposals between two people who are connected in the network.

Rules: the two must have an accepted connection and neither may have blocked the other; one person has at most
MAX_PENDING_SENT proposals waiting; one pending proposal per pair and kind (in either direction)."""
import uuid

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from accounts.models import User
from cards.models import Card
from ilaf.errors import ApiError, validation_error
from ilaf.utils import clean_line, clean_multiline, iso
from network import services as network
from network.models import Connection

from .models import PartnershipProposal

MAX_PENDING_SENT = 20
KINDS = tuple(k for k, _ in PartnershipProposal.KINDS)
STATUSES = tuple(k for k, _ in PartnershipProposal.STATUSES)


def _uuid(value):
    try:
        return uuid.UUID(str(value))
    except (ValueError, AttributeError, TypeError):
        return None


def connected(a, b):
    return Connection.objects.filter(status="accepted", pair_key=Connection.make_pair_key(a.pk, b.pk)).exists()


def _card(user, card_id, field, errors):
    if card_id in (None, ""):
        return None
    card = Card.objects.filter(pk=card_id, owner=user, status="published", is_company=False).first() if _uuid(card_id) else None
    if card is None:
        errors[field] = ["Choose one of your published cards."] if field == "from_card_id" else ["Choose a card of that person."]
    return card


def person_json(user, card, request):
    return network.person_summary(user, card, request)


def proposal_json(proposal, viewer, request):
    sent = proposal.from_user_id == viewer.pk
    other, other_card = (proposal.to_user, proposal.to_card) if sent else (proposal.from_user, proposal.from_card)
    return {
        "id": proposal.pk, "kind": proposal.kind, "status": proposal.status, "title": proposal.title, "message": proposal.message,
        "direction": "sent" if sent else "received", "other": person_json(other, other_card, request),
        "created_at": iso(proposal.created_at), "responded_at": iso(proposal.responded_at),
    }


def send(user, data):
    errors = {}
    to_id = _uuid(data.get("to_user_id"))
    other = User.objects.filter(pk=to_id).first() if to_id else None
    if other is None or not network.user_ok(other):
        raise network.not_available()
    if other.pk == user.pk:
        raise validation_error({"to_user_id": ["You cannot do this to yourself."]})
    if network.blocked_between(user, other) or not connected(user, other):
        raise network.not_available()
    kind = data.get("kind") or "partnership"
    if kind not in KINDS:
        errors["kind"] = ["Choose partnership, referral, supplier or distribution."]
    title = message = ""
    try:
        title = clean_line(data.get("title") if isinstance(data.get("title"), str) else "", 120)
        message = clean_multiline(data.get("message") if isinstance(data.get("message"), str) else "", 2000)
    except Exception:
        errors["title"] = ["Use plain text."]
    if not title and "title" not in errors:
        errors["title"] = ["Enter a title."]
    from_card = _card(user, data.get("from_card_id"), "from_card_id", errors)
    to_card = _card(other, data.get("to_card_id"), "to_card_id", errors)
    if errors:
        raise validation_error(errors)
    with transaction.atomic():
        if PartnershipProposal.objects.filter(from_user=user, status="pending").count() >= MAX_PENDING_SENT:
            raise ApiError("rate_limited", "You have too many proposals waiting for an answer. Wait for replies or withdraw some.", 429)
        if PartnershipProposal.objects.filter(status="pending", kind=kind).filter(
            Q(from_user=user, to_user=other) | Q(from_user=other, to_user=user)
        ).exists():
            raise validation_error({"kind": ["There is already a proposal of this kind waiting between you."]})
        try:
            proposal = PartnershipProposal.objects.create(
                from_user=user, to_user=other, from_card=from_card, to_card=to_card, title=title, message=message, kind=kind,
            )
        except IntegrityError:
            raise validation_error({"kind": ["There is already a proposal of this kind waiting between you."]})
    _notify(other, "proposal_received", proposal, user)
    _email(other, "proposal_received", proposal, user)
    return proposal


def _notify(recipient, event, proposal, actor):
    from notify.models import InAppNotice

    InAppNotice.objects.create(
        user=recipient, kind="partnership",
        data={"event": event, "proposal_id": proposal.pk, "proposal_kind": proposal.kind, "from_user_id": str(actor.pk)},
    )


def _email(recipient, event, proposal, actor):
    """A short e-mail about a proposal: to the person it was sent to, or to the proposer once it is answered. Nothing for a person
    who closed their network to requests (`network_requests == "nobody"`), who is not active or has no address. Never raises."""
    try:
        if not recipient.email or not recipient.is_active or recipient.network_requests == "nobody":
            return
        from django.conf import settings

        from ilaf.emails import send_brand_email
        from ilaf.i18n import language_or_default, tr
        from ilaf.utils import run_after_response

        lang = language_or_default(recipient.language)
        who = network.public_name(actor)
        title = proposal.title
        if event == "proposal_received":
            subject, heading = tr(lang, "{name} sent you a proposal", name=who), tr(lang, "A new proposal")
            line = tr(lang, "{name} sent you a proposal: {title}", name=who, title=title)
        elif event == "proposal_accepted":
            subject, heading = tr(lang, "{name} accepted your proposal", name=who), tr(lang, "Your proposal was accepted")
            line = tr(lang, "{name} accepted your proposal: {title}", name=who, title=title)
        else:
            subject, heading = tr(lang, "{name} declined your proposal", name=who), tr(lang, "Your proposal was declined")
            line = tr(lang, "{name} declined your proposal: {title}", name=who, title=title)
        run_after_response(
            send_brand_email, recipient.email, subject, heading, [line], tr(lang, "Open your proposals"),
            f"{settings.WEB_BASE_URL}/app/partnerships", lang,
        )
    except Exception:
        pass


def find(user, proposal_id):
    proposal = (
        PartnershipProposal.objects.select_related("from_user", "to_user", "from_card", "to_card")
        .filter(pk=proposal_id).filter(Q(from_user=user) | Q(to_user=user)).first()
    )
    if proposal is None:
        raise network.not_available()
    return proposal


def listing(user, box, status):
    qs = PartnershipProposal.objects.select_related("from_user", "to_user", "from_card", "to_card")
    qs = qs.filter(to_user=user) if box == "received" else qs.filter(from_user=user)
    if status:
        qs = qs.filter(status=status)
    hidden = network.hidden_user_ids(user)
    if hidden:
        qs = qs.exclude(from_user_id__in=hidden).exclude(to_user_id__in=hidden)
    return list(qs.order_by("-created_at", "-id")[:200])


def respond(user, proposal, action):
    if action not in ("accept", "decline"):
        raise validation_error({"action": ["Choose accept or decline."]})
    if proposal.to_user_id != user.pk:
        raise ApiError("forbidden", "You do not have permission to do that.", 403)
    other = proposal.from_user
    if network.blocked_between(user, other) or not connected(user, other):
        raise network.not_available()
    with transaction.atomic():
        updated = PartnershipProposal.objects.filter(pk=proposal.pk, status="pending").update(
            status="accepted" if action == "accept" else "declined", responded_at=timezone.now(),
        )
    if not updated:
        raise ApiError("not_pending", "This change has already been decided or withdrawn.", 409)
    proposal.refresh_from_db()
    if action == "accept":
        _notify(other, "proposal_accepted", proposal, user)
    _email(other, "proposal_accepted" if action == "accept" else "proposal_declined", proposal, user)
    return proposal


def withdraw(user, proposal):
    if proposal.from_user_id != user.pk:
        raise ApiError("forbidden", "You do not have permission to do that.", 403)
    updated = PartnershipProposal.objects.filter(pk=proposal.pk, status="pending").update(status="withdrawn", responded_at=timezone.now())
    if not updated:
        raise ApiError("not_pending", "This change has already been decided or withdrawn.", 409)
    proposal.refresh_from_db()
    return proposal
