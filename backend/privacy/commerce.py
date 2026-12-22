"""Personal data of a shop's customers, event attendees and members, and of the signed-in person's own side records.

Four jobs live here, so the rules sit in one place (documented in docs/SECURITY-OVERVIEW.md):
* `shop_export`   what the shop owner's data export holds about customers, attendees and members;
* `user_extra_export`   what a person's own export holds beyond cards and leads (proposals, referrals, SSO link, billing, events);
* `erase_workspace_data` / `erase_user_extra`   what company and account erasure remove;
* `erase_contact`   the owner's tool: erase one customer or attendee (by phone or e-mail) from the whole workspace.
"""
import logging
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from cards.models import Booking, Card, Product, ProductImage
from events.models import Event, EventRegistration, Poll, PollVote, Question, QuestionVote
from leads.models import Lead, company_owned_leads
from orders.models import (
    AbandonedBasket, Broadcast, CustomerLabel, DownloadGrant, LoyaltyEntry, MailOptOut, Membership, MemberPost, Order, QuickReply,
    phone_key,
)
from reviews.models import Review

log = logging.getLogger(__name__)

TOMBSTONE_DOMAIN = "deleted.invalid"
ERASED = "Erased"
ANONYMOUS = "Anonymous"


def _dump(obj, skip=()):
    from .exporter import dump_row

    return dump_row(obj, skip=skip)


def _workspace_card_ids(workspace):
    return list(Card.objects.filter(workspace=workspace).values_list("id", flat=True))


# ---------------------------------------------------------------- export of a shop owner's data

def shop_export(workspace):
    """{file name: (data, description)} for the customers, attendees and members of one workspace.
    Rows are written generically; secrets (download and members token hashes) and file bytes are left out."""
    card_ids = _workspace_card_ids(workspace)
    orders = Order.objects.filter(workspace=workspace).order_by("created_at")
    events = list(Event.objects.filter(workspace=workspace))
    event_ids = [e.id for e in events]
    registrations = EventRegistration.objects.filter(event_id__in=event_ids).order_by("created_at")
    polls = Poll.objects.filter(event_id__in=event_ids).prefetch_related("votes")
    questions = Question.objects.filter(event_id__in=event_ids).prefetch_related("votes")
    optouts = MailOptOut.objects.filter(workspace=workspace).count()
    return {
        "orders.json": ([_dump(o) for o in orders],
                        "Orders with the customer's name, phone, e-mail, address, offers consent, points used, discount and delivery"),
        "customer_labels.json": ([_dump(c) for c in CustomerLabel.objects.filter(workspace=workspace)],
                                 "Labels you put on customers (a customer is a phone key)"),
        "loyalty.json": ([_dump(e) for e in LoyaltyEntry.objects.filter(workspace=workspace).order_by("created_at")],
                         "The loyalty points ledger"),
        "reviews.json": ([_dump(r) for r in Review.objects.filter(workspace=workspace).order_by("created_at")],
                         "Reviews buyers left (first name, rating, text) and your replies"),
        "saved_baskets.json": ([_dump(b) for b in AbandonedBasket.objects.filter(card_id__in=card_ids)],
                               "Baskets buyers asked to get by e-mail (kept 14 days)"),
        "mail_optouts.json": ({"count": optouts, "note": "Stored only as one-way hashes of the addresses, so no readable address is kept."},
                              "How many addresses asked for no more shop mail"),
        "quick_replies.json": ([_dump(q) for q in QuickReply.objects.filter(workspace=workspace)], "Your saved quick replies"),
        "broadcasts.json": ([_dump(b) for b in Broadcast.objects.filter(workspace=workspace)], "Messages you sent to customers (counts only)"),
        "download_grants.json": (
            [{**_dump(g, skip=("token_hash",)), "order_number": g.order.number, "product_title": g.product.title, "state": g.state}
             for g in DownloadGrant.objects.filter(order__workspace=workspace).select_related("order", "product")],
            "Who may download which digital file (no tokens, no files)"),
        "memberships.json": ([_dump(m, skip=("token_hash",)) | {"state": m.state}
                              for m in Membership.objects.filter(card_id__in=card_ids)], "Memberships and their dates"),
        "member_posts.json": ([_dump(p, skip=("file",)) for p in MemberPost.objects.filter(card_id__in=card_ids)],
                              "Members-only posts (text and file details, not the file)"),
        "bookings.json": ([_dump(b) for b in Booking.objects.filter(card_id__in=card_ids).order_by("start_at")],
                          "Appointments visitors asked for"),
        "events.json": ([_dump(e) for e in events], "Your events"),
        "event_registrations.json": ([_dump(r) for r in registrations],
                                     "People registered for your events (name, e-mail, phone, company, directory choice, check-in, reminder times)"),
        "event_polls.json": ([{**_dump(p), "votes": [{"registration_id": str(v.registration_id), "option": v.option} for v in p.votes.all()]}
                              for p in polls], "Live polls and the vote of each registration"),
        "event_questions.json": (
            [{**_dump(q), "voted_by": [str(v.registration_id) for v in q.votes.all()]} for q in questions],
            "Questions attendees asked and who voted for them"),
    }


def sso_export(workspace):
    """The company's single sign-on setup without its secret."""
    from workspaces.models import SsoConnection

    row = SsoConnection.objects.filter(workspace=workspace).first()
    if row is None:
        return None
    return {**_dump(row, skip=("client_secret_enc", "discovery")), "client_secret": "stored encrypted, never exported"}


def billing_export(workspace):
    """The invoice details the owner gave and the invoices issued to the workspace."""
    from billing.models import BillingProfile, Payment

    profile = BillingProfile.objects.filter(workspace=workspace).first()
    return {
        "billing_profile": _dump(profile) if profile else None,
        "invoices": [
            {"number": p.number, "paid_at": p.paid_at.isoformat(), "amount_minor": p.amount_minor, "currency": p.currency,
             "vat_rate_bp": p.vat_rate_bp, "vat_minor": p.vat_minor, "seats": p.seats}
            for p in Payment.objects.filter(workspace=workspace).order_by("paid_at")
        ],
    }


# ---------------------------------------------------------------- export of one person's own side records

def _first_name(user):
    return ((user.full_name or "").split(" ")[0])[:40] if user is not None else ""


def user_extra_export(user):
    """{file name: (data, description)} for what a person's export holds besides cards, leads and the network."""
    from accounts.models import EmailVerificationToken, ReferralReward, User
    from billing.models import BillingProfile, Payment
    from notify.models import AlertPreference
    from partnerships.models import PartnershipProposal
    from workspaces.models import Member, SsoIdentity

    proposals = PartnershipProposal.objects.filter(Q(from_user=user) | Q(to_user=user)).select_related("from_user", "to_user")
    sent_rows = [
        {"direction": "sent" if p.from_user_id == user.id else "received", "title": p.title, "message": p.message, "kind": p.kind,
         "status": p.status, "created_at": p.created_at.isoformat(), "responded_at": p.responded_at.isoformat() if p.responded_at else None,
         "other_person": _first_name(p.to_user if p.from_user_id == user.id else p.from_user)}
        for p in proposals.order_by("created_at")
    ]
    rewards = {r.referred_id: r for r in ReferralReward.objects.filter(referrer=user)}
    referred = [
        {"first_name": _first_name(u), "joined_at": u.created_at.isoformat(), "reward_status": rewards[u.id].status if u.id in rewards else None}
        for u in User.objects.filter(referred_by=user).order_by("created_at")
    ]
    identities = SsoIdentity.objects.filter(user=user).select_related("connection__workspace")
    owned = list(Member.objects.filter(user=user, role="owner").values_list("workspace_id", flat=True))
    profiles = BillingProfile.objects.filter(workspace_id__in=owned).select_related("workspace")
    invoices = Payment.objects.filter(workspace_id__in=owned).order_by("paid_at")
    registrations = (
        EventRegistration.objects.filter(email__iexact=user.email).select_related("event__workspace").order_by("created_at")
    )
    return {
        "partnerships.json": (sent_rows, "Business proposals you sent and received (the other person's first name only)"),
        "referrals.json": ({
            "referral_code": user.referral_code,
            "invited_by": _first_name(user.referred_by) if user.referred_by_id else None,
            "people_you_invited": referred,
        }, "Your referral code and the people you invited (first names and status only)"),
        "sso.json": ([{"company": i.connection.workspace.name, "provider": i.connection.issuer,
                       "first_seen_at": i.first_seen_at.isoformat(), "last_seen_at": i.last_seen_at.isoformat()} for i in identities],
                     "Single sign-on links between you and a company's identity provider"),
        "billing.json": ({
            "billing_profiles": [{"workspace": p.workspace.name, **_dump(p, skip=("id", "workspace"))} for p in profiles],
            "invoices": [{"number": i.number, "paid_at": i.paid_at.isoformat(), "amount_minor": i.amount_minor, "currency": i.currency,
                          "vat_rate_bp": i.vat_rate_bp, "vat_minor": i.vat_minor} for i in invoices],
        }, "Invoice details you gave and the invoices issued to your workspaces"),
        "email_verification.json": ({
            "email_verified": user.email_verified, "show_verified_badge": user.show_verified_badge,
            "links_sent": [{"email": t.email, "sent_at": t.created_at.isoformat(), "used_at": t.used_at.isoformat() if t.used_at else None}
                           for t in EmailVerificationToken.objects.filter(user=user).order_by("created_at")],
        }, "Whether your address is verified, and the verification links we sent (no tokens)"),
        "alert_preferences.json": ([_dump(a) for a in AlertPreference.objects.filter(user=user)], "Your e-mail alert switches per workspace"),
        "event_registrations.json": ([{**_dump(r, skip=("checkin_code",)), "event": r.event.title, "organiser": r.event.workspace.name}
                                      for r in registrations],
                                     "Events you registered for with your e-mail address"),
    }


# ---------------------------------------------------------------- erasing a workspace

def _storage_names(rows, *fields):
    """[(storage, name)] for the given file fields of model rows."""
    out = []
    for row in rows:
        for field in fields:
            f = getattr(row, field)
            if f and f.name:
                out.append((f.storage, f.name))
    return out


def delete_stored(files):
    for storage, name in files:
        try:
            storage.delete(name)
        except Exception:  # a missing file is not a reason to stop erasing
            log.warning("Could not delete file %s", name)


def collect_workspace_files(workspace):
    """The product files (private), product pictures and members-only files of every card of a workspace, as (storage, name)."""
    card_ids = _workspace_card_ids(workspace)
    files = _storage_names(Product.objects.filter(card_id__in=card_ids), "file", "image")
    files += _storage_names(ProductImage.objects.filter(product__card_id__in=card_ids), "image")
    files += _storage_names(MemberPost.objects.filter(card_id__in=card_ids), "file")
    return files


def erase_workspace_data(workspace):
    """Delete every shop, event and sign-in record of a workspace (called inside purge_workspace's transaction, before its
    cards are deleted). Returns the files to remove from disk once the transaction commits. Invoices and the billing profile stay
    (accounting retention)."""
    from notify.models import AlertPreference
    from workspaces.models import SsoConnection

    files = collect_workspace_files(workspace)
    Review.objects.filter(workspace=workspace).delete()
    Order.objects.filter(workspace=workspace).delete()  # grants and membership links go with their order
    LoyaltyEntry.objects.filter(workspace=workspace).delete()
    AbandonedBasket.objects.filter(card__workspace=workspace).delete()
    MailOptOut.objects.filter(workspace=workspace).delete()
    CustomerLabel.objects.filter(workspace=workspace).delete()
    QuickReply.objects.filter(workspace=workspace).delete()
    Broadcast.objects.filter(workspace=workspace).delete()
    Membership.objects.filter(card__workspace=workspace).delete()
    MemberPost.objects.filter(card__workspace=workspace).delete()
    Booking.objects.filter(card__workspace=workspace).delete()
    Event.objects.filter(workspace=workspace).delete()  # registrations, sessions, polls, votes and questions cascade
    SsoConnection.objects.filter(workspace=workspace).delete()  # takes the encrypted client secret, identities and login states
    AlertPreference.objects.filter(workspace=workspace).delete()
    return files


# ---------------------------------------------------------------- erasing a person

def erase_user_extra(user):
    """Account erasure: proposals, referral links, SSO identities, verification links and alert switches of the person."""
    from accounts.models import EmailVerificationToken, User
    from notify.models import AlertPreference
    from partnerships.models import PartnershipProposal
    from workspaces.models import SsoIdentity

    PartnershipProposal.objects.filter(Q(from_user=user) | Q(to_user=user)).delete()
    User.objects.filter(referred_by=user).update(referred_by=None)  # the reward rows stay, so the counts stay
    SsoIdentity.objects.filter(user=user).delete()
    EmailVerificationToken.objects.filter(user=user).delete()
    AlertPreference.objects.filter(user=user).delete()
    user.referral_code = None
    user.referred_by = None
    user.show_verified_badge = False


# ---------------------------------------------------------------- erasing one customer or attendee

def _keys_and_emails(phone, email, workspace):
    """Everything that identifies the same person: the phone key and e-mail given, plus those found on matching orders."""
    keys = {phone_key(phone)} - {""}
    emails = {(email or "").strip().lower()} - {""}
    for _ in range(2):  # one extra round links an order found by phone to its e-mail and the other way round
        if not keys and not emails:
            break
        orders = Order.objects.filter(workspace=workspace).filter(Q(phone_key__in=keys) | Q(customer_email__in=list(emails)))
        for key, mail in orders.values_list("phone_key", "customer_email"):
            if key:
                keys.add(key)
            if mail:
                emails.add(mail.strip().lower())
    return keys, emails


def _matches(phone_value, email_value, keys, emails):
    return (bool(phone_value) and phone_key(phone_value) in keys) or ((email_value or "").strip().lower() in emails)


def _tombstone(row_id):
    return f"erased-{str(row_id).replace('-', '')[:12]}@{TOMBSTONE_DOMAIN}"


@transaction.atomic
def erase_contact(workspace, phone="", email=""):
    """Erase one customer or attendee from one workspace. Totals stay for the books; names, phone, e-mail, address and notes go.
    Returns the counts (never the identifiers). The unsubscribe list keeps the person's hashed address so no mail can restart."""
    keys, emails = _keys_and_emails(phone, email, workspace)
    counts = {k: 0 for k in (
        "orders", "reviews", "loyalty_entries", "labels", "baskets", "event_registrations", "questions", "memberships",
        "download_grants", "bookings", "leads",
    )}
    if not keys and not emails:
        return counts
    now = timezone.now()
    card_ids = _workspace_card_ids(workspace)

    order_q = Q(phone_key__in=keys) | Q(customer_email__in=list(emails))
    orders = Order.objects.filter(workspace=workspace).filter(order_q)
    order_ids = list(orders.values_list("id", flat=True))
    counts["orders"] = orders.update(
        customer_name=ERASED, customer_phone="", phone_key="", customer_email="", address="", note="", marketing_ok=False, pay_url="",
    )
    counts["reviews"] = Review.objects.filter(order_id__in=order_ids).update(buyer_name=ANONYMOUS, text="", title="")
    counts["download_grants"] = DownloadGrant.objects.filter(order_id__in=order_ids, revoked_at__isnull=True).update(revoked_at=now)

    counts["loyalty_entries"] = LoyaltyEntry.objects.filter(workspace=workspace, phone_key__in=keys).delete()[0]
    counts["labels"] = CustomerLabel.objects.filter(workspace=workspace, phone_key__in=keys).delete()[0]
    # MailOptOut is not touched: it holds hashes only. An opt-out the person never made is not invented here either.
    counts["baskets"] = AbandonedBasket.objects.filter(card_id__in=card_ids, email__in=list(emails)).delete()[0]

    member_q = Q(phone_key__in=keys) | Q(email__in=list(emails)) | Q(paid_by__order_id__in=order_ids)
    members = Membership.objects.filter(card_id__in=card_ids).filter(member_q).distinct()
    member_ids = list(members.values_list("id", flat=True))
    counts["memberships"] = Membership.objects.filter(id__in=member_ids).update(
        name="", phone="", phone_key="", email="", revoked_at=now,
    )

    for booking in Booking.objects.filter(card_id__in=card_ids):
        if _matches(booking.phone, booking.email, keys, emails):
            Booking.objects.filter(pk=booking.pk).update(
                name=ERASED, email=_tombstone(booking.pk), phone="", note="", updated_at=now,
            )
            counts["bookings"] += 1

    event_ids = list(Event.objects.filter(workspace=workspace).values_list("id", flat=True))
    reg_ids = [
        r.pk for r in EventRegistration.objects.filter(event_id__in=event_ids)
        if _matches(r.phone, r.email, keys, emails)
    ]
    for reg_id in reg_ids:
        EventRegistration.objects.filter(pk=reg_id).update(
            name=ERASED, email=_tombstone(reg_id), phone="", company="", note="", directory_opt_in=False, mail_optout=True, lead=None,
        )
    counts["event_registrations"] = len(reg_ids)
    counts["questions"] = Question.objects.filter(registration_id__in=reg_ids).update(text=ERASED, status=Question.HIDDEN)

    if workspace.kind == "company":
        lead_qs = company_owned_leads(workspace)
    else:
        lead_qs = Lead.objects.filter(Q(workspace=workspace) | Q(card__workspace=workspace))
    lead_ids = [lead.pk for lead in lead_qs.distinct() if _matches(lead.phone, lead.email, keys, emails)]
    Lead.objects.filter(pk__in=lead_ids).delete()
    counts["leads"] = len(lead_ids)
    return counts

