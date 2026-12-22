"""Digital goods and memberships of a shop: when a buyer gets their download or their members access, and the mails about it.

There is no online card payment yet, so a buyer orders and pays the owner directly; the owner then marks the order paid or confirmed.
That moment (see `release`) is what delivers a digital line and starts a membership. A free download is delivered at once.
Everything here is safe to run again: a download right exists once per order line, a membership is added to once per order.
"""
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone

from cards.models import Product
from ilaf.emails import send_brand_email
from ilaf.i18n import normalise_language, tr
from ilaf.utils import iso

from .models import GRANT_DAYS, GRANT_MAX_DOWNLOADS, DownloadGrant, Membership, MembershipOrder, hash_token, new_token, phone_key

DELIVERED_STATUSES = ("confirmed", "ready", "delivered")
FILE_KINDS = ("digital", "free_download")
NON_PHYSICAL = ("digital", "free_download", "membership")
REMINDER_DAYS = 3
EXTEND_DAYS = 30


def is_released(order):
    """The owner has taken the money or confirmed the order, so paid digital goods may go out."""
    return order.status != "cancelled" and order.payment_status != "refunded" and (
        order.payment_status == "paid" or order.status in DELIVERED_STATUSES
    )


def products_of(order):
    ids = []
    for line in order.items:
        try:
            ids.append(str(uuid.UUID(str(line.get("product_id")))))
        except (ValueError, TypeError):
            continue
    found = {str(p.id): p for p in Product.objects.filter(pk__in=ids)} if ids else {}
    return [found[i] for i in ids if i in found]


def has_kind(order, *kinds):
    return any(p.kind in kinds for p in products_of(order))


def _links_url(token):
    return f"{settings.WEB_BASE_URL}/download/{token}"


def _lang(order):
    return normalise_language(order.lang) or "en"


def _shop(order):
    return (order.card.name if order.card_id else order.card_name) or "the shop"


# ---------------------------------------------------------------- download grants
def _make_grant(order, product):
    """(grant, raw token) for a new right, or (None, None) when the order line already has one."""
    raw = new_token()
    try:
        with transaction.atomic():
            grant = DownloadGrant.objects.create(
                order=order, product=product, token_hash=hash_token(raw), expires_at=timezone.now() + timedelta(days=GRANT_DAYS),
                max_downloads=GRANT_MAX_DOWNLOADS,
            )
    except IntegrityError:
        return None, None
    return grant, raw


def send_download_mail(order, entries):
    """E-mail the buyer their download links. `entries` is [(product, raw token)]. Never raises; nothing without an address."""
    if not order.customer_email or not entries:
        return
    try:
        lang = _lang(order)
        lines = [tr(lang, "Thank you for your order {number} from {shop}.", number=order.number, shop=_shop(order))]
        for product, raw in entries:
            lines.append(f"{product.file_name or product.title}: {_links_url(raw)}")
        lines.append(tr(lang, "Each link works for {days} days and up to {count} downloads.", days=GRANT_DAYS, count=GRANT_MAX_DOWNLOADS))
        send_brand_email(
            order.customer_email, tr(lang, "Your download from {shop}", shop=_shop(order)), tr(lang, "Your download is ready"), lines,
            button_text=tr(lang, "Download") if len(entries) == 1 else None, button_url=_links_url(entries[0][1]) if len(entries) == 1 else None,
            lang=lang,
        )
        now = timezone.now()
        DownloadGrant.objects.filter(order=order, product__in=[p for p, _ in entries]).update(last_sent_at=now)
    except Exception:
        pass


def release(order):
    """Bring the order's digital lines up to date: revoke everything when it was cancelled or refunded, else deliver what is due.
    Free downloads go out at once; paid files and memberships when the order is paid or confirmed. Safe to call any number of times."""
    if order.status == "cancelled" or order.payment_status == "refunded":
        revoke_for_order(order)
        return
    released = is_released(order)
    entries, membership_products = [], []
    for product in products_of(order):
        if product.kind == "free_download" or (product.kind == "digital" and released):
            if not product.file:
                continue
            grant, raw = _make_grant(order, product)
            if grant is not None:
                entries.append((product, raw))
        elif product.kind == "membership" and released:
            membership_products.append(product)
    send_download_mail(order, entries)
    if membership_products:
        grant_membership(order, membership_products)


def revoke_for_order(order):
    """A cancelled or refunded order loses its downloads, and the days its membership gave."""
    now = timezone.now()
    DownloadGrant.objects.filter(order=order, revoked_at__isnull=True).update(revoked_at=now)
    link = MembershipOrder.objects.select_related("membership").filter(order=order).first()
    if link is None or link.days == 0:
        return
    membership = link.membership
    membership.ends_at = membership.ends_at - timedelta(days=link.days)
    if membership.ends_at <= membership.starts_at:
        membership.revoked_at = membership.revoked_at or now
    membership.save(update_fields=["ends_at", "revoked_at"])
    link.days = 0
    link.save(update_fields=["days"])


def grant_json(grant):
    """The owner's (and the buyer's) view of one download right. The token is never part of it."""
    return {
        "id": str(grant.id), "product_id": str(grant.product_id), "title": grant.product.title,
        "file_name": grant.product.file_name, "file_size": grant.product.file_size, "state": grant.state,
        "downloads": grant.downloads, "max_downloads": grant.max_downloads, "downloads_left": max(0, grant.max_downloads - grant.downloads),
        "expires_at": iso(grant.expires_at), "revoked_at": iso(grant.revoked_at), "last_sent_at": iso(grant.last_sent_at),
    }


def resend_grant(grant):
    """A fresh link with fresh limits, by e-mail. The old link stops working. Answers False when the order has no address."""
    order = grant.order
    raw = new_token()
    grant.token_hash = hash_token(raw)
    grant.expires_at = timezone.now() + timedelta(days=GRANT_DAYS)
    grant.downloads = 0
    grant.revoked_at = None
    grant.save(update_fields=["token_hash", "expires_at", "downloads", "revoked_at"])
    if not order.customer_email:
        return False
    send_download_mail(order, [(grant.product, raw)])
    return True


def revoke_grant(grant):
    if grant.revoked_at is None:
        grant.revoked_at = timezone.now()
        grant.save(update_fields=["revoked_at"])


def grant_by_token(token):
    """The grant a download link belongs to, whatever its state; None for any other text."""
    if not isinstance(token, str) or not 20 <= len(token) <= 100:
        return None
    return DownloadGrant.objects.select_related("product", "order").filter(token_hash=hash_token(token)).first()


def take_download(grant):
    """Count one download if the right is still good. Atomic, so two quick requests cannot use the last download twice."""
    now = timezone.now()
    taken = DownloadGrant.objects.filter(
        pk=grant.pk, revoked_at__isnull=True, expires_at__gt=now, downloads__lt=F("max_downloads"),
    ).update(downloads=F("downloads") + 1)
    return taken == 1


# ---------------------------------------------------------------- memberships
def _member_url(card, raw):
    return f"{settings.WEB_BASE_URL}/m/{card.public_code}?access={raw}"


def send_member_mail(membership, raw, extended=False):
    if not membership.email:
        return
    try:
        lang = normalise_language(membership.lang) or "en"
        shop = membership.card.name or "the shop"
        ends = membership.ends_at.date().isoformat()
        line = "Your membership was extended until {date}." if extended else "Your membership is active until {date}."
        send_brand_email(
            membership.email, tr(lang, "Your membership at {shop}", shop=shop), tr(lang, "Your membership is active"),
            [tr(lang, line, date=ends), tr(lang, "Keep this e-mail: the button opens the members area. Do not share the link.")],
            button_text=tr(lang, "Open the members area"), button_url=_member_url(membership.card, raw), lang=lang,
        )
    except Exception:
        pass


def grant_membership(order, products):
    """Start (or extend) the buyer's membership for a paid order. Once per order. Answers (membership, created) or (None, False)."""
    if not order.card_id:
        return None, False
    days = sum(int(p.duration_days or 0) for p in products)
    if days <= 0:
        return None, False
    now = timezone.now()
    raw = new_token()
    key = phone_key(order.customer_phone)
    email = (order.customer_email or "").lower()
    with transaction.atomic():
        if MembershipOrder.objects.select_for_update().filter(order=order).exists():
            return None, False
        existing = None
        live = Membership.objects.select_for_update().filter(card_id=order.card_id, revoked_at__isnull=True, ends_at__gt=now)
        for row in live.order_by("-ends_at"):
            if (key and row.phone_key == key) or (email and row.email.lower() == email):
                existing = row
                break
        if existing is None:
            membership = Membership.objects.create(
                card_id=order.card_id, name=order.customer_name, phone=order.customer_phone, phone_key=key, email=email,
                lang=order.lang, starts_at=now, ends_at=now + timedelta(days=days), token_hash=hash_token(raw),
            )
        else:
            membership = existing
            membership.ends_at = membership.ends_at + timedelta(days=days)
            membership.token_hash = hash_token(raw)
            if email and not membership.email:
                membership.email = email
            membership.lang = order.lang or membership.lang
            membership.save(update_fields=["ends_at", "token_hash", "email", "lang"])
        try:
            with transaction.atomic():
                MembershipOrder.objects.create(order=order, membership=membership, days=days)
        except IntegrityError:
            return None, False
    send_member_mail(membership, raw, extended=existing is not None)
    return membership, existing is None


def resend_membership(membership):
    """A new members link by e-mail (the old one stops working). False when there is no address or the access was revoked."""
    if membership.revoked_at or not membership.email:
        return False
    raw = new_token()
    membership.token_hash = hash_token(raw)
    membership.save(update_fields=["token_hash"])
    send_member_mail(membership, raw)
    return True


def extend_membership(membership, days=EXTEND_DAYS):
    base = max(membership.ends_at, timezone.now())
    membership.ends_at = base + timedelta(days=days)
    membership.revoked_at = None
    membership.save(update_fields=["ends_at", "revoked_at"])
    return membership


def revoke_membership(membership):
    if membership.revoked_at is None:
        membership.revoked_at = timezone.now()
        membership.save(update_fields=["revoked_at"])


def membership_by_token(card, token):
    """The membership of this card a token belongs to (live, expired or neither), None for a wrong or revoked token."""
    if not isinstance(token, str) or not 20 <= len(token) <= 100:
        return None
    return Membership.objects.filter(card=card, token_hash=hash_token(token), revoked_at__isnull=True).first()


def days_left(membership, now=None):
    now = now or timezone.now()
    seconds = (membership.ends_at - now).total_seconds()
    return max(0, int(-(-seconds // 86400)))


def membership_json(row):
    return {
        "id": str(row.id), "name": row.name, "phone": row.phone, "email": row.email, "starts_at": iso(row.starts_at),
        "ends_at": iso(row.ends_at), "status": row.state, "days_left": days_left(row), "created_at": iso(row.created_at),
    }


def send_reminders(now=None):
    """E-mail the renewal reminder to every live membership that ends within 3 days, once per period. Returns how many went out."""
    now = now or timezone.now()
    sent = 0
    due = Membership.objects.select_related("card").filter(
        revoked_at__isnull=True, ends_at__gt=now, ends_at__lte=now + timedelta(days=REMINDER_DAYS),
    ).exclude(email="")
    for row in due:
        if row.reminded_end == row.ends_at:
            continue
        claimed = Membership.objects.filter(pk=row.pk, ends_at=row.ends_at).exclude(reminded_end=row.ends_at).update(reminded_end=row.ends_at)
        if not claimed:
            continue
        try:
            lang = normalise_language(row.lang) or "en"
            shop = row.card.name or "the shop"
            send_brand_email(
                row.email, tr(lang, "Your membership at {shop} ends soon", shop=shop), tr(lang, "Time to renew your membership"),
                [tr(lang, "Your membership ends on {date}.", date=row.ends_at.date().isoformat()),
                 tr(lang, "To renew, contact {shop} and ask for a new period. The shop's contact details are on the card.", shop=shop)],
                button_text=tr(lang, "Open the card"), button_url=f"{settings.WEB_BASE_URL}/c/{row.card.public_code}", lang=lang,
            )
            sent += 1
        except Exception:
            pass
    return sent


def waiting(order):
    """Titles of the digital lines the buyer still waits for (the owner has not confirmed or taken payment yet)."""
    if order.status == "cancelled" or order.payment_status == "refunded" or is_released(order):
        return []
    return [p.title for p in products_of(order) if p.kind in ("digital", "membership")]
