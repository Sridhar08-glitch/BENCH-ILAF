"""Automatic event reminders: one mail 24 hours and one mail 1 hour before the start, to each registered person, never twice.

A cron job runs `send_event_reminders` every 10 minutes. Each reminder has a window with a tolerance so a missed run is caught up:
  * 24 hours: from 24 h to 22 h before the start (people who registered inside that window just signed up, so they get only the 1 hour one);
  * 1 hour:   from 1 h before the start until the start.
A reminder is claimed with one UPDATE (the sent time), so two runs at once cannot send the same reminder twice.
Skipped: events that switched reminders off, events that already started (24 h) or ended, people who checked in, people who unsubscribed
(the same one-click unsubscribe as the follow-up mail), and workspaces that are suspended or being deleted."""
import re
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from ilaf.emails import send_brand_email
from ilaf.i18n import month_name, tr
from zoneinfo import ZoneInfo

from . import services
from .models import Event, EventRegistration

_ARABIC = re.compile(r"[؀-ۿ]")

H24 = (timedelta(hours=22), timedelta(hours=24))  # time left until the start: from 24 h to 22 h
H1 = (timedelta(0), timedelta(hours=1))


def reminder_language(event, row):
    """Arabic when the event text or what the person typed has Arabic letters, otherwise English."""
    text = f"{event.title} {event.description} {row.name} {row.company} {row.note}"
    return "ar" if _ARABIC.search(text) else "en"


def local_start(event, lang):
    try:
        zone = ZoneInfo(event.timezone)
    except Exception:
        zone = ZoneInfo(services.DEFAULT_TIMEZONE)
    value = event.starts_at.astimezone(zone)
    return f"{value.day} {month_name(lang, value.month)} {value.year}, {value:%H:%M} ({event.timezone})"


def _send(event, row, hours, lang):
    url = services.unsubscribe_url(row.pk)
    headers = {"List-Unsubscribe": f"<{url}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}
    link = f"{settings.WEB_BASE_URL}/e/{event.id}"
    if hours == 24:
        subject = tr(lang, "Tomorrow: {title}", title=event.title)
        intro = tr(lang, "A reminder: {title} starts in about 24 hours.", title=event.title)
    else:
        subject = tr(lang, "Starting in 1 hour: {title}", title=event.title)
        intro = tr(lang, "A reminder: {title} starts in about 1 hour.", title=event.title)
    place = ", ".join(p for p in (event.location, event.city) if p)
    paragraphs = [intro, tr(lang, "When: {when}", when=local_start(event, lang))]
    if place:
        paragraphs.append(tr(lang, "Where: {place}", place=place))
    paragraphs.append(tr(lang, "Your check-in code: {code}", code=row.checkin_code))
    paragraphs.append(tr(lang, "You get this because you registered for an event. Unsubscribe in one click: {url}", url=url))
    workspace = event.workspace if event.workspace.kind == "company" else None
    send_brand_email(row.email, subject, event.title, paragraphs, tr(lang, "View the event"), link, lang,
                     kind="event_reminder", headers=headers, workspace=workspace)


def _claim(row_id, field, now):
    return bool(EventRegistration.objects.filter(pk=row_id, **{f"{field}__isnull": True}).update(**{field: now}))


def send_due(now=None, dry_run=False):
    """Send every reminder that is due. Returns {"24": n, "1": n}."""
    now = now or timezone.now()
    counts = {"24": 0, "1": 0}
    # Only events that start within the next 25 hours can have a reminder due; reminders on and the host still active.
    events = (Event.objects.filter(reminders_enabled=True, starts_at__gt=now, starts_at__lte=now + timedelta(hours=25),
                                   workspace__suspended_at__isnull=True, workspace__deleted_at__isnull=True,
                                   workspace__deletion_due_at__isnull=True)
              .select_related("workspace"))
    for event in events:
        left = event.starts_at - now
        for hours, window, field in ((24, H24, "reminder_24_sent_at"), (1, H1, "reminder_1_sent_at")):
            if not window[0] <= left <= window[1]:
                continue
            rows = event.registrations.filter(mail_optout=False, checked_in_at__isnull=True, **{f"{field}__isnull": True})
            if hours == 24:
                rows = rows.filter(created_at__lte=event.starts_at - timedelta(hours=24))
            for row in rows.iterator():
                if dry_run:
                    counts[str(hours)] += 1
                    continue
                if not _claim(row.pk, field, now):
                    continue
                try:
                    _send(event, row, hours, reminder_language(event, row))
                    counts[str(hours)] += 1
                except Exception:
                    continue
    return counts
