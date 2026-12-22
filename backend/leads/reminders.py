"""Follow-up reminders: one e-mail (and a browser notification) when a contact's follow-up date has come.

`send_due_reminders` is safe to run as often as you like: a lead is marked (`follow_up_reminded_at`) once its reminder went out,
and setting a new date clears the mark. Contacts that are won or lost are skipped. Who is told: the colleague the contact is
assigned to, else the person holding the card the contact came in on.
"""
import logging

from django.conf import settings
from django.utils import timezone

from ilaf.emails import send_brand_email
from ilaf.i18n import language_or_default, tr, trn
from notify import services as push

from .models import Lead
from .workflow import CLOSED_STATUSES

log = logging.getLogger(__name__)
BATCH = 500


def recipients(lead):
    """The accounts to remind about this lead (active, with an e-mail address)."""
    users = []
    if lead.assignee_id and lead.assignee.user_id:
        users.append(lead.assignee.user)
    elif lead.card_id:
        card = lead.card
        if card.owner_id:
            users.append(card.owner)
        elif card.member_id and card.member.user_id:
            users.append(card.member.user)
    return [u for u in users if u.is_active and u.email]


def due_leads(now=None):
    now = now or timezone.now()
    return (
        Lead.objects.filter(follow_up_at__lte=now, follow_up_reminded_at__isnull=True)
        .exclude(status__in=CLOSED_STATUSES)
        .select_related("card", "assignee", "assignee__user", "workspace")
        .order_by("follow_up_at")[:BATCH]
    )


def send_due_reminders(now=None):
    """Remind everyone whose contacts are due. Returns the number of contacts reminded."""
    now = now or timezone.now()
    grouped = {}
    for lead in due_leads(now):
        for user in recipients(lead):
            grouped.setdefault(user.id, (user, []))[1].append(lead)
        grouped.setdefault(None, (None, []))[1].append(lead)
    done = []
    for key, (user, leads) in grouped.items():
        if user is None:
            continue
        try:
            _send(user, leads)
        except Exception:
            log.exception("follow-up reminder failed")
    for lead in grouped.get(None, (None, []))[1]:
        done.append(lead.id)
    if done:
        Lead.objects.filter(pk__in=done).update(follow_up_reminded_at=now)
    return len(done)


def _send(user, leads):
    lang = language_or_default(user.language)
    link = f"{settings.WEB_BASE_URL}/app/contacts?follow_up=overdue"
    names = [l.name or l.company or tr(lang, "A contact") for l in leads[:5]]
    more = len(leads) - len(names)
    subject = trn(lang, len(leads), "Follow up with {n} contact today", "Follow up with {n} contacts today")
    paragraphs = [trn(lang, len(leads), "{n} contact is waiting for your follow-up:", "{n} contacts are waiting for your follow-up:")]
    paragraphs.append(", ".join(names) + (tr(lang, " and {n} more", n=more) if more > 0 else ""))
    send_brand_email(user.email, subject, tr(lang, "Time to follow up"), paragraphs, tr(lang, "Open my contacts"), link, lang)
    push.notify_user(user, "lead", subject, paragraphs[1], url="/app/contacts?follow_up=overdue", tag="follow-up")
