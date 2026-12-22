"""The product details popup: pictures, options (colour, size, text), the allowed quantity and what the visitor sees.

Options are a list of groups: {name, type: colour|size|text, values: [{id, label, hex (colour only), price_delta (zero or more),
stock (empty = unlimited), image_id (one of the product's own pictures)}]}. A buyer chooses one value of every group; the unit price
is the product price plus the price_delta of each chosen value; the stock of a chosen value that has its own stock goes down,
else the stock of the product does (orders/services.py).
"""
import re
import uuid
from decimal import Decimal, InvalidOperation

from rest_framework.exceptions import ValidationError as DRFValidationError

from ilaf.errors import validation_error
from ilaf.utils import clean_line, clean_multiline, file_url

MAX_IMAGES = 6
MAX_GROUPS = 3
MAX_VALUES = 12
MAX_LONG_DESCRIPTION = 2000
MAX_QTY_LIMIT = 999
OPTION_TYPES = ("colour", "size", "text")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
MAX_DELTA = Decimal("99999999.99")


def money(value):
    return f"{Decimal(value).quantize(Decimal('0.01'))}"


def _delta(raw):
    if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
        return None
    try:
        value = Decimal(str(raw).strip()).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        return None
    return value if 0 <= value <= MAX_DELTA else None


def _line(raw, limit, errors, key):
    if not isinstance(raw, str):
        errors[key] = ["Must be text."]
        return ""
    try:
        return clean_line(raw, limit)
    except DRFValidationError as exc:
        errors[key] = [str(m) for m in exc.detail]
        return ""


def clean_long_description(raw, errors):
    if raw is None:
        return ""
    if not isinstance(raw, str):
        errors["long_description"] = ["Must be text."]
        return ""
    try:
        return clean_multiline(raw, MAX_LONG_DESCRIPTION)
    except DRFValidationError as exc:
        errors["long_description"] = [str(m) for m in exc.detail]
        return ""


def clean_options(raw, image_ids, errors, previous=None):
    """Check and normalise the option groups. `image_ids` are the product's own picture ids (the only valid image_id values).
    Values keep their id from `previous` when the label is unchanged, else get a new one. Returns the list (empty on error)."""
    if raw is None:
        return []
    if not isinstance(raw, list):
        errors["options"] = ["Options must be a list of groups."]
        return []
    if len(raw) > MAX_GROUPS:
        errors["options"] = ["A product can have up to 3 option groups."]
        return []
    old_ids = {}
    for g in previous or []:
        for v in g.get("values", []):
            old_ids[(str(g.get("name", "")).lower(), str(v.get("label", "")).lower())] = v.get("id")
    out, names = [], set()
    for gi, group in enumerate(raw):
        prefix = f"options.{gi}"
        if not isinstance(group, dict):
            errors[prefix] = ["Each option group needs a name, a type and values."]
            continue
        name = _line(group.get("name", ""), 30, errors, f"{prefix}.name")
        if not name and f"{prefix}.name" not in errors:
            errors[f"{prefix}.name"] = ["Give the option a name such as Colour or Size."]
        kind = group.get("type")
        if kind not in OPTION_TYPES:
            errors[f"{prefix}.type"] = ["Choose colour, size or text."]
        if name and name.lower() in names:
            errors[f"{prefix}.name"] = ["Two options have the same name."]
        names.add(name.lower())
        values_raw = group.get("values")
        if not isinstance(values_raw, list) or not values_raw:
            errors[f"{prefix}.values"] = ["Add at least one value."]
            continue
        if len(values_raw) > MAX_VALUES:
            errors[f"{prefix}.values"] = ["An option can have up to 12 values."]
            continue
        values, labels = [], set()
        for vi, value in enumerate(values_raw):
            vp = f"{prefix}.values.{vi}"
            if not isinstance(value, dict):
                errors[vp] = ["Each value needs a label."]
                continue
            label = _line(value.get("label", ""), 40, errors, f"{vp}.label")
            if not label and f"{vp}.label" not in errors:
                errors[f"{vp}.label"] = ["Give the value a label."]
            if label and label.lower() in labels:
                errors[f"{vp}.label"] = ["Two values have the same label."]
            labels.add(label.lower())
            hex_value = value.get("hex")
            if kind == "colour":
                if not isinstance(hex_value, str) or not HEX_RE.match(hex_value):
                    errors[f"{vp}.hex"] = ["Choose a colour such as #1F6FEB."]
                    hex_value = None
                else:
                    hex_value = hex_value.upper()
            elif hex_value not in (None, ""):
                errors[f"{vp}.hex"] = ["Only a colour option has a colour."]
                hex_value = None
            else:
                hex_value = None
            delta = _delta(value.get("price_delta", 0))
            if delta is None:
                errors[f"{vp}.price_delta"] = ["Enter a price change of zero or more."]
                delta = Decimal("0.00")
            stock = value.get("stock")
            if stock is not None and not (isinstance(stock, int) and not isinstance(stock, bool) and 0 <= stock <= 1_000_000):
                errors[f"{vp}.stock"] = ["Stock must be empty (unlimited) or a whole number."]
                stock = None
            image_id = value.get("image_id")
            if image_id in ("", None):
                image_id = None
            else:
                image_id = str(image_id)
                if image_id not in image_ids:
                    errors[f"{vp}.image_id"] = ["Choose one of this product's pictures."]
                    image_id = None
            vid = value.get("id") if isinstance(value.get("id"), str) else None
            vid = vid or old_ids.get((name.lower(), label.lower())) or uuid.uuid4().hex
            values.append({"id": vid, "label": label, "hex": hex_value, "price_delta": money(delta), "stock": stock, "image_id": image_id})
        out.append({"name": name, "type": kind, "values": values})
    return [] if errors else out


def clean_quantities(data, errors, current_min=1, current_max=None):
    """min_qty and max_qty of a product body: (min, max). Only keys present in `data` change."""
    lo, hi = current_min, current_max
    if "min_qty" in data:
        raw = data["min_qty"]
        if isinstance(raw, int) and not isinstance(raw, bool) and 1 <= raw <= MAX_QTY_LIMIT:
            lo = raw
        else:
            errors["min_qty"] = ["Use a whole number from 1 to 999."]
    if "max_qty" in data:
        raw = data["max_qty"]
        if raw is None:
            hi = None
        elif isinstance(raw, int) and not isinstance(raw, bool) and 1 <= raw <= MAX_QTY_LIMIT:
            hi = raw
        else:
            errors["max_qty"] = ["Leave it empty or use a whole number from 1 to 999."]
    if not errors and hi is not None and hi < lo:
        errors["max_qty"] = ["The most per order cannot be below the least."]
    return lo, hi


def clean_sku(raw, errors):
    if raw is None:
        return ""
    if not isinstance(raw, str):
        errors["sku"] = ["Must be text."]
        return ""
    try:
        return clean_line(raw, 40)
    except DRFValidationError as exc:
        errors["sku"] = [str(m) for m in exc.detail]
        return ""


# ---------------------------------------------------------------- pictures
def ordered_images(product):
    return list(product.images.all())


def image_json(image, request, cover=False):
    return {"id": str(image.id), "url": file_url(request, image.image), "order": image.order, "is_cover": cover}


def images_json(product, request):
    return [image_json(img, request, cover=i == 0) for i, img in enumerate(ordered_images(product))]


def cover_url(product, request):
    images = ordered_images(product)
    if images:
        return file_url(request, images[0].image)
    return file_url(request, product.image)


def renumber(product):
    """Close gaps in the picture order (0, 1, 2 ...)."""
    for index, img in enumerate(ordered_images(product)):
        if img.order != index:
            img.order = index
            img.save(update_fields=["order"])


# ---------------------------------------------------------------- stock and availability
def value_sold_out(value):
    return value.get("stock") is not None and value["stock"] <= 0


def group_sold_out(group):
    return all(value_sold_out(v) for v in group["values"])


def has_value_stock(product):
    return any(v.get("stock") is not None for g in product.options or [] for v in g["values"])


def sold_out(product):
    """True when nobody can order the product: its own stock is used up and no option value has stock of its own, or a whole
    option group is used up."""
    options = product.options or []
    if any(group_sold_out(g) for g in options):
        return True
    if product.stock is not None and product.stock <= 0 and not has_value_stock(product):
        return True
    return False


def public_options(product, request=None):
    """The options a visitor sees: no stock numbers, only whether a value is sold out."""
    out = []
    for g in product.options or []:
        out.append({
            "name": g["name"], "type": g["type"],
            "values": [
                {"id": v["id"], "label": v["label"], "hex": v.get("hex"), "price_delta": v["price_delta"], "image_id": v.get("image_id"),
                 "sold_out": value_sold_out(v)}
                for v in g["values"]
            ],
        })
    return out


def effective_max_qty(product):
    """The most one order line may hold: max_qty, or the stock when the product has no option stock, or no limit (None)."""
    limits = []
    if product.max_qty:
        limits.append(product.max_qty)
    if product.stock is not None and not has_value_stock(product):
        limits.append(product.stock)
    return min(limits) if limits else None


LOW_STOCK = 5


def stock_left(product):
    """How many are left when that is a small number (1 to 5) and the product's own stock is what limits it; else None."""
    if product.stock is None or has_value_stock(product) or not 0 < product.stock <= LOW_STOCK:
        return None
    return product.stock


def public_product_json(product, request):
    """One product as a visitor sees it (the public card page, the products list and the details popup): the pictures, the long
    description, the options (no stock numbers, only sold out), the allowed quantity and whether it can be ordered at all."""
    images = images_json(product, request)
    return {
        "id": str(product.id), "section_id": str(product.section_id) if product.section_id else None,
        "title": product.title, "description": product.description, "price": money(product.price),
        "currency": product.currency, "image_url": cover_url(product, request),
        "images": [{"id": i["id"], "url": i["url"], "is_cover": i["is_cover"]} for i in images],
        "long_description": product.long_description, "options": public_options(product),
        "min_qty": product.min_qty, "max_qty": effective_max_qty(product), "sku": product.sku,
        "badge": product.badge, "category": product.category, "tags": list(product.tags or []), "meta": product.meta or {}, "order": product.order,
        "sold_out": sold_out(product), "stock_left": stock_left(product),
        "kind": product.kind, "duration_days": product.duration_days,
        "file_name": product.file_name if product.kind in ("digital", "free_download") else "",
        "file_size": product.file_size if product.kind in ("digital", "free_download") else 0,
    }
