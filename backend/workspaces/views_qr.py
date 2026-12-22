"""Download the QR codes of a whole team in one file (owners and admins): one PNG per published card and a list that says whose is whose."""
import csv
import io
import re
import zipfile

import segno
from django.http import HttpResponse
from rest_framework.views import APIView

from cards.models import Card
from cards.services import public_url
from operations import audit

from .access import MANAGER_ROLES, get_workspace_and_member

MAX_CARDS = 1000
PNG_SIZE = 600


def _file_name(card, used):
    base = re.sub(r"[^A-Za-z0-9._-]+", "-", f"{card.name or 'card'}-{card.slug or card.public_code}").strip("-.")[:80] or "card"
    name, n = base, 2
    while name.lower() in used:
        name, n = f"{base}-{n}", n + 1
    used.add(name.lower())
    return name + ".png"


def _csv_safe(value):
    value = "" if value is None else str(value)
    return "'" + value if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


class TeamQrZipView(APIView):
    """GET /workspaces/<id>/cards/qr.zip: the QR code of every published card in the company."""

    def get(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, roles=MANAGER_ROLES)
        cards = list(
            Card.objects.filter(workspace=workspace, status="published", staff_hold=False)
            .select_related("member", "owner").order_by("name", "created_at")[:MAX_CARDS]
        )
        buffer = io.BytesIO()
        used = set()
        listing = io.StringIO()
        writer = csv.writer(listing)
        writer.writerow(["file", "name", "title", "email", "address"])
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
            for card in cards:
                url = public_url(card)
                qr = segno.make(f"{url}?s=qr", error="m")
                modules = qr.symbol_size(scale=1, border=2)[0]
                png = io.BytesIO()
                qr.save(png, kind="png", scale=max(1, PNG_SIZE // modules), border=2)
                name = _file_name(card, used)
                archive.writestr(name, png.getvalue())
                email = card.member.email if card.member_id else (card.owner.email if card.owner_id else "")
                writer.writerow([name, _csv_safe(card.name), _csv_safe(card.title), _csv_safe(email), url])
            archive.writestr("list.csv", "﻿" + listing.getvalue())
        audit.log(request, workspace, "qr.exported", "workspace", workspace.id, workspace.name, {"cards": len(cards)})
        response = HttpResponse(buffer.getvalue(), content_type="application/zip")
        response["Content-Disposition"] = 'attachment; filename="team-qr-codes.zip"'
        response["Cache-Control"] = "no-store"
        return response
