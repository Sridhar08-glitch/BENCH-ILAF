"""Files an owner sells or shares with members: checked on the way in, kept in the private folder, sent out only through a link.

A file is accepted when its extension is on the list AND its first bytes agree with that extension. Programs, scripts, web pages and
SVG are refused whatever the name says. The content type sent on download comes from our own list, never from the upload.
"""
import os
import re
from urllib.parse import quote

from django.conf import settings
from django.http import FileResponse, Http404

from ilaf.errors import validation_error

# extension -> the content type we send back
TYPES = {
    "pdf": "application/pdf", "zip": "application/zip", "epub": "application/epub+zip", "mp3": "audio/mpeg", "mp4": "video/mp4",
    "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "txt": "text/plain; charset=utf-8",
}
ZIP_LIKE = ("zip", "epub", "docx", "xlsx", "pptx")
USE_TYPES = "Use a PDF, ZIP, EPUB, MP3, MP4, PNG, JPG, DOCX, XLSX, PPTX or TXT file."
# First bytes of programs and scripts: refused for every type, even when the name says .pdf or .txt.
DANGEROUS_STARTS = (b"MZ", b"\x7fELF", b"#!", b"\xca\xfe\xba\xbe", b"\xfe\xed\xfa", b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe", b"PK\x05\x06")
MARKUP_RE = re.compile(rb"^\s*(<\?xml|<!doctype|<html|<svg|<script|<\?php|<body|<head)", re.IGNORECASE)
MAX_NAME = 100


def max_bytes():
    return int(getattr(settings, "DIGITAL_FILE_MAX_BYTES", 25 * 1024 * 1024))


def clean_display_name(raw, ext):
    """The file name the buyer sees: no folders, no control characters, at most 100 characters, always ending in the checked extension."""
    name = os.path.basename((raw or "").replace("\\", "/"))
    name = re.sub(r"[\x00-\x1f\x7f\"<>|:*?]", "", name).strip(" .")
    stem = name.rsplit(".", 1)[0] if "." in name else name
    stem = stem.strip(" .")[: MAX_NAME - len(ext) - 1] or "file"
    return f"{stem}.{ext}"


def _sniff_ok(ext, head):
    if ext == "pdf":
        return b"%PDF-" in head[:1024]
    if ext in ZIP_LIKE:
        return head.startswith(b"PK\x03\x04")
    if ext == "png":
        return head.startswith(bytes.fromhex("89504e470d0a1a0a"))
    if ext in ("jpg", "jpeg"):
        return head.startswith(bytes.fromhex("ffd8ff"))
    if ext == "mp3":
        return head.startswith(b"ID3") or (len(head) > 1 and head[0] == 0xFF and head[1] & 0xE0 == 0xE0)
    if ext == "mp4":
        return len(head) >= 12 and head[4:8] == b"ftyp"
    if ext == "txt":
        return b"\x00" not in head
    return False


def validate_upload(upload, field="file"):
    """(extension, content type, size, display name) of an acceptable upload; raises a 400 with a plain message otherwise."""
    if upload is None:
        raise validation_error({field: ["Choose a file."]})
    size = getattr(upload, "size", 0) or 0
    if size <= 0:
        raise validation_error({field: ["That file is empty."]})
    if size > max_bytes():
        raise validation_error({field: ["That file is too large. Use one under 25 MB."]})
    original = getattr(upload, "name", "") or ""
    ext = original.rsplit(".", 1)[-1].lower() if "." in original else ""
    if ext not in TYPES:
        raise validation_error({field: [USE_TYPES]})
    upload.seek(0)
    head = upload.read(4096)
    upload.seek(0)
    if any(head.startswith(bad) for bad in DANGEROUS_STARTS) or MARKUP_RE.match(head):
        raise validation_error({field: [USE_TYPES]})
    if not _sniff_ok(ext, head):
        raise validation_error({field: ["The file does not match its type. Check that it opens correctly and try again."]})
    return ext, TYPES[ext], size, clean_display_name(original, ext)


def replace_file(instance, upload, field="file"):
    """Validate `upload`, store it in the private folder on `instance` (a Product or MemberPost) and drop the previous file."""
    ext, content_type, size, display = validate_upload(upload, field)
    old = instance.file.name if instance.file else ""
    upload.seek(0)
    instance.file.save(display, upload, save=False)
    instance.file_name, instance.file_type, instance.file_size = display, content_type, size
    instance.save(update_fields=["file", "file_name", "file_type", "file_size"] + (["updated_at"] if hasattr(instance, "updated_at") else []))
    if old and old != instance.file.name:
        instance.file.storage.delete(old)


def drop_file(instance):
    old = instance.file.name if instance.file else ""
    instance.file = None
    instance.file_name, instance.file_type, instance.file_size = "", "", 0
    instance.save(update_fields=["file", "file_name", "file_type", "file_size"] + (["updated_at"] if hasattr(instance, "updated_at") else []))
    if old:
        instance.file.storage.delete(old)


def file_json(instance):
    if not instance.file:
        return None
    return {"name": instance.file_name, "size": instance.file_size, "type": instance.file_type}


def stream(instance):
    """The stored file as a download: attachment, a type from our list, nosniff, no caching. 404 when the file is gone."""
    if not instance.file:
        raise Http404
    try:
        handle = instance.file.open("rb")
    except (FileNotFoundError, ValueError):
        raise Http404
    content_type = instance.file_type if instance.file_type in TYPES.values() else "application/octet-stream"
    response = FileResponse(handle, content_type=content_type)
    safe = (instance.file_name or "download").replace('"', "").replace("\\", "")
    response["Content-Disposition"] = f"attachment; filename=\"download\"; filename*=UTF-8''{quote(safe)}"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Security-Policy"] = "default-src 'none'; sandbox"
    response["Cache-Control"] = "private, no-store"
    return response
