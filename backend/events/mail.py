"""The thank-you mail an owner sends to the people who registered for an event. One mail per person, each with a one-click
unsubscribe link and header. Runs after the response; one bad address never stops the others."""
import re

from django.conf import settings

from ilaf.emails import send_brand_email
from ilaf.i18n import tr

from . import services
from .models import EventRegistration

_ARABIC = re.compile(r"[؀-ۿ]")


def mail_language(subject, message):
    """The mail is in the language the owner wrote it in: Arabic script means Arabic (right to left), anything else English."""
    return "ar" if _ARABIC.search(f"{subject} {message}") else "en"


def unsubscribe_note(lang, url):
    return tr(lang, "You get this because you registered for an event. Unsubscribe in one click: {url}", url=url)


def send_follow_up(event_id, registration_ids, subject, message):
    """Send to each registration. Returns how many mails were handed over."""
    from .models import Event

    event = Event.objects.select_related("workspace").filter(pk=event_id).first()
    if event is None:
        return 0
    lang = mail_language(subject, message)
    paragraphs = [p.strip() for p in message.split("\n") if p.strip()]
    sent = 0
    workspace = event.workspace if event.workspace.kind == "company" else None
    for row in EventRegistration.objects.filter(pk__in=registration_ids, mail_optout=False).iterator():
        url = services.unsubscribe_url(row.pk)
        headers = {"List-Unsubscribe": f"<{url}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}
        try:
            send_brand_email(
                row.email, subject, event.title, paragraphs + [unsubscribe_note(lang, url)], None, None, lang,
                kind="event_follow_up", headers=headers, workspace=workspace,
            )
            sent += 1
        except Exception:
            continue
    return sent
