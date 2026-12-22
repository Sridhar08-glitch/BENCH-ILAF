"""Shop automations: saved baskets and their one reminder, the follow-up after delivery, customer labels, offer broadcasts and quick
replies. Every mail to a buyer carries a one-click unsubscribe link (per company) and never goes to an address that opted out."""
import re
from datetime import timedelta
from urllib.parse import quote

from django.conf import settings
from django.core import signing
from django.db import transaction
from django.utils import timezone

from ilaf.emails import send_brand_email
from ilaf.errors import ApiError, validation_error
from ilaf.i18n import normalise_language, tr
from ilaf.utils import clean_line, clean_multiline, iso

from .models import AbandonedBasket, Broadcast, CustomerLabel, DiscountCode, MailOptOut, Order, QuickReply, email_hash

MAX_FOLLOWUP_TEXT = 300
MAX_BASKETS_PER_EMAIL = 3
BASKET_MIN_AGE = timedelta(hours=2)
BASKET_MAX_AGE = timedelta(hours=24)
BASKET_KEEP = timedelta(days=14)
FOLLOWUP_AFTER = timedelta(days=3)
FOLLOWUP_GIVE_UP = timedelta(days=10)  # an order delivered long ago (before this existed) never gets a late "thanks"
MAX_LABELS = 10
LABEL_MAX = 24
MAX_QUICK_REPLIES = 20
BROADCAST_GAP = timedelta(hours=24)
BROADCAST_MAX = 500
SUBJECT_MAX = 120
MESSAGE_MAX = 1000
BASKET_SALT = "orders.basket.restore"
UNSUB_SALT = "orders.shop.unsubscribe"
_ARABIC = re.compile(r"[؀-ۿ]")


# ---------------------------------------------------------------- unsubscribe
def lower_email(email):
    return (email or "").strip().lower()


def unsubscribe_url(workspace_id, email):
    token = signing.dumps({"w": str(workspace_id), "e": lower_email(email)}, salt=UNSUB_SALT)
    base = settings.API_BASE_URL or "http://localhost:8100"
    return f"{base}/api/v1/public/shop/unsubscribe?token={token}"


def read_unsubscribe_token(token):
    """(workspace_id, email) from a link's token, or None when it is not ours."""
    try:
        data = signing.loads(str(token or "")[:400], salt=UNSUB_SALT)
        return str(data["w"]), lower_email(data["e"])
    except (signing.BadSignature, KeyError, TypeError):
        return None


def set_optout(workspace_id, email, optout):
    if optout:
        MailOptOut.objects.get_or_create(workspace_id=workspace_id, email_hash=email_hash(email))
    else:
        MailOptOut.objects.filter(workspace_id=workspace_id, email_hash=email_hash(email)).delete()


def opted_out(workspace_id, email):
    return MailOptOut.objects.filter(workspace_id=workspace_id, email_hash=email_hash(email)).exists()


def send_shop_mail(workspace, email, subject, heading, paragraphs, lang, button_text=None, button_url=None, kind="shop_automation"):
    """One mail with the unsubscribe link in the text and in the headers. Never raises; True when it was handed over."""
    url = unsubscribe_url(workspace.pk, email)
    headers = {"List-Unsubscribe": f"<{url}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}
    note = tr(lang, "You get this because of an order or a basket you saved. Unsubscribe in one click: {url}", url=url)
    try:
        send_brand_email(
            email, subject, heading, list(paragraphs) + [note], button_text, button_url, lang, kind=kind, headers=headers,
            workspace=workspace if workspace.kind == "company" else None,
        )
        return True
    except Exception:
        return False


def _shop_name(card):
    return (card.name or "").strip() or tr("en", "The seller")


# ---------------------------------------------------------------- saved baskets
def basket_token(basket):
    return signing.dumps(str(basket.pk), salt=BASKET_SALT)


def basket_from_token(token, card=None):
    try:
        pk = signing.loads(str(token or "")[:300], salt=BASKET_SALT, max_age=int(BASKET_KEEP.total_seconds()))
    except signing.BadSignature:
        return None
    try:
        basket = AbandonedBasket.objects.filter(pk=pk).first()
    except Exception:
        return None
    if basket is None or (card is not None and basket.card_id != card.pk):
        return None
    return basket


def save_basket(card, email, lines, lang):
    """Keep this basket for the e-mail (at most 3 per e-mail and card; the oldest goes first). Returns the new row."""
    email = lower_email(email)
    items = []
    for product_id, qty, choice in lines:
        item = {"product_id": product_id, "qty": qty}
        if choice:
            item["options"] = choice
        items.append(item)
    with transaction.atomic():
        old = list(AbandonedBasket.objects.filter(card=card, email=email).order_by("-created_at").values_list("pk", flat=True))
        for pk in old[MAX_BASKETS_PER_EMAIL - 1:]:
            AbandonedBasket.objects.filter(pk=pk).delete()
        return AbandonedBasket.objects.create(card=card, email=email, locale=normalise_language(lang) or "en", items=items)


def mark_recovered(order):
    """An order with the same e-mail on the same card closes the saved baskets that were made before it."""
    if not order.customer_email or order.card_id is None:
        return 0
    return AbandonedBasket.objects.filter(
        card_id=order.card_id, email=lower_email(order.customer_email), recovered_at__isnull=True, created_at__lte=order.created_at,
    ).update(recovered_at=timezone.now())


def basket_counts(card_ids_qs, since):
    """{sent, recovered}: reminders sent since `since` and how many of those baskets ended in an order. Counts only."""
    rows = AbandonedBasket.objects.filter(card__in=card_ids_qs, reminded_at__gte=since)
    return {"sent": rows.count(), "recovered": rows.filter(recovered_at__isnull=False).count()}


def send_basket_reminders(now=None):
    """Send ONE reminder for each saved basket that is between 2 and 24 hours old, then delete baskets older than 14 days.
    Skipped: opted-out addresses, owners who switched it off, baskets whose buyer ordered after saving. Returns the count sent."""
    from .loyalty import automation_of

    now = now or timezone.now()
    AbandonedBasket.objects.filter(created_at__lt=now - BASKET_KEEP).delete()
    due = AbandonedBasket.objects.filter(
        reminded_at__isnull=True, recovered_at__isnull=True,
        created_at__lte=now - BASKET_MIN_AGE, created_at__gte=now - BASKET_MAX_AGE,
    ).select_related("card__workspace")
    sent = 0
    for basket in due.iterator():
        card = basket.card
        if not automation_of(card).basket_reminders_enabled or opted_out(card.workspace_id, basket.email):
            continue
        if Order.objects.filter(card=card, customer_email__iexact=basket.email, created_at__gte=basket.created_at).exists():
            continue
        lang = normalise_language(basket.locale) or "en"
        shop = _shop_name(card)
        url = f"{settings.WEB_BASE_URL}/c/{card.public_code}?basket={basket_token(basket)}"
        AbandonedBasket.objects.filter(pk=basket.pk, reminded_at__isnull=True).update(reminded_at=now)  # first: never twice
        send_shop_mail(
            card.workspace, basket.email, tr(lang, "You left something in your basket at {shop}", shop=shop),
            tr(lang, "Your basket is waiting"),
            [tr(lang, "You saved a basket at {shop}. Your items are still there.", shop=shop)], lang,
            tr(lang, "Go back to my basket"), url, kind="basket_reminder",
        )
        sent += 1
    return sent


# ---------------------------------------------------------------- follow-up after delivery
def send_order_followups(now=None):
    """Thank the buyer once, 3 days after delivery, with the rating link and the owner's discount code. Returns the count sent."""
    from .loyalty import automation_of

    now = now or timezone.now()
    due = Order.objects.filter(
        status="delivered", followup_sent_at__isnull=True, delivered_at__isnull=False, delivered_at__lte=now - FOLLOWUP_AFTER,
        delivered_at__gte=now - FOLLOWUP_GIVE_UP, card__isnull=False,
    ).exclude(customer_email="").select_related("card__workspace")
    sent = 0
    for order in due.iterator():
        row = automation_of(order.card)
        if not row.followup_enabled:
            continue
        Order.objects.filter(pk=order.pk).update(followup_sent_at=now)  # once per order, whatever happens next
        if opted_out(order.workspace_id, order.customer_email):
            continue
        lang = normalise_language(order.lang) or "en"
        shop = _shop_name(order.card)
        lines = [row.followup_text or tr(lang, "Thank you for your order from {shop}. We hope you enjoy it.", shop=shop)]
        code = row.followup_discount_code
        if code and DiscountCode.objects.filter(card=order.card, code=code, on=True).exists():
            lines.append(tr(lang, "A thank-you gift for your next order: use the code {code}.", code=code))
        lines.append(tr(lang, "How was it? Rate your order with the button below."))
        url = f"{settings.WEB_BASE_URL}/order/{order.number}?phone={quote(order.customer_phone)}"
        if send_shop_mail(
            order.card.workspace, order.customer_email, tr(lang, "How was your order from {shop}?", shop=shop),
            tr(lang, "Thank you"), lines, lang, tr(lang, "Rate your order"), url, kind="order_followup",
        ):
            sent += 1
    return sent


# ---------------------------------------------------------------- labels
def clean_label(raw):
    if not isinstance(raw, str):
        raise validation_error({"label": ["Write a label of up to 24 characters."]})
    text = " ".join(raw.split())
    text = clean_line(text, LABEL_MAX) if text else ""
    if not text or len(text) > LABEL_MAX:
        raise validation_error({"label": ["Write a label of up to 24 characters."]})
    return text


def add_label(workspace_id, key, raw):
    label = clean_label(raw)
    with transaction.atomic():
        mine = CustomerLabel.objects.filter(workspace_id=workspace_id, phone_key=key)
        if mine.filter(label__iexact=label).exists():
            return label
        if mine.count() >= MAX_LABELS:
            raise validation_error({"label": ["A customer can have up to 10 labels."]})
        CustomerLabel.objects.create(workspace_id=workspace_id, phone_key=key, label=label)
    return label


def labels_for(workspace_id, keys):
    out = {}
    for row in CustomerLabel.objects.filter(workspace_id=workspace_id, phone_key__in=list(keys)):
        out.setdefault(row.phone_key, []).append(row.label)
    return out


# ---------------------------------------------------------------- broadcast
def mail_language(subject, message):
    return "ar" if _ARABIC.search(f"{subject} {message}") else "en"


def audience(member_orders, workspace_id, label=None):
    """[{phone_key, name, phone, email}] of the customers who accepted offers (optionally with a label). `email` is "" for a customer
    without an address or who opted out of mail; such a customer still appears for the WhatsApp list."""
    qs = member_orders.exclude(phone_key="")
    keys = set(qs.filter(marketing_ok=True).values_list("phone_key", flat=True))
    if label:
        keys &= set(CustomerLabel.objects.filter(workspace_id=workspace_id, label__iexact=label).values_list("phone_key", flat=True))
    out = []
    for key in sorted(keys):
        latest = qs.filter(phone_key=key).order_by("-created_at", "-id").first()
        mailable = qs.filter(phone_key=key, marketing_ok=True).exclude(customer_email="").order_by("-created_at", "-id").first()
        email = lower_email(mailable.customer_email) if mailable else ""
        if email and opted_out(workspace_id, email):
            email = ""
        out.append({"phone_key": key, "name": latest.customer_name, "phone": latest.customer_phone, "email": email})
    return out


def clean_broadcast(data):
    data = data if isinstance(data, dict) else {}
    errors = {}
    subject = message = ""
    try:
        subject = clean_line(data.get("subject") or "", SUBJECT_MAX)
    except Exception:
        errors["subject"] = ["Write a subject of up to 120 characters."]
    if not subject and "subject" not in errors:
        errors["subject"] = ["Write a subject of up to 120 characters."]
    raw = data.get("message")
    if not isinstance(raw, str) or not raw.strip() or len(raw.strip()) > MESSAGE_MAX:
        errors["message"] = ["Write a message of up to 1000 characters."]
    else:
        try:
            message = clean_multiline(raw, MESSAGE_MAX)
        except Exception:
            errors["message"] = ["Write a message of up to 1000 characters."]
    label = data.get("label")
    if label not in (None, ""):
        if not isinstance(label, str):
            errors["label"] = ["Choose a label."]
    if errors:
        raise validation_error(errors)
    return subject, message, (label.strip() if isinstance(label, str) and label.strip() else None)


def reserve_broadcast(workspace, subject, label, recipients):
    """Check the 24-hour rule and the size, record the send, all under a lock so two clicks cannot send twice."""
    from workspaces.models import Workspace

    with transaction.atomic():
        Workspace.objects.select_for_update().filter(pk=workspace.pk).first()
        last = Broadcast.objects.filter(workspace=workspace).order_by("-created_at").first()
        if last and timezone.now() - last.created_at < BROADCAST_GAP:
            raise ApiError("broadcast_too_soon", "You already sent a message to your customers in the last 24 hours. Try again tomorrow.", 429)
        if not recipients:
            raise validation_error({"label": ["Nobody with an e-mail address and a yes to offers matches."]})
        if len(recipients) > BROADCAST_MAX:
            raise ApiError("broadcast_too_big", "A message can go to up to 500 customers. Choose a label to send to fewer.", 400)
        return Broadcast.objects.create(workspace=workspace, subject=subject, audience=label or "offers", recipients=len(recipients))


def send_broadcast(workspace_id, subject, message, emails):
    """Send to each address after the response; one bad address never stops the others. Returns how many mails went out."""
    from workspaces.models import Workspace

    workspace = Workspace.objects.filter(pk=workspace_id).first()
    if workspace is None:
        return 0
    lang = mail_language(subject, message)
    paragraphs = [p.strip() for p in message.split("\n") if p.strip()]
    sent = 0
    for email in emails:
        if opted_out(workspace.pk, email):
            continue
        if send_shop_mail(workspace, email, subject, workspace.name or subject, paragraphs, lang, kind="shop_broadcast"):
            sent += 1
    return sent


def broadcast_json(b):
    return {"id": str(b.id), "subject": b.subject, "audience": b.audience, "recipients": b.recipients, "created_at": iso(b.created_at)}


# ---------------------------------------------------------------- quick replies
PLACEHOLDERS = ("name", "number", "total")


def render_quick_reply(text, order):
    """Fill {name} {number} {total} (first name, order number, "QAR 33.00"). Unknown {words} stay as they are."""
    from .services import money

    values = {
        "name": (order.customer_name or "").split(" ")[0] if order.customer_name else "",
        "number": order.number, "total": f"{order.currency} {money(order.total)}",
    }
    return re.sub(r"\{(name|number|total)\}", lambda m: values[m.group(1)], text or "")


def quick_reply_json(r):
    return {"id": str(r.id), "name": r.name, "text": r.text}


def clean_quick_reply(data, current=None):
    data = data if isinstance(data, dict) else {}
    errors, out = {}, {}
    if current is None or "name" in data:
        try:
            name = clean_line(data.get("name") or "", 40)
        except Exception:
            name = ""
        if not name:
            errors["name"] = ["Give the reply a short name (up to 40 characters)."]
        out["name"] = name
    if current is None or "text" in data:
        raw = data.get("text")
        if not isinstance(raw, str) or not raw.strip() or len(raw.strip()) > 600:
            errors["text"] = ["Write the message (up to 600 characters)."]
        else:
            out["text"] = clean_multiline(raw, 600)
    if errors:
        raise validation_error(errors)
    return out


def check_quick_reply_room(workspace):
    if QuickReply.objects.filter(workspace=workspace).count() >= MAX_QUICK_REPLIES:
        raise validation_error({"name": ["You can save up to 20 quick replies."]})

