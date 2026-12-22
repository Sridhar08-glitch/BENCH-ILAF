"""Owner endpoints for selling and booking on a card: the products (with pictures) and the booking hours.

Every write here is a rich-page feature, so it needs the page-styles switch and a paid plan; reads never ask.
"""
import uuid
from decimal import Decimal, InvalidOperation

from django.core.files.storage import default_storage
from django.db import transaction

from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.errors import ApiError, validation_error
from ilaf.images import process_jpeg
from ilaf.utils import clean_line, clean_multiline, file_url, iso
from staff.flags import require_flag
from workspaces.access import MANAGER_ROLES, card_for_user

from billing import entitlements

from . import booking_slots, extras, product_details as details
from orders import private_files

from .models import BookingSettings, Product, ProductImage, StoreSettings, Table, TableRequest
from .models_commerce import MAX_PRODUCTS_PER_CARD, MAX_TABLES_PER_CARD, default_currency

MAX_PRICE = Decimal("99999999.99")
KIND_VALUES = tuple(k for k, _ in Product.KINDS)
MAX_META_KEYS = 20
PRODUCT_IMAGE_PX = 1200


def _rich_pages_allowed(workspace):
    """Stand-in for the plan rule while cards.features does not provide it: any live subscription counts as paid."""
    from billing.services import is_live

    return is_live(workspace)


def rich_pages_allowed(workspace):
    try:
        from .features import rich_pages_allowed as rule
    except ImportError:
        rule = _rich_pages_allowed
    return rule(workspace)


def require_rich_pages(workspace):
    """Refuse a rich-page write when the switch is off or the plan does not include it."""
    require_flag("page_styles", workspace)
    try:
        from .features import require_rich_pages as rule
    except ImportError:
        if not _rich_pages_allowed(workspace):
            raise ApiError("plan_limit", "Page styles and rich content are part of the paid plans. Upgrade to use them.", 403)
        return
    rule(workspace)


def _card_for_write(request, card_id, store=True):
    """The card for a write. `store` is True for everything that sells (products, store settings, tables, discounts): a person whose
    own account type is Individual cannot add or change those (store_not_for_individual). Booking is not selling."""
    if store:
        from billing.features import require_store_account

        require_store_account(request.user)
    card, member = card_for_user(request.user, card_id)
    if card.status == "suspended" and member.role not in MANAGER_ROLES:
        raise ApiError("forbidden", "This card is suspended.", 403)
    from .features import require_rich_card

    require_rich_card(card)
    return card, member


# ---------------------------------------------------------------- products
def money(value):
    return f"{Decimal(value).quantize(Decimal('0.01'))}"


def product_json(product, request):
    return {
        "id": str(product.id),
        "section_id": str(product.section_id) if product.section_id else None,
        "title": product.title,
        "description": product.description,
        "price": money(product.price),
        "currency": product.currency,
        "image_url": details.cover_url(product, request),
        "images": details.images_json(product, request),
        "long_description": product.long_description,
        "options": product.options or [],
        "min_qty": product.min_qty,
        "max_qty": product.max_qty,
        "sku": product.sku,
        "badge": product.badge,
        "category": product.category,
        "tags": list(product.tags or []),
        "meta": product.meta or {},
        "on": product.on,
        "order": product.order,
        "stock": product.stock,
        "kind": product.kind,
        "duration_days": product.duration_days,
        "file": private_files.file_json(product),
        "created_at": iso(product.created_at),
        "updated_at": iso(product.updated_at),
    }


def _meta_ok(meta):
    """A small object of texts, numbers, switches or short tag lists."""
    if not isinstance(meta, dict) or len(meta) > MAX_META_KEYS:
        return False
    for key, value in meta.items():
        if not isinstance(key, str) or not key or len(key) > 40:
            return False
        if isinstance(value, bool) or value is None or isinstance(value, (int, float)):
            continue
        if isinstance(value, str):
            if len(value) > 120:
                return False
            continue
        if isinstance(value, list):
            if len(value) > 20 or not all(isinstance(v, str) and len(v) <= 40 for v in value):
                return False
            continue
        return False
    return True


def _section_ok(card, section_id):
    """The products section must be one of this card's own; until sections exist any id is kept as given."""
    try:
        from .models import CardSection
    except ImportError:
        return True
    return CardSection.objects.filter(pk=section_id, card=card, kind="products").exists()


def clean_product(data, card, creating, product=None):
    """Validate a product body. On create, missing fields take their defaults; on update only sent keys change."""
    if not isinstance(data, dict):
        raise validation_error({"non_field_errors": ["Send the product as an object."]})
    errors, out = {}, {}

    def text(name, limit, multiline=False):
        raw = data.get(name)
        if raw is None:
            return ""
        if not isinstance(raw, str):
            errors[name] = ["Must be text."]
            return ""
        try:
            return clean_multiline(raw, limit) if multiline else clean_line(raw, limit)
        except DRFValidationError as exc:
            errors[name] = [str(m) for m in exc.detail]
            return ""

    if creating or "title" in data:
        out["title"] = text("title", 80)
        if not out["title"] and "title" not in errors:
            errors["title"] = ["Give the item a name."]
    if creating or "description" in data:
        out["description"] = text("description", 300, multiline=True)
    if creating or "badge" in data:
        out["badge"] = text("badge", 20)
    if creating or "category" in data:
        out["category"] = text("category", 40)
    if creating or "price" in data:
        raw = data.get("price", 0)
        price = None
        if not isinstance(raw, bool) and isinstance(raw, (int, float, str)):
            try:
                price = Decimal(str(raw).strip()).quantize(Decimal("0.01"))
            except (InvalidOperation, ValueError):
                price = None
        if price is None or price < 0 or price > MAX_PRICE:
            errors["price"] = ["Enter a price of zero or more."]
        else:
            out["price"] = price
    if creating or "currency" in data:
        raw = data.get("currency")
        if raw in (None, ""):
            out["currency"] = default_currency(card.workspace)
        elif isinstance(raw, str) and len(raw.strip()) == 3 and raw.strip().isalpha():
            out["currency"] = raw.strip().upper()
        else:
            errors["currency"] = ["Use a three-letter currency code such as QAR."]
    if "tags" in data:
        from orders import venue

        out["tags"] = venue.clean_tags(data.get("tags"), errors)
    if "meta" in data:
        meta = data.get("meta")
        if meta is None:
            out["meta"] = {}
        elif _meta_ok(meta):
            out["meta"] = meta
        else:
            errors["meta"] = ["Details must be a small set of texts, numbers or tags."]
    if "on" in data:
        if isinstance(data["on"], bool):
            out["on"] = data["on"]
        else:
            errors["on"] = ["Must be true or false."]
    if "order" in data:
        raw = data["order"]
        if isinstance(raw, int) and not isinstance(raw, bool) and 0 <= raw <= 9999:
            out["order"] = raw
        else:
            errors["order"] = ["Must be a number."]
    if "stock" in data:
        raw = data["stock"]
        if raw is None:
            out["stock"] = None
        elif isinstance(raw, int) and not isinstance(raw, bool) and 0 <= raw <= 1_000_000:
            out["stock"] = raw
        else:
            errors["stock"] = ["Stock must be empty (unlimited) or a whole number."]
    if "section_id" in data:
        raw = data["section_id"]
        if raw is None:
            out["section_id"] = None
        else:
            try:
                section_id = uuid.UUID(str(raw))
            except ValueError:
                section_id = None
            if section_id is None or not _section_ok(card, section_id):
                errors["section_id"] = ["Choose one of this card's products sections."]
            else:
                out["section_id"] = section_id
    if "image" in data and data["image"] is None:
        out["image"] = None
    kind = data["kind"] if "kind" in data else (product.kind if product else "physical")
    if "kind" in data:
        if kind not in KIND_VALUES:
            errors["kind"] = ["Choose physical, digital, free download or membership."]
            kind = product.kind if product else "physical"
        else:
            out["kind"] = kind
    if creating or "kind" in data or "duration_days" in data:
        if kind == "membership":
            raw = data.get("duration_days", product.duration_days if product and "duration_days" not in data else 30)
            if isinstance(raw, int) and not isinstance(raw, bool) and 1 <= raw <= 3650:
                out["duration_days"] = raw
            else:
                errors["duration_days"] = ["Choose how many days the membership lasts (1 to 3650)."]
        else:
            out["duration_days"] = None
    if creating or "long_description" in data:
        out["long_description"] = details.clean_long_description(data.get("long_description"), errors)
    if creating or "sku" in data:
        out["sku"] = details.clean_sku(data.get("sku"), errors)
    if creating or "min_qty" in data or "max_qty" in data:
        lo, hi = details.clean_quantities(data, errors, product.min_qty if product else 1, product.max_qty if product else None)
        if "min_qty" in data or creating:
            out["min_qty"] = lo
        if "max_qty" in data or creating:
            out["max_qty"] = hi
    if "options" in data:
        image_ids = {str(i.id) for i in product.images.all()} if product else set()
        out["options"] = details.clean_options(data.get("options"), image_ids, errors, previous=product.options if product else None)
    if kind != "physical" :
        # Nothing to ship or count: no stock, no choices, one per order; a free download costs nothing.
        out.update({"stock": None, "options": [], "min_qty": 1, "max_qty": 1})
        if kind == "free_download":
            out["price"] = Decimal("0.00")
    if errors:
        raise validation_error(errors)
    return out


def _product(card, product_id):
    product = Product.objects.filter(card=card, pk=product_id).first()
    if product is None:
        raise ApiError("not_found", "Not found.", 404)
    return product


class ProductsView(APIView):
    def get(self, request, card_id):
        card, _ = card_for_user(request.user, card_id)
        return Response([product_json(p, request) for p in card.products.all()])

    def post(self, request, card_id):
        card, _ = _card_for_write(request, card_id)
        extras.check_allowed(card, "products")
        entitlements.require_extra(card, "products")
        entitlements.require_capacity(card, "products")
        if card.products.count() >= MAX_PRODUCTS_PER_CARD:
            raise validation_error({"products": [f"A card can hold up to {MAX_PRODUCTS_PER_CARD} items. Remove one first."]})
        values = clean_product(request.data, card, creating=True)
        values.pop("image", None)
        if "order" not in values:
            last = card.products.order_by("-order").values_list("order", flat=True).first()
            values["order"] = (last + 1) if last is not None else 0
        product = Product.objects.create(card=card, **values)
        return Response(product_json(product, request), status=201)


class ProductDetailView(APIView):
    def patch(self, request, card_id, product_id):
        card, _ = _card_for_write(request, card_id)
        product = _product(card, product_id)
        values = clean_product(request.data, card, creating=False, product=product)
        remove_image = "image" in values and values.pop("image") is None
        for name, value in values.items():
            setattr(product, name, value)
        if product.kind not in ("digital", "free_download") and product.file:
            private_files.drop_file(product)
        if remove_image:
            cover = product.images.first()
            if cover is not None:
                _delete_image(cover)
                details.renumber(product)
            elif product.image:
                old = product.image.name
                product.image = None
                product.image.storage.delete(old)
        product.save()
        return Response(product_json(product, request))

    def delete(self, request, card_id, product_id):
        card, _ = _card_for_write(request, card_id)
        product = _product(card, product_id)
        names = [i.image.name for i in product.images.all() if i.image]
        if product.image:
            names.append(product.image.name)
        if product.file:
            product.file.storage.delete(product.file.name)
        product.delete()
        for name in set(names):
            default_storage.delete(name)
        return Response(status=204)


def _delete_image(image):
    name = image.image.name if image.image else ""
    image.delete()
    if name:
        default_storage.delete(name)


class ProductImageView(APIView):
    """The cover picture of one item (kept for the first web app): JPG, PNG or WebP, stored as a JPEG no wider or taller than
    1200 px. It replaces the current cover, or becomes the cover when the product has no picture yet."""

    def post(self, request, card_id, product_id):
        card, _ = _card_for_write(request, card_id)
        product = _product(card, product_id)
        content = process_jpeg(request.FILES.get("file"), PRODUCT_IMAGE_PX, f"{card.id.hex[:8]}-p")
        cover = product.images.first()
        if cover is not None:
            old_name = cover.image.name
            cover.image.save(content.name, content, save=True)
            if old_name:
                default_storage.delete(old_name)
        else:
            ProductImage.objects.create(product=product, image=content, order=0)
            details.renumber(product)
        return Response({"image_url": details.cover_url(product, request), "images": details.images_json(product, request)})


class ProductImagesView(APIView):
    """The pictures of one item: up to six, the first one is the cover. POST a file to add one (it goes last)."""

    def get(self, request, card_id, product_id):
        card, _ = card_for_user(request.user, card_id)
        return Response(details.images_json(_product(card, product_id), request))

    def post(self, request, card_id, product_id):
        card, _ = _card_for_write(request, card_id)
        product = _product(card, product_id)
        entitlements.require_extra(card, "products")
        content = process_jpeg(request.FILES.get("file"), PRODUCT_IMAGE_PX, f"{card.id.hex[:8]}-p")
        with transaction.atomic():
            count = product.images.count()
            if count >= details.MAX_IMAGES:
                raise validation_error({"file": ["A product can have up to 6 pictures. Remove one first."]})
            image = ProductImage.objects.create(product=product, image=content, order=count)
        return Response(details.image_json(image, request, cover=count == 0), status=201)


def _apply_order(product, ids):
    for position, image_id in enumerate(ids):
        ProductImage.objects.filter(pk=image_id, product=product).update(order=position)


class ProductImageDetailView(APIView):
    def patch(self, request, card_id, product_id, image_id):
        """{"cover": true} makes this picture the cover (it moves to the front)."""
        card, _ = _card_for_write(request, card_id)
        product = _product(card, product_id)
        image = product.images.filter(pk=image_id).first()
        if image is None:
            raise ApiError("not_found", "Not found.", 404)
        data = request.data if isinstance(request.data, dict) else {}
        if data.get("cover") is True:
            ids = [str(image.id)] + [str(i.id) for i in product.images.all() if i.id != image.id]
            _apply_order(product, ids)
        else:
            raise validation_error({"cover": ["Send true to make this picture the cover."]})
        return Response(details.images_json(product, request))

    def delete(self, request, card_id, product_id, image_id):
        card, _ = _card_for_write(request, card_id)
        product = _product(card, product_id)
        image = product.images.filter(pk=image_id).first()
        if image is None:
            raise ApiError("not_found", "Not found.", 404)
        _delete_image(image)
        details.renumber(product)
        changed = False  # an option value that pointed at this picture no longer does
        for group in product.options or []:
            for value in group["values"]:
                if value.get("image_id") == str(image_id):
                    value["image_id"] = None
                    changed = True
        if changed:
            product.save(update_fields=["options", "updated_at"])
        return Response(details.images_json(product, request))


class ProductImagesReorderView(APIView):
    """`ids` lists every picture of the item once, first to last (the first is the cover)."""

    def post(self, request, card_id, product_id):
        card, _ = _card_for_write(request, card_id)
        product = _product(card, product_id)
        data = request.data if isinstance(request.data, dict) else {}
        ids = data.get("ids")
        mine = {str(i.id) for i in product.images.all()}
        if not isinstance(ids, list) or len(ids) != len(set(map(str, ids))) or set(map(str, ids)) != mine:
            raise validation_error({"ids": ["List every picture once, in the order you want."]})
        with transaction.atomic():
            _apply_order(product, [str(i) for i in ids])
        return Response(details.images_json(product, request))


# ---------------------------------------------------------------- booking settings
class StoreSettingsView(APIView):
    """The shop's delivery fee, least order, pickup-only switch, checkout note and closed switch."""

    def get(self, request, card_id):
        from orders import store

        card, _ = card_for_user(request.user, card_id)
        return Response(store.settings_json(store.settings_of(card)))

    def put(self, request, card_id):
        from orders import store

        card, _ = _card_for_write(request, card_id)
        extras.check_allowed(card, "products")
        entitlements.require_extra(card, "products")
        row = store.settings_of(card)
        values = store.clean_settings(request.data, row)
        row, _ = StoreSettings.objects.update_or_create(card=card, defaults=values)
        return Response(store.settings_json(row))


# ---------------------------------------------------------------- restaurant tables, table requests and the kitchen board
def _restaurant_card(request, card_id, write=False):
    """The card for a table or kitchen call. Writes need the rich-card rules like the products do; both need the card's shop to be a restaurant."""
    from orders import store, venue

    card, member = _card_for_write(request, card_id) if write else card_for_user(request.user, card_id)
    if write:
        extras.check_allowed(card, "products")
        entitlements.require_extra(card, "products")
    row = store.settings_of(card)
    if not venue.is_restaurant(row):
        raise ApiError("not_restaurant", "Switch on restaurant mode in the shop settings first.", 409)
    return card, row


def _table_names(card, exclude=None):
    qs = card.tables.all()
    if exclude is not None:
        qs = qs.exclude(pk=exclude.pk)
    return {n.lower() for n in qs.values_list("name", flat=True)}


class TablesView(APIView):
    """The tables of a restaurant card. POST {name} adds one; POST {count, prefix?, start?} adds up to 100 numbered tables at once."""

    def get(self, request, card_id):
        from orders import venue

        card, _ = card_for_user(request.user, card_id)
        return Response([venue.table_json(t) for t in card.tables.all()])

    def post(self, request, card_id):
        from orders import venue

        card, _ = _restaurant_card(request, card_id, write=True)
        data = request.data if isinstance(request.data, dict) else {}
        errors = {}
        if "count" in data:
            count = data["count"]
            if not isinstance(count, int) or isinstance(count, bool) or not 1 <= count <= 100:
                raise validation_error({"count": ["Add between 1 and 100 tables at once."]})
            prefix = data.get("prefix", "T")
            start = data.get("start", 1)
            if not isinstance(prefix, str) or len(prefix) > 12:
                raise validation_error({"prefix": ["Use up to 12 characters."]})
            if not isinstance(start, int) or isinstance(start, bool) or not 0 <= start <= 9999:
                raise validation_error({"start": ["Enter a number from 0 to 9999."]})
            names = [venue.clean_table_name(f"{prefix.lstrip()}{start + i}", errors, "prefix") for i in range(count)]
        else:
            names = [venue.clean_table_name(data.get("name"), errors)]
        if errors:
            raise validation_error(errors)
        taken = _table_names(card)
        if any(n.lower() in taken for n in names) or len({n.lower() for n in names}) != len(names):
            raise validation_error({"name": ["A table with this name already exists."]})
        if card.tables.count() + len(names) > MAX_TABLES_PER_CARD:
            raise validation_error({"name": ["A card can have up to 200 tables."]})
        last = card.tables.order_by("-order").values_list("order", flat=True).first()
        base = (last + 1) if last is not None else 0
        with transaction.atomic():
            rows = [Table.objects.create(card=card, name=n, order=base + i) for i, n in enumerate(names)]
        return Response([venue.table_json(t) for t in rows], status=201)


class TableDetailView(APIView):
    def _table(self, card, table_id):
        table = Table.objects.filter(card=card, pk=table_id).first()
        if table is None:
            raise ApiError("not_found", "Not found.", 404)
        return table

    def patch(self, request, card_id, table_id):
        from orders import venue

        card, _ = _restaurant_card(request, card_id, write=True)
        table = self._table(card, table_id)
        data = request.data if isinstance(request.data, dict) else {}
        errors = {}
        if "name" in data:
            name = venue.clean_table_name(data["name"], errors)
            if name and name.lower() in _table_names(card, exclude=table):
                errors["name"] = ["A table with this name already exists."]
            if not errors:
                table.name = name
        if "active" in data:
            if isinstance(data["active"], bool):
                table.active = data["active"]
            else:
                errors["active"] = ["Must be true or false."]
        if "order" in data:
            if isinstance(data["order"], int) and not isinstance(data["order"], bool) and 0 <= data["order"] <= 9999:
                table.order = data["order"]
            else:
                errors["order"] = ["Must be a number."]
        if errors:
            raise validation_error(errors)
        table.save()
        return Response(venue.table_json(table))

    def delete(self, request, card_id, table_id):
        card, _ = _restaurant_card(request, card_id, write=True)
        self._table(card, table_id).delete()  # its orders keep the table's name
        return Response(status=204)


class TableRequestsView(APIView):
    """The open requests of the card's tables (call the waiter, the bill)."""

    def get(self, request, card_id):
        from orders import venue

        card, _ = card_for_user(request.user, card_id)
        return Response([venue.request_json(r) for r in card.table_requests.filter(status="open")])


class TableRequestDetailView(APIView):
    def patch(self, request, card_id, request_id):
        from django.utils import timezone

        from orders import venue

        card, _ = card_for_user(request.user, card_id)
        req = TableRequest.objects.filter(card=card, pk=request_id).first()
        if req is None:
            raise ApiError("not_found", "Not found.", 404)
        data = request.data if isinstance(request.data, dict) else {}
        if data.get("status") != "done":
            raise validation_error({"status": ["Send status done."]})
        if req.status != "done":
            req.status, req.handled_at = "done", timezone.now()
            req.save(update_fields=["status", "handled_at"])
        return Response(venue.request_json(req))


class KitchenView(APIView):
    """Today's orders of a restaurant card (the card's own day) and the open table requests. Opening it tells the shop a kitchen screen is
    watching, so dine-in orders stop e-mailing the owner for the next ten minutes."""

    def get(self, request, card_id):
        from django.utils import timezone

        from orders import services as order_services, venue
        from orders.models import Order

        card, row = _restaurant_card(request, card_id)
        StoreSettings.objects.filter(pk=row.pk).update(kitchen_seen_at=timezone.now())
        orders = (
            Order.objects.filter(card=card, created_at__gte=venue.day_start(card)).prefetch_related("download_grants__product")
            .order_by("created_at", "id")
        )
        return Response({
            "orders": [order_services.order_json(o) for o in orders],
            "requests": [venue.request_json(r) for r in card.table_requests.filter(status="open")],
            "prep_time_minutes": row.prep_time_minutes, "call_waiter_enabled": bool(row.call_waiter_enabled),
        })


class DiscountCodesView(APIView):
    """The card's discount codes: list them (with how often each was used) and create one."""

    def get(self, request, card_id):
        from orders import discounts

        card, _ = card_for_user(request.user, card_id)
        return Response([discounts.code_json(r) for r in card.discount_codes.all()])

    def post(self, request, card_id):
        from orders import discounts

        card, _ = _card_for_write(request, card_id)
        extras.check_allowed(card, "products")
        entitlements.require_extra(card, "products")
        if card.discount_codes.count() >= discounts.MAX_CODES_PER_CARD:
            raise validation_error({"code": ["A card can hold up to 50 discount codes. Delete one first."]})
        values = discounts.clean_code_input(request.data, card)
        return Response(discounts.code_json(card.discount_codes.create(**values)), status=201)


class DiscountCodeDetailView(APIView):
    def patch(self, request, card_id, code_id):
        from orders import discounts

        card, _ = _card_for_write(request, card_id)
        row = card.discount_codes.filter(pk=code_id).first()
        if row is None:
            raise ApiError("not_found", "Not found.", 404)
        for name, value in discounts.clean_code_input(request.data, card, current=row).items():
            setattr(row, name, value)
        row.save()
        return Response(discounts.code_json(row))

    def delete(self, request, card_id, code_id):
        card, _ = _card_for_write(request, card_id)
        deleted, _ = card.discount_codes.filter(pk=code_id).delete()
        if not deleted:
            raise ApiError("not_found", "Not found.", 404)
        return Response(status=204)


class BookingSettingsView(APIView):
    def get(self, request, card_id):
        card, _ = card_for_user(request.user, card_id)
        row = BookingSettings.objects.filter(card=card).first()
        return Response(booking_slots.settings_json(row))

    def put(self, request, card_id):
        card, _ = _card_for_write(request, card_id, store=False)
        extras.check_allowed(card, "booking")
        entitlements.require_extra(card, "booking")
        try:
            values = booking_slots.clean_settings(request.data)
        except DRFValidationError as exc:
            detail = exc.detail if isinstance(exc.detail, dict) else {"non_field_errors": exc.detail}
            raise validation_error({k: [str(m) for m in v] for k, v in detail.items()})
        row, _ = BookingSettings.objects.update_or_create(card=card, defaults=values)
        return Response(booking_slots.settings_json(row))


class ProductFileView(APIView):
    """The one file of a digital product or free download (multipart field "file", up to 25 MB; PDF, ZIP, EPUB, MP3, MP4, PNG, JPG,
    DOCX, XLSX, PPTX, TXT). It goes to the private folder and is never reachable by a public address."""

    parser_classes = [MultiPartParser]

    def post(self, request, card_id, product_id):
        card, _ = _card_for_write(request, card_id)
        product = _product(card, product_id)
        if product.kind not in ("digital", "free_download"):
            raise validation_error({"file": ["Set the item to a digital product or a free download first."]})
        private_files.replace_file(product, request.FILES.get("file"))
        return Response(product_json(product, request))

    def delete(self, request, card_id, product_id):
        card, _ = _card_for_write(request, card_id)
        product = _product(card, product_id)
        if product.file:
            private_files.drop_file(product)
        return Response(product_json(product, request))
