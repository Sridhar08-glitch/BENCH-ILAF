"""Starter kits: the sample content of a page style, read from kits.json and the sample photos in assets/.

A kit is {"top", "name", "title", "company", "address", "bio", "cover", "photo", "items", "products", "gallery"}. Pictures are
named by a token (the file name without .jpg in assets/). Every kit is checked against the app's own limits when the file is
read: a kit that breaks one is left out (and listed by kit_errors()) so one bad kit never takes the others down.

The folder is settings.STARTER_DIR (the cards/starter package by default; tests point it at a temporary folder).
"""
import json
import logging
import re
from decimal import Decimal, InvalidOperation
from pathlib import Path

from django.conf import settings
from rest_framework.exceptions import ValidationError

from ilaf.design import TOP_COUNT
from ilaf.items import DOWNLOAD_KIND, KINDS, MAX_LABEL, validate_value
from ilaf.utils import absolute_url, clean_line, clean_multiline

from ..sections import MAX_GALLERY_IMAGES

log = logging.getLogger(__name__)

TOKEN_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
PARTS = ("cover", "photo", "text", "links", "products", "gallery")
KIT_KEYS = {"top", "name", "title", "company", "address", "bio", "cover", "photo", "items", "products", "gallery"}
ITEM_KEYS = {"kind", "value", "label"}
PRODUCT_KEYS = {"title", "description", "price", "currency", "badge", "image"}
MAX_BIO = 300
MAX_KIT_ITEMS = 12
MAX_KIT_PRODUCTS = 6
MAX_PRICE = Decimal("99999999.99")
JPEG_MAGIC = bytes.fromhex("ffd8ff")
ASSET_URL = "/api/v1/public/starter/{token}.jpg"


class KitError(ValueError):
    """A kit that breaks a rule, with a plain reason."""


def starter_dir():
    return Path(getattr(settings, "STARTER_DIR"))


def assets_dir():
    return starter_dir() / "assets"


# ---------------------------------------------------------------- the assets
def asset_path(token):
    """The sample photo for a token, or None when the token is not well formed or there is no such file. A token can never
    leave the assets folder: it is a lower-case word with dashes and the path is built from the folder, never from the input."""
    if not isinstance(token, str) or len(token) > 80 or not TOKEN_RE.match(token):
        return None
    path = assets_dir() / f"{token}.jpg"
    return path if path.is_file() else None


def read_asset(token):
    path = asset_path(token)
    if path is None:
        raise KitError(f"There is no sample photo '{token}'.")
    return path.read_bytes()


def asset_url(request, token):
    return absolute_url(request, ASSET_URL.format(token=token))


# ---------------------------------------------------------------- checking one kit
def _text(raw, key, limit, multiline=False, required=False):
    if raw is None:
        raw = ""
    if not isinstance(raw, str):
        raise KitError(f"{key} must be text.")
    try:
        value = clean_multiline(raw, limit) if multiline else clean_line(raw, limit)
    except ValidationError as exc:
        raise KitError(f"{key}: {' '.join(str(m) for m in exc.detail)}")
    if required and not value:
        raise KitError(f"{key} is required.")
    return value


def _token(raw, key):
    if raw is None or raw == "":
        return None
    if not isinstance(raw, str) or not TOKEN_RE.match(raw):
        raise KitError(f"{key}: '{raw}' is not a photo token.")
    path = asset_path(raw)
    if path is None:
        raise KitError(f"{key}: there is no sample photo '{raw}'.")
    with path.open("rb") as handle:
        if handle.read(3) != JPEG_MAGIC:
            raise KitError(f"{key}: '{raw}' is not a JPEG file.")
    return raw


def _unknown(raw, allowed, where):
    extra = sorted(set(raw) - allowed)
    if extra:
        raise KitError(f"{where}: unknown keys {', '.join(extra)}.")


def _item(raw, index):
    where = f"items.{index}"
    if not isinstance(raw, dict):
        raise KitError(f"{where} must be an object.")
    _unknown(raw, ITEM_KEYS, where)
    kind = raw.get("kind")
    if kind not in KINDS or kind == DOWNLOAD_KIND:
        raise KitError(f"{where}.kind: '{kind}' is not a button kind a kit may use.")
    value = raw.get("value")
    if not isinstance(value, str) or not value.strip():
        raise KitError(f"{where}.value is required.")
    try:
        value = validate_value(kind, value)
    except ValidationError as exc:
        raise KitError(f"{where}.value: {' '.join(str(m) for m in exc.detail)}")
    return {"kind": kind, "value": value, "label": _text(raw.get("label"), f"{where}.label", MAX_LABEL)}


def _product(raw, index):
    where = f"products.{index}"
    if not isinstance(raw, dict):
        raise KitError(f"{where} must be an object.")
    _unknown(raw, PRODUCT_KEYS, where)
    price_raw = raw.get("price", 0)
    price = None
    if not isinstance(price_raw, bool) and isinstance(price_raw, (int, float, str)):
        try:
            price = Decimal(str(price_raw).strip()).quantize(Decimal("0.01"))
        except (InvalidOperation, ValueError):
            price = None
    if price is None or price < 0 or price > MAX_PRICE:
        raise KitError(f"{where}.price must be zero or more.")
    currency = raw.get("currency") or "USD"
    if not isinstance(currency, str) or len(currency.strip()) != 3 or not currency.strip().isalpha():
        raise KitError(f"{where}.currency must be a three-letter code.")
    return {
        "title": _text(raw.get("title"), f"{where}.title", 80, required=True),
        "description": _text(raw.get("description"), f"{where}.description", 300, multiline=True),
        "price": str(price), "currency": currency.strip().upper(),
        "badge": _text(raw.get("badge"), f"{where}.badge", 20),
        "image": _token(raw.get("image"), f"{where}.image"),
    }


def validate_kit(key, raw, business=False):
    """The checked, tidied kit for `key` (the number in kits.json, or the word in business_kits.json), or KitError."""
    if not isinstance(raw, dict):
        raise KitError("A kit must be an object.")
    _unknown(raw, KIT_KEYS - {"top"} if business else KIT_KEYS, "kit")
    if business:
        if not TOKEN_RE.match(str(key)):
            raise KitError(f"'{key}' is not a good kit name.")
        top = 0
    else:
        top = raw.get("top")
        if isinstance(top, bool) or not isinstance(top, int) or not 1 <= top <= TOP_COUNT:
            raise KitError(f"top must be a page style number from 1 to {TOP_COUNT}.")
        if str(top) != str(key):
            raise KitError(f"top {top} does not match its key {key}.")
    items = raw.get("items") or []
    products = raw.get("products") or []
    gallery = raw.get("gallery") or []
    for name, value, limit in (("items", items, MAX_KIT_ITEMS), ("products", products, MAX_KIT_PRODUCTS), ("gallery", gallery, MAX_GALLERY_IMAGES)):
        if not isinstance(value, list) or len(value) > limit:
            raise KitError(f"{name} must be a list of at most {limit}.")
    return {
        "top": top,
        "key": str(key) if business else None,
        "name": _text(raw.get("name"), "name", 120, required=True),
        "title": _text(raw.get("title"), "title", 120),
        "company": _text(raw.get("company"), "company", 120),
        "address": _text(raw.get("address"), "address", 300, multiline=True),
        "bio": _text(raw.get("bio"), "bio", MAX_BIO, multiline=True),
        "cover": _token(raw.get("cover"), "cover"),
        "photo": _token(raw.get("photo"), "photo"),
        "items": [_item(item, i) for i, item in enumerate(items)],
        "products": [_product(p, i) for i, p in enumerate(products)],
        "gallery": [_token(t, f"gallery.{i}") or _fail(f"gallery.{i} must be a photo token.") for i, t in enumerate(gallery)],
    }


def _fail(message):
    raise KitError(message)


# ---------------------------------------------------------------- reading kits.json
_CACHE = {}


def clear_cache():
    _CACHE.clear()


def _stamp():
    folder = starter_dir()
    parts = [str(folder)]
    for path in (folder / "kits.json", folder / "business_kits.json", folder / "assets"):
        try:
            parts.append(str(path.stat().st_mtime_ns))
        except OSError:
            parts.append("-")
    return tuple(parts)


def _read():
    """(kits by top number, [error text]) read from the folder. Never raises."""
    path = starter_dir() / "kits.json"
    if not path.is_file():
        return {}, []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return {}, [f"kits.json cannot be read: {exc}"]
    if not isinstance(data, dict):
        return {}, ["kits.json must be an object keyed by the page style number."]
    kits, errors = {}, []
    for key, raw in data.items():
        try:
            kit = validate_kit(key, raw)
        except KitError as exc:
            errors.append(f"kit {key}: {exc}")
            continue
        kits[kit["top"]] = kit
    for text in errors:
        log.warning("starter: %s", text)
    return kits, errors


def _read_business():
    """({key: kit}, [error text]) of the home-business kits in business_kits.json. Never raises."""
    path = starter_dir() / "business_kits.json"
    if not path.is_file():
        return {}, []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return {}, [f"business_kits.json cannot be read: {exc}"]
    if not isinstance(data, dict):
        return {}, ["business_kits.json must be an object keyed by the kit name."]
    kits, errors = {}, []
    for key, raw in data.items():
        try:
            kits[key] = validate_kit(key, raw, business=True)
        except KitError as exc:
            errors.append(f"business kit {key}: {exc}")
    for text in errors:
        log.warning("starter: %s", text)
    return kits, errors


def _loaded():
    stamp = _stamp()
    if _CACHE.get("stamp") != stamp:
        kits, errors = _read()
        business, business_errors = _read_business()
        _CACHE.clear()
        _CACHE.update(stamp=stamp, kits=kits, errors=errors + business_errors, business=business)
    return _CACHE


def all_kits():
    """{top: kit} of every valid kit."""
    return _loaded()["kits"]


def get_kit(top):
    return all_kits().get(top)


def all_business():
    """{key: kit} of every valid home-business kit."""
    return _loaded()["business"]


def get_business(key):
    return all_business().get(key) if isinstance(key, str) else None


def kit_errors():
    """The reasons kits were left out (an empty list when every kit in the file is good)."""
    return list(_loaded()["errors"])


# ---------------------------------------------------------------- what the API sends
def has_json(kit):
    return {
        "cover": bool(kit["cover"]), "photo": bool(kit["photo"]), "links": len(kit["items"]),
        "products": len(kit["products"]), "gallery": len(kit["gallery"]),
    }


def summary_json(kit):
    return {"top": kit["top"], "name": kit["name"], "title": kit["title"], "has": has_json(kit)}


def list_json():
    return {"kits": [summary_json(kit) for _, kit in sorted(all_kits().items())]}


def business_list_json(request):
    return {"kits": [dict(summary_json(kit), key=key, cover_url=asset_url(request, kit["cover"]) if kit["cover"] else None) for key, kit in all_business().items()]}


def detail_json(kit, request):
    def url(token):
        return asset_url(request, token) if token else None

    return {
        "top": kit["top"], "key": kit.get("key"), "name": kit["name"], "title": kit["title"], "company": kit["company"], "address": kit["address"],
        "bio": kit["bio"], "cover_url": url(kit["cover"]), "photo_url": url(kit["photo"]),
        "links": [dict(i) for i in kit["items"]],
        "products": [
            {"title": p["title"], "description": p["description"], "price": p["price"], "currency": p["currency"],
             "badge": p["badge"], "image_url": url(p["image"])}
            for p in kit["products"]
        ],
        "gallery_urls": [url(t) for t in kit["gallery"]],
    }
