"""Company packs in the staff area: switch a pack on (only with a written approval), edit it, let single companies use it, revoke it.

Reading needs the usual "view" role; changing needs an admin. Every change is written to the staff audit log
(pack.enabled, pack.disabled, pack.updated, pack.design_changed, pack.granted, pack.revoked). Switching a pack off is always allowed
and takes effect at once: the cards that used it show their normal design again, nothing is deleted."""
import re
import uuid

from django.db import transaction
from rest_framework.response import Response

from ilaf.errors import ApiError, validation_error
from staff import services as staff_services
from staff.permissions import StaffView
from workspaces.models import Workspace

from . import services
from .models import CompanyPack, PackDesign, PackGrant

COLOR_KEYS = ("primary", "secondary", "accent", "ink")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
LOGO_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,60}\.(svg|png|webp|jpg)$")
EDITABLE = ("enabled", "domains", "approval_note", "name", "name_ar", "colors", "logo_file", "sort_order")


def iso(value):
    return value.isoformat().replace("+00:00", "Z") if value else None


def pack_or_404(slug):
    pack = CompanyPack.objects.filter(slug=slug).first()
    if pack is None:
        raise ApiError("not_found", "Not found.", 404)
    return pack


def design_row(pack, d):
    return {**services.design_json(pack, d), "ready": d.ready, "enabled": d.enabled, "sort_order": d.sort_order}


def pack_row(pack, grants=None):
    return {
        "slug": pack.slug, "name": pack.name, "name_ar": pack.name_ar, "sector": pack.sector, "colors": pack.colors or {},
        "domains": list(pack.domains or []), "logo_file": pack.logo_file, "logo_url": services.logo_url(pack),
        "enabled": pack.enabled, "live": services.is_live(pack), "sort_order": pack.sort_order,
        "approval_note": pack.approval_note,
        "approved_by": {"id": str(pack.approved_by_id), "email": pack.approved_by.email} if pack.approved_by_id else None,
        "approved_at": iso(pack.approved_at),
        "grants": grants if grants is not None else pack.grants.count(),
        "designs": [design_row(pack, d) for d in pack.designs.all()],
        "updated_at": iso(pack.updated_at),
    }


def clean(data):
    errors, out = {}, {}

    def text(key, limit, required=False):
        if key not in data:
            return
        raw = data[key]
        if not isinstance(raw, str) or len(raw.strip()) > limit or (required and not raw.strip()):
            errors[key] = ["Use shorter text." if isinstance(raw, str) and raw.strip() else "This is required."]
        else:
            out[key] = raw.strip()

    text("name", 80, required=True)
    text("name_ar", 80)
    text("approval_note", 2000)
    if "enabled" in data:
        if isinstance(data["enabled"], bool):
            out["enabled"] = data["enabled"]
        else:
            errors["enabled"] = ["Must be true or false."]
    if "sort_order" in data:
        value = data["sort_order"]
        if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 9999:
            out["sort_order"] = value
        else:
            errors["sort_order"] = ["Use a whole number."]
    if "logo_file" in data:
        if isinstance(data["logo_file"], str) and LOGO_RE.match(data["logo_file"]):
            out["logo_file"] = data["logo_file"]
        else:
            errors["logo_file"] = ["Use a plain file name such as logo.svg."]
    if "colors" in data:
        value = data["colors"]
        if isinstance(value, dict) and set(value) <= set(COLOR_KEYS) and all(isinstance(v, str) and HEX_RE.match(v) for v in value.values()):
            out["colors"] = {k: value[k].upper() for k in COLOR_KEYS if k in value}
        else:
            errors["colors"] = ["Send primary, secondary, accent and ink as hex colours such as #5C0632."]
    if "domains" in data:
        try:
            out["domains"] = services.clean_domains(data["domains"])
        except ApiError as exc:
            errors.update(exc.fields or {"domains": ["Use lower-case domains such as example.com."]})
    if errors:
        raise validation_error(errors)
    return out


class PacksView(StaffView):
    perm = "view"

    def get(self, request):
        packs = CompanyPack.objects.select_related("approved_by").prefetch_related("designs")
        from django.db.models import Count

        counts = dict(PackGrant.objects.values("pack_id").annotate(n=Count("id")).values_list("pack_id", "n"))
        return Response({"packs": [pack_row(p, counts.get(p.id, 0)) for p in packs]})


class PackDetailView(StaffView):
    perm = "view"

    @transaction.atomic
    def patch(self, request, slug):
        pack = pack_or_404(slug)
        data = request.data if isinstance(request.data, dict) else {}
        values = clean({k: v for k, v in data.items() if k in EDITABLE})
        before = {k: getattr(pack, k) for k in values}
        note_before, was_enabled = pack.approval_note, pack.enabled
        for key, value in values.items():
            setattr(pack, key, value)
        if pack.enabled and not (pack.approval_note or "").strip():
            raise ApiError("approval_required", "Write down the approval first, then switch the pack on.", 400, {"approval_note": ["Write down the approval first."]})
        note_changed = (pack.approval_note or "").strip() != (note_before or "").strip()
        if pack.enabled and (not was_enabled or note_changed or pack.approved_at is None):
            services.record_approval(pack, request.user, pack.approval_note)
        pack.save()
        changed = {k: {"from": before[k], "to": values[k]} for k in values if before[k] != values[k] and k != "enabled"}
        logged = False
        if pack.enabled and not was_enabled:
            changed.pop("approval_note", None)  # the enabled entry carries the approval note
            staff_services.log(request, "pack.enabled", "pack", pack.slug, pack.name, {"approval_note": pack.approval_note, "domains": pack.domains})
            logged = True
        elif was_enabled and not pack.enabled:
            staff_services.log(request, "pack.disabled", "pack", pack.slug, pack.name, {})
            logged = True
        if changed or not logged:
            staff_services.log(request, "pack.updated", "pack", pack.slug, pack.name, {"changes": changed})
        pack = CompanyPack.objects.select_related("approved_by").prefetch_related("designs").get(pk=pack.pk)
        return Response(pack_row(pack))


class PackDesignView(StaffView):
    perm = "view"

    def patch(self, request, slug, key):
        pack = pack_or_404(slug)
        design = PackDesign.objects.filter(pack=pack, key=key).first()
        if design is None:
            raise ApiError("not_found", "Not found.", 404)
        data = request.data if isinstance(request.data, dict) else {}
        errors, values = {}, {}
        for field in ("enabled", "ready"):
            if field in data:
                if isinstance(data[field], bool):
                    values[field] = data[field]
                else:
                    errors[field] = ["Must be true or false."]
        if errors:
            raise validation_error(errors)
        before = {k: getattr(design, k) for k in values}
        for field, value in values.items():
            setattr(design, field, value)
        design.save()
        changed = {k: {"from": before[k], "to": values[k]} for k in values if before[k] != values[k]}
        staff_services.log(request, "pack.design_changed", "pack", f"{pack.slug}/{design.key}", design.name, {"changes": changed})
        return Response(design_row(pack, design))


def grant_row(grant):
    return {
        "workspace_id": str(grant.workspace_id), "workspace_name": grant.workspace.name, "source": grant.source,
        "granted_by": grant.granted_by.email if grant.granted_by_id else None, "granted_at": iso(grant.granted_at),
    }


class PackGrantsView(StaffView):
    perm = "view"

    def get(self, request, slug):
        pack = pack_or_404(slug)
        rows = PackGrant.objects.filter(pack=pack).select_related("workspace", "granted_by").order_by("-granted_at")
        return Response({"grants": [grant_row(g) for g in rows]})

    def post(self, request, slug):
        pack = pack_or_404(slug)
        data = request.data if isinstance(request.data, dict) else {}
        try:
            wid = uuid.UUID(str(data.get("workspace_id")))
        except ValueError:
            raise validation_error({"workspace_id": ["Send the id of a company workspace."]})
        workspace = Workspace.objects.filter(id=wid, kind="company").first()
        if workspace is None:
            raise validation_error({"workspace_id": ["Send the id of a company workspace."]})
        grant, created = PackGrant.objects.get_or_create(pack=pack, workspace=workspace, defaults={"granted_by": request.user, "source": "staff"})
        staff_services.log(
            request, "pack.granted", "pack", pack.slug, pack.name,
            {"workspace_id": str(workspace.id), "workspace_name": workspace.name, "already_granted": not created},
        )
        return Response(grant_row(grant), status=201 if created else 200)


class PackGrantDetailView(StaffView):
    perm = "view"

    def delete(self, request, slug, workspace_id):
        pack = pack_or_404(slug)
        grant = PackGrant.objects.filter(pack=pack, workspace_id=workspace_id).select_related("workspace").first()
        if grant is None:
            raise ApiError("not_found", "Not found.", 404)
        name = grant.workspace.name
        grant.delete()
        staff_services.log(request, "pack.revoked", "pack", pack.slug, pack.name, {"workspace_id": str(workspace_id), "workspace_name": name})
        return Response(status=204)
