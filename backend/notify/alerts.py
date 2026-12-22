"""E-mail alerts: a new lead, a view milestone and (optional) a view spike.

The alert mails carry no contact details: a lead alert has the visitor's name and where it came from, the others only numbers.
The person signs in (link to /app/contacts or /app/analytics) to read more. Every mail has a one-click unsubscribe link for its
own kind, made with the same signed token as the weekly report (`analytics.weekly`), and the matching List-Unsubscribe headers.

Lead alerts: the card's holder is already told about a lead by `leads.services.notify_lead` (with the details they typed); this
module adds (a) the switch `lead_email` for that mail and (b) a short, rate limited alert for owners and admins who asked for
"company leads" (`lead_email_all`) and are allowed to see the lead. At most one alert per person and card every 5 minutes; leads
that arrive meanwhile are counted and go out together as "N new leads" by the next lead or by `send_milestone_alerts`.
"""
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from accounts.models import User
from analytics import weekly
from ilaf.emails import send_brand_email
from ilaf.i18n import language_or_default, tr, trn
from workspaces.access import MANAGER_ROLES
from workspaces.models import Member

from .models import AlertPreference, LeadAlertState

KINDS = ("lead", "milestone", "spike", "order", "event", "review")
FIELD_OF_KIND = {"lead": "lead_email", "milestone": "milestone_email", "spike": "spike_email", "order": "order_email", "event": "event_email", "review": "review_email"}
LEAD_WINDOW = timedelta(minutes=5)
MILESTONES = (100, 500, 1000, 5000, 10000)
SPIKE_FACTOR = 3
SPIKE_MIN_VIEWS = 20
SPIKE_BASELINE_DAYS = 14
SOURCE_NAMES = {
    "exchange": "a contact form", "meeting_request": "a meeting request", "scanned_card": "a scanned card", "event": "an event",
}


# ---------------------------------------------------------------- preferences
def get_pref(user, workspace):
    pref, _ = AlertPreference.objects.get_or_create(user=user, workspace=workspace)
    return pref


def wants(user, workspace_id, field):
    """The person's switch for one alert (the default when they never changed it)."""
    row = AlertPreference.objects.filter(user=user, workspace_id=workspace_id).first()
    return getattr(row, field) if row else AlertPreference._meta.get_field(field).default


def is_manager(member):
    return member.role in MANAGER_ROLES and member.workspace.kind == "company"


def prefs_json(pref, member):
    manager = is_manager(member)
    return {
        "lead_email": pref.lead_email,
        "lead_email_all": pref.lead_email_all if manager else None,
        "can_lead_email_all": manager,
        "milestone_email": pref.milestone_email,
        "spike_email": pref.spike_email,
        "order_email": pref.order_email,
        "event_email": pref.event_email,
        "review_email": pref.review_email,
    }


def set_kind(user, workspace, kind, on):
    """Used by the unsubscribe link."""
    pref = get_pref(user, workspace)
    setattr(pref, FIELD_OF_KIND[kind], on)
    pref.save()


# ---------------------------------------------------------------- who and how
def holder_users(card):
    """The people who hold a card: its owner account, or the seat's account."""
    found = []
    if card.owner_id:
        found.append(card.owner)
    elif card.member_id and card.member.user_id:
        found.append(card.member.user)
    return [u for u in found if u.is_active and u.email]


def unsub_headers(user_id, workspace_id, kind):
    url = weekly.unsubscribe_url(user_id, workspace_id, kind)
    return url, {"List-Unsubscribe": f"<{url}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}


def _send(user, workspace_id, kind, lang, subject, heading, paragraphs, button_text, button_url):
    """One alert mail with the unsubscribe line and headers. Raises when the mail could not be handed over."""
    url, headers = unsub_headers(user.id, workspace_id, kind)
    paragraphs = list(paragraphs) + [
        tr(lang, "You get this because the alert is on. Unsubscribe in one click: {url}", url=url),
        tr(lang, "Change your alerts: {url}", url=f"{settings.WEB_BASE_URL}/app/settings/notifications"),
    ]
    send_brand_email(user.email, subject, heading, paragraphs, button_text, button_url, lang, headers=headers)


def _lang(user):
    return language_or_default(user.language)


# ---------------------------------------------------------------- lead alerts
def lead_alert_recipients(card, lead):
    """Owners and admins who switched on company-wide lead alerts and may see this lead, apart from those who already got the
    full lead mail."""
    from leads.services import card_recipients
    from leads.workflow import can_see

    ws = card.workspace
    if ws.kind != "company":
        return []
    covered = {a.lower() for a in card_recipients(card, lead)}
    out = []
    members = Member.objects.filter(
        workspace=ws, role__in=MANAGER_ROLES, status="active", user__isnull=False
    ).select_related("user", "workspace")
    for m in members:
        if not m.user.is_active or not m.user.email or m.user.email.lower() in covered:
            continue
        pref = AlertPreference.objects.filter(user=m.user, workspace=ws).first()
        if not pref or not (pref.lead_email and pref.lead_email_all):
            continue
        if can_see(m, lead):
            out.append(m.user)
    return out


def holder_wants_lead_mail(address, workspace_id):
    """False when the account behind this address switched the lead e-mail off (an address with no account stays on)."""
    user = User.objects.filter(email__iexact=address).first()
    return True if user is None else wants(user, workspace_id, "lead_email")


def _lead_mail(user, card, count, lead=None):
    lang = _lang(user)
    card_name = card.name or tr(lang, "Your card")
    link = f"{settings.WEB_BASE_URL}/app/contacts"
    if count == 1 and lead is not None:
        from leads.services import _subject_name

        who = _subject_name(lead.name)
        via = tr(lang, SOURCE_NAMES.get(lead.source, "your card"))
        subject = tr(lang, "New lead on {card}", card=card_name)
        heading = tr(lang, "You have a new lead")
        paragraphs = [tr(lang, "{name} got in touch through {via} on {card}.", name=who, via=via, card=card_name)]
    else:
        subject = trn(lang, count, "{n} new lead on {card}", "{n} new leads on {card}", card=card_name)
        heading = trn(lang, count, "You have {n} new lead", "You have {n} new leads")
        paragraphs = [trn(lang, count, "{n} new lead came in on {card}.", "{n} new leads came in on {card}.", card=card_name)]
    return lang, subject, heading, paragraphs, link


def send_lead_alerts(card, lead):
    """Called after a lead is saved. Never raises."""
    sent = 0
    try:
        users = lead_alert_recipients(card, lead)
    except Exception:
        return 0
    for user in users:
        try:
            if _send_or_hold(user, card, lead):
                sent += 1
        except Exception:
            continue
    return sent


def _send_or_hold(user, card, lead=None):
    """Send now when the last alert for this person and card is older than 5 minutes; otherwise count the lead for later."""
    now = timezone.now()
    with transaction.atomic():
        state, _ = LeadAlertState.objects.select_for_update().get_or_create(user=user, card=card)
        due = state.last_sent_at is None or now - state.last_sent_at >= LEAD_WINDOW
        if lead is not None and not due:
            state.pending += 1
            state.save(update_fields=["pending"])
            return False
        count = state.pending + (1 if lead is not None else 0)
        if count == 0:
            return False
        lang, subject, heading, paragraphs, link = _lead_mail(user, card, count, lead if count == 1 else None)
        try:
            _send(user, card.workspace_id, "lead", lang, subject, heading, paragraphs, tr(lang, "Open your contacts"), link)
        except Exception:
            if lead is not None:  # keep the lead counted, so the next mail still includes it
                state.pending += 1
                state.save(update_fields=["pending"])
            return False
        state.last_sent_at, state.pending = now, 0
        state.save(update_fields=["last_sent_at", "pending"])
        return True


def flush_pending_lead_alerts(now=None):
    """Send the batched "N new leads" mails whose 5 minutes are over. Returns how many went out."""
    now = now or timezone.now()
    sent = 0
    states = (
        LeadAlertState.objects.filter(pending__gt=0, last_sent_at__lte=now - LEAD_WINDOW).select_related("user", "card__workspace")
    )
    for state in states:
        if not wants(state.user, state.card.workspace_id, "lead_email"):
            LeadAlertState.objects.filter(pk=state.pk).update(pending=0)
            continue
        try:
            if _send_or_hold(state.user, state.card, None):
                sent += 1
        except Exception:
            continue
    return sent


# ---------------------------------------------------------------- milestones and spikes
def card_audience(card):
    """The people a card's numbers are for: its holder, or the owners and admins for the company's own card."""
    users = holder_users(card)
    if users:
        return users
    if card.workspace.kind == "company":
        members = Member.objects.filter(
            workspace_id=card.workspace_id, role__in=MANAGER_ROLES, status="active", user__isnull=False
        ).select_related("user")
        return [m.user for m in members if m.user.is_active and m.user.email]
    return []


def send_milestone(card, milestone):
    """Mail everyone who wants it; returns how many mails went out."""
    sent = 0
    for user in card_audience(card):
        if not wants(user, card.workspace_id, "milestone_email"):
            continue
        lang = _lang(user)
        card_name = card.name or tr(lang, "Your card")
        subject = tr(lang, "{card} reached {n} views", card=card_name, n=f"{milestone:,}")
        paragraphs = [tr(lang, "{card} has now been viewed {n} times.", card=card_name, n=f"{milestone:,}")]
        try:
            _send(user, card.workspace_id, "milestone", lang, subject, tr(lang, "A new milestone"), paragraphs,
                  tr(lang, "Open your analytics"), f"{settings.WEB_BASE_URL}/app/analytics")
            sent += 1
        except Exception:
            continue
    return sent


def send_spike(card, views):
    sent = 0
    for user in card_audience(card):
        if not wants(user, card.workspace_id, "spike_email"):
            continue
        lang = _lang(user)
        card_name = card.name or tr(lang, "Your card")
        subject = tr(lang, "{card} had a busy day: {n} views", card=card_name, n=views)
        paragraphs = [tr(lang, "{card} was viewed {n} times yesterday, much more than usual.", card=card_name, n=views)]
        try:
            _send(user, card.workspace_id, "spike", lang, subject, tr(lang, "More views than usual"), paragraphs,
                  tr(lang, "Open your analytics"), f"{settings.WEB_BASE_URL}/app/analytics")
            sent += 1
        except Exception:
            continue
    return sent


def is_spike(views, previous_total):
    """A day with at least 20 views and at least 3 times the average of the 14 days before it."""
    average = previous_total / SPIKE_BASELINE_DAYS
    return views >= SPIKE_MIN_VIEWS and views >= SPIKE_FACTOR * average


def milestones_reached(total):
    return [m for m in MILESTONES if total >= m]
