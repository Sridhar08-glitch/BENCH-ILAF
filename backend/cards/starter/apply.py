"""Applying a starter kit to a card, part by part.

The parts are cover, photo, text, links, products and gallery. Each one follows the same rules as the normal editor write it
stands for (the upload checks and resizing, the company field rules, the plan and extra of the section, the button and
picture limits) and answers either "applied" or a plain reason why it was left out:

    plan_required        a rich-content part on a card that is not paid for (or the page-styles switch is off)
    extra_required       products or gallery on a paid personal card that lacks the extra
    feature_unavailable  the company does not allow that extra on this card
    limit                the card holds less than the kit has (fewer are applied when some fit) or has no room for a section
    locked               a company field rule: the owner of the company decides this field
    failed               an image or value was refused; nothing of that part was kept

A part the kit has nothing for is left untouched (not applied, not skipped). Everything runs in one transaction, each part in its
own savepoint. Files written for a part that fails are removed; files replaced by a part that works are removed after the commit.
"""
import logging
from decimal import Decimal

from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import transaction
from django.db.models import Max
from rest_framework.exceptions import ValidationError as DrfValidationError

from billing import entitlements
from ilaf.errors import ApiError
from ilaf.images import process_cover, process_jpeg
from operations import audit, rules

from .. import extras, sections
from ..features import require_rich_card
from ..models import CardGalleryImage, CardSection, Product, ProductImage
from ..models_commerce import MAX_PRODUCTS_PER_CARD
from ..services import replace_items
from . import kits

log = logging.getLogger(__name__)

PRODUCT_IMAGE_PX = 1200
GATE_REASONS = {"plan_limit": "plan_required", "extra_required": "extra_required", "feature_unavailable": "feature_unavailable"}


class _Skip(Exception):
    """Leave this part out for a plain reason (carries the reason)."""

    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


class _Run:
    """What one apply call did to the file storage: names written (to remove when a part fails) and names replaced (to remove
    once the transaction is through)."""

    def __init__(self, card, member, request, kit):
        self.card, self.member, self.request, self.kit = card, member, request, kit
        self.created, self.stale = [], []
        self.access = rules.access_for(card.workspace, member)

    def upload(self, token):
        return SimpleUploadedFile(f"{token}.jpg", kits.read_asset(token), content_type="image/jpeg")

    def prefix(self, suffix=""):
        return f"{self.card.id.hex[:8]}{suffix}"


def _delete_quietly(names):
    for name in set(n for n in names if n):
        try:
            default_storage.delete(name)
        except Exception:  # a file that cannot be removed is only an orphan; it never fails the apply
            log.warning("starter: could not remove %s", name, exc_info=True)


# ---------------------------------------------------------------- the parts
def _cover(run):
    token = run.kit["cover"]
    if not token:
        return None
    content = process_cover(run.upload(token), run.prefix())
    card = run.card
    run.stale.append(card.cover.name)
    card.cover.save(content.name, content, save=False)
    run.created.append(card.cover.name)
    card.save(update_fields=["cover", "updated_at"])
    return True


def _photo(run):
    token = run.kit["photo"]
    if not token:
        return None
    if rules.photo_permission(run.card.workspace, run.member) != "free":
        raise _Skip("locked")
    content = process_jpeg(run.upload(token), 800, run.prefix())
    card = run.card
    run.stale.append(card.photo.name)
    card.photo.save(content.name, content, save=False)
    run.created.append(card.photo.name)
    card.save(update_fields=["photo", "updated_at"])
    return True


def _text(run):
    if any(run.access[field] != "free" for field in ("name", "title", "company", "address", "bio")):
        raise _Skip("locked")
    card, kit = run.card, run.kit
    for field in ("name", "title", "company", "address", "bio"):
        setattr(card, field, kit[field])
    card.save(update_fields=["name", "title", "company", "address", "bio", "updated_at"])
    return True


def _links(run):
    items = run.kit["items"]
    if not items:
        return None
    access = run.access
    if any(access["buttons"][key] != "free" for key in ("add", "edit", "remove")) or access["mandatory_buttons"]:
        raise _Skip("locked")
    if access["allowed_kinds"] is not None:
        items = [i for i in items if i["kind"] in access["allowed_kinds"]]
    if access["banned_domains"]:
        items = [i for i in items if not rules.banned_domain_of(i, access["banned_domains"])]
    if not items:
        raise _Skip("locked")
    # The old buttons are replaced, so the card's limit counts the new ones alone.
    limit = entitlements.limit_for(run.card, "buttons")
    chosen = items if limit is None else items[:limit]
    if not chosen:
        raise _Skip("limit")
    replace_items(run.card, [{"kind": i["kind"], "value": i["value"], "label": i["label"], "on": True, "icon": None} for i in chosen])
    return len(chosen), ("limit" if len(chosen) < len(items) else None)


def _gate(card, kind):
    """Skip the part when the card may not hold a section of this kind: the page-styles switch, a paid card, the company's extras
    rule and the extra itself, the same checks the section's own endpoints make."""
    try:
        require_rich_card(card)
        extras.check_allowed(card, kind)
        entitlements.require_extra(card, entitlements.SECTION_EXTRA[kind])
    except ApiError as exc:
        raise _Skip(GATE_REASONS.get(exc.code, "plan_required"))


def _section(card, kind):
    """The card's section of this kind (switched on), made when it has none."""
    section = card.sections.filter(kind=kind).order_by("order", "created_at").first()
    if section is not None:
        if not section.on:
            section.on = True
            section.save(update_fields=["on", "updated_at"])
        return section
    try:
        sections.check_can_add(card, kind)
    except ApiError:
        raise _Skip("limit")
    order = (card.sections.aggregate(top=Max("order"))["top"] or 0) + 1 if card.sections.exists() else 0
    return CardSection.objects.create(card=card, kind=kind, data=sections.clean_section_data(kind, {}, card), on=True, order=order)


def _products(run):
    wanted = run.kit["products"]
    if not wanted:
        return None
    card = run.card
    _gate(card, "products")
    limit = entitlements.limit_for(card, "products")
    cap = MAX_PRODUCTS_PER_CARD if limit is None else min(limit, MAX_PRODUCTS_PER_CARD)
    chosen = wanted[:cap]
    if not chosen:
        raise _Skip("limit")
    section = _section(card, "products")
    for old in card.products.all():
        run.stale.extend(i.image.name for i in old.images.all() if i.image)
        if old.image:
            run.stale.append(old.image.name)
    card.products.all().delete()
    for order, data in enumerate(chosen):
        product = Product.objects.create(
            card=card, section_id=section.id, title=data["title"], description=data["description"], price=Decimal(data["price"]),
            currency=data["currency"], badge=data["badge"], order=order,
        )
        if data["image"]:
            content = process_jpeg(run.upload(data["image"]), PRODUCT_IMAGE_PX, run.prefix("-p"))
            image = ProductImage.objects.create(product=product, image=content, order=0)
            run.created.append(image.image.name)
    return len(chosen), ("limit" if len(chosen) < len(wanted) else None)


def _gallery(run):
    wanted = run.kit["gallery"]
    if not wanted:
        return None
    card = run.card
    _gate(card, "gallery")
    metered = entitlements.limit_for(card, "photos")
    cap = sections.MAX_GALLERY_IMAGES if metered is None else min(metered, sections.MAX_METERED_GALLERY_IMAGES)
    chosen = wanted[:cap]
    if not chosen:
        raise _Skip("limit")
    _section(card, "gallery")
    run.stale.extend(i.image.name for i in card.gallery_images.all() if i.image)
    card.gallery_images.all().delete()
    for order, token in enumerate(chosen):
        content = process_cover(run.upload(token), run.prefix("-g"))
        image = CardGalleryImage.objects.create(card=card, image=content, caption="", order=order)
        run.created.append(image.image.name)
    return len(chosen), ("limit" if len(chosen) < len(wanted) else None)


PART_FUNCTIONS = {"cover": _cover, "photo": _photo, "text": _text, "links": _links, "products": _products, "gallery": _gallery}


# ---------------------------------------------------------------- the call
def apply_kit(card, member, kit, parts, request):
    """Apply `parts` (names from kits.PARTS, in any order) of `kit` to `card`. Returns (applied, skipped)."""
    run = _Run(card, member, request, kit)
    applied, skipped = {}, {}
    try:
        with transaction.atomic():
            for name in kits.PARTS:
                if name not in parts:
                    continue
                mark_created, mark_stale = len(run.created), len(run.stale)
                try:
                    with transaction.atomic():
                        result = PART_FUNCTIONS[name](run)
                except _Skip as skip:
                    _forget(run, mark_created, mark_stale)
                    skipped[name] = skip.reason
                    continue
                except (ApiError, DrfValidationError, kits.KitError):
                    _forget(run, mark_created, mark_stale)
                    skipped[name] = "failed"
                    continue
                if result is None:
                    continue
                if isinstance(result, tuple):
                    result, reason = result
                    if reason:
                        skipped[name] = reason
                applied[name] = result
            if applied:
                audit.log(
                    request, card.workspace, "card.updated", "card", card.id, card.name,
                    {"fields": sorted(applied), "via": "starter_kit", "top": kit["top"], **({"business": kit["key"]} if kit.get("key") else {})},
                )
    except BaseException:
        # Something unexpected stopped the whole call: the database is rolled back, so the files written meanwhile go too.
        _delete_quietly(run.created)
        raise
    _delete_quietly(run.stale)
    return applied, skipped


def _forget(run, mark_created, mark_stale):
    """A part did not go through: the files it wrote are removed and the files it meant to replace are kept."""
    _delete_quietly(run.created[mark_created:])
    del run.created[mark_created:]
    del run.stale[mark_stale:]
