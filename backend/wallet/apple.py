"""An Apple Wallet pass (.pkpass) for a published card.

A .pkpass is a zip with pass.json, the pictures, manifest.json (SHA-1 of every other file) and `signature`, a detached
PKCS#7 (CMS) signature of the manifest made with the pass certificate from the Apple Developer account.

The signature is built here with the standard library and ilaf.rsa (no native crypto package), the same way the Google
link is signed. A password-protected key is opened with the `openssl` program when the server has it.
"""
import base64
import hashlib
import io
import json
import os
import subprocess
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from django.conf import settings
from PIL import Image, ImageDraw, ImageFont

from cards.services import public_url
from ilaf import rsa
from ilaf.branding import contrast_ratio
from ilaf.errors import ApiError

from .passes import card_background

OID_DATA = "1.2.840.113549.1.7.1"
OID_SIGNED_DATA = "1.2.840.113549.1.7.2"
OID_CONTENT_TYPE = "1.2.840.113549.1.9.3"
OID_MESSAGE_DIGEST = "1.2.840.113549.1.9.4"
OID_SIGNING_TIME = "1.2.840.113549.1.9.5"
OID_SHA256 = "2.16.840.1.101.3.4.2.1"
OID_RSA = "1.2.840.113549.1.1.1"

_cache = {}


def not_configured(message="Apple Wallet passes are not set up on this server."):
    return ApiError("wallet_not_configured", message, 404)


# ---------------------------------------------------------------- DER writing

def _len(n):
    if n < 0x80:
        return bytes([n])
    raw = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(raw)]) + raw


def tlv(tag, content):
    return bytes([tag]) + _len(len(content)) + content


def seq(*parts):
    return tlv(0x30, b"".join(parts))


def set_of(parts):
    return tlv(0x31, b"".join(sorted(parts)))  # DER: the members of a SET OF are sorted by encoding


def oid(dotted):
    nums = [int(x) for x in dotted.split(".")]
    out = bytearray([nums[0] * 40 + nums[1]])
    for n in nums[2:]:
        chunk = [n & 0x7F]
        n >>= 7
        while n:
            chunk.append(0x80 | (n & 0x7F))
            n >>= 7
        out.extend(reversed(chunk))
    return tlv(0x06, bytes(out))


NULL = b"\x05\x00"


def der_int(value):
    raw = value.to_bytes(max(1, (value.bit_length() + 8) // 8), "big")
    return tlv(0x02, raw)


# ---------------------------------------------------------------- certificates

def _pem_to_der(data, label=None):
    """DER bytes of the first certificate in a PEM text; DER input is returned as it is."""
    if isinstance(data, bytes) and not data.lstrip().startswith(b"-----"):
        return data
    text = data.decode("utf-8", "replace") if isinstance(data, bytes) else data
    lines, inside = [], False
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("-----BEGIN") and (label is None or label in line):
            inside = True
        elif line.startswith("-----END") and inside:
            break
        elif inside:
            lines.append(line)
    if not lines:
        raise rsa.RsaError("No certificate found.")
    return base64.b64decode("".join(lines))


def cert_issuer_and_serial(der):
    """(issuer Name DER, serial INTEGER DER) of a certificate: what a CMS signer is identified by."""
    tag, vs, ve = rsa._read_tlv(der, 0)
    if tag != 0x30:
        raise rsa.RsaError("The certificate is not valid.")
    tag, tvs, tve = rsa._read_tlv(der, vs)  # tbsCertificate
    spans, pos = [], tvs
    while pos < tve:
        item_tag, _, item_end = rsa._read_tlv(der, pos)
        spans.append((item_tag, pos, item_end))
        pos = item_end
    if spans and spans[0][0] == 0xA0:  # explicit version
        spans = spans[1:]
    serial, issuer = spans[0], spans[2]
    return der[issuer[1]:issuer[2]], der[serial[1]:serial[2]]


def cms_signature(content, signer_der, extra_ders, key, now=None):
    """A detached PKCS#7 SignedData (DER) over `content`, signed RSA / SHA-256, with the given certificates enclosed."""
    issuer, serial = cert_issuer_and_serial(signer_der)
    stamp = (now or datetime.now(timezone.utc)).strftime("%y%m%d%H%M%SZ").encode("ascii")
    attrs = [
        seq(oid(OID_CONTENT_TYPE), set_of([oid(OID_DATA)])),
        seq(oid(OID_SIGNING_TIME), set_of([tlv(0x17, stamp)])),
        seq(oid(OID_MESSAGE_DIGEST), set_of([tlv(0x04, hashlib.sha256(content).digest())])),
    ]
    attrs_set = set_of(attrs)
    signature = rsa.sign(attrs_set, key)  # signed over the SET OF encoding (tag 0x31), sent as [0] IMPLICIT
    signer_info = seq(
        der_int(1),
        seq(issuer, serial),
        seq(oid(OID_SHA256), NULL),
        tlv(0xA0, _set_body(attrs_set)),
        seq(oid(OID_RSA), NULL),
        tlv(0x04, signature),
    )
    certs = b"".join([signer_der, *extra_ders])
    signed_data = seq(
        der_int(1),
        tlv(0x31, seq(oid(OID_SHA256), NULL)),
        seq(oid(OID_DATA)),
        tlv(0xA0, certs),
        tlv(0x31, signer_info),
    )
    return seq(oid(OID_SIGNED_DATA), tlv(0xA0, signed_data))


def _set_body(encoded):
    """The content bytes of a DER element (what follows its tag and length)."""
    _, start, end = rsa._read_tlv(encoded, 0)
    return encoded[start:end]


# ---------------------------------------------------------------- configuration

def _read(path):
    try:
        return Path(path).read_bytes()
    except OSError:
        return b""


def _decrypt_key(pem, password):
    """An unencrypted key from a password-protected PEM, using the `openssl` program."""
    env = dict(os.environ, BENCH_PASS_KEY_PASSWORD=password)
    try:
        done = subprocess.run(
            ["openssl", "pkey", "-passin", "env:BENCH_PASS_KEY_PASSWORD"],
            input=pem, capture_output=True, env=env, timeout=15, check=True,
        )
    except (OSError, subprocess.SubprocessError):
        raise rsa.RsaError("The key could not be opened.")
    return done.stdout


def _setting_ready():
    return all((
        settings.APPLE_PASS_TYPE_ID, settings.APPLE_TEAM_ID, settings.APPLE_PASS_CERT_PATH,
        settings.APPLE_PASS_KEY_PATH, settings.APPLE_WWDR_CERT_PATH,
    ))


def load_credentials():
    """(signer cert DER, [WWDR cert DER], private key), or a 404 wallet_not_configured error."""
    if not _setting_ready():
        raise not_configured()
    cert_pem = _read(settings.APPLE_PASS_CERT_PATH)
    key_pem = _read(settings.APPLE_PASS_KEY_PATH)
    wwdr = _read(settings.APPLE_WWDR_CERT_PATH)
    if not (cert_pem and key_pem and wwdr):
        raise not_configured()
    cache_key = hashlib.sha256(cert_pem + key_pem + wwdr + settings.APPLE_PASS_KEY_PASSWORD.encode()).hexdigest()
    if cache_key not in _cache:
        try:
            if b"ENCRYPTED" in key_pem:
                if not settings.APPLE_PASS_KEY_PASSWORD:
                    raise rsa.RsaError("The key needs a password.")
                key_pem = _decrypt_key(key_pem, settings.APPLE_PASS_KEY_PASSWORD)
            _cache[cache_key] = (_pem_to_der(cert_pem, "CERTIFICATE"), [_pem_to_der(wwdr, "CERTIFICATE")], rsa.PrivateKey.from_pem(key_pem))
        except (rsa.RsaError, ValueError, IndexError):
            raise not_configured("The Apple Wallet certificate or key on this server is not valid.")
    return _cache[cache_key]


def is_configured():
    try:
        load_credentials()
    except ApiError:
        return False
    return True


# ---------------------------------------------------------------- the pass

def _rgb(hex_colour):
    return "rgb({}, {}, {})".format(*(int(hex_colour[i:i + 2], 16) for i in (1, 3, 5)))


def _initial(text):
    for ch in text or "":
        if ch.isalnum():
            return ch.upper()
    return "B"


def _picture(card, background):
    """A square RGB image: the company logo or the card photo, else the brand colour with the first letter."""
    workspace = card.workspace
    fields = ([workspace.logo or workspace.symbol] if workspace.kind == "company" else []) + [card.photo]
    for field in fields:
        if not field:
            continue
        try:
            field.open("rb")
            try:
                img = Image.open(field)
                img.load()
            finally:
                field.close()
            img = img.convert("RGBA")
            side = min(img.size)
            left, top = (img.width - side) // 2, (img.height - side) // 2
            img = img.crop((left, top, left + side, top + side))
            flat = Image.new("RGB", img.size, background)
            flat.paste(img, mask=img.split()[3])
            return flat
        except Exception:
            continue
    size = 180
    img = Image.new("RGB", (size, size), background)
    try:
        font = ImageFont.load_default(size=100)
        ImageDraw.Draw(img).text((size / 2, size / 2), _initial(card.name or card.company), fill="#FFFFFF", font=font, anchor="mm")
    except Exception:
        pass  # a plain colour square is still a valid icon
    return img


def _png(img, side):
    out = io.BytesIO()
    img.resize((side, side), Image.LANCZOS).save(out, "PNG", optimize=True)
    return out.getvalue()


def build_pass_json(card):
    background = card_background(card)
    light = contrast_ratio(background, "#FFFFFF") >= contrast_ratio(background, "#000000")
    fore, label = ("#FFFFFF", "#D0D0D0") if light else ("#000000", "#333333")
    url = public_url(card)
    company = card.company or (card.workspace.brand or {}).get("company_name") or ""
    fields = {"primaryFields": [{"key": "name", "label": "", "value": card.name}]}
    if card.title:
        fields["secondaryFields"] = [{"key": "title", "label": "", "value": card.title}]
    if company:
        fields["auxiliaryFields"] = [{"key": "company", "label": "", "value": company}]
    fields["backFields"] = [{"key": "card", "label": "Card", "value": url, "attributedValue": f'<a href="{url}">{url}</a>'}]
    barcode = {"format": "PKBarcodeFormatQR", "message": f"{url}?s=qr", "messageEncoding": "utf-8", "altText": card.slug or card.public_code}
    return {
        "formatVersion": 1,
        "passTypeIdentifier": settings.APPLE_PASS_TYPE_ID,
        "teamIdentifier": settings.APPLE_TEAM_ID,
        "serialNumber": card.public_code,
        "organizationName": company or settings.PRODUCT_NAME,
        "description": f"{card.name} - {settings.PRODUCT_NAME}",
        "logoText": company or "",
        "backgroundColor": _rgb(background),
        "foregroundColor": _rgb(fore),
        "labelColor": _rgb(label),
        "barcodes": [barcode],
        "barcode": barcode,
        "generic": fields,
    }


def build_pkpass(card, now=None):
    signer, extra, key = load_credentials()
    pass_json = build_pass_json(card)
    background = card_background(card)
    img = _picture(card, background)
    files = {
        "pass.json": json.dumps(pass_json, ensure_ascii=False).encode("utf-8"),
        "icon.png": _png(img, 29),
        "icon@2x.png": _png(img, 58),
        "icon@3x.png": _png(img, 87),
        "logo.png": _png(img, 50),
        "logo@2x.png": _png(img, 100),
        "logo@3x.png": _png(img, 150),
    }
    manifest = json.dumps({name: hashlib.sha1(data).hexdigest() for name, data in files.items()}).encode("utf-8")
    files["manifest.json"] = manifest
    files["signature"] = cms_signature(manifest, signer, extra, key, now)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return out.getvalue()
