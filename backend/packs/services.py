"""Who may use a company pack, and how a pack looks in the API.

`can_use_pack(user, workspace, pack)` is the one entitlement rule. Everything that lets a person apply a pack asks it; what a card
SHOWS asks `workspace_entitled` (the same rule without the person), so a pack that is switched off, a design that is not ready or a
grant that was revoked simply makes the card fall back to its normal design."""
import re

from django.utils import timezone

from ilaf.design import PACK_REF
from ilaf.errors import ApiError, validation_error

from .models import PackDesign, PackGrant

WEB_ROOT = "/company-packs"
CHOOSE = "Choose one of the company designs that are available."


def logo_url(pack):
    return f"{WEB_ROOT}/{pack.slug}/{pack.logo_file}"


def design_url(pack, design):
    return f"{WEB_ROOT}/{pack.slug}/{design.key}.html"


def is_live(pack):
    """Enabled by staff, with a written approval on record."""
    return bool(pack.enabled and (pack.approval_note or "").strip() and pack.approved_at is not None)


def _verified_domains(workspace):
    from security import company

    return company.verified_domains(workspace)


def workspace_reason(workspace, pack):
    """'granted', 'domain' or None: why this company workspace may use the pack (the pack itself must be live)."""
    if workspace is None or workspace.kind != "company" or not is_live(pack):
        return None
    if PackGrant.objects.filter(pack=pack, workspace=workspace).exists():
        return "granted"
    wanted = {d.lower() for d in (pack.domains or [])}
    if wanted and wanted & {d.lower() for d in _verified_domains(workspace)}:
        return "domain"
    return None


def workspace_entitled(workspace, pack):
    return workspace_reason(workspace, pack) is not None


def active_member(user, workspace):
    from workspaces.models import Member

    if user is None or not getattr(user, "is_authenticated", False) or workspace is None:
        return None
    return Member.objects.filter(workspace=workspace, user=user, status="active").first()


def can_use_pack(user, workspace, pack):
    """True when the pack is live, the workspace is a company workspace with a grant or a verified domain of the pack, and the
    person is an active member of it. Nothing the client sends is trusted."""
    return workspace_entitled(workspace, pack) and active_member(user, workspace) is not None


def reason_for(user, workspace, pack):
    """(can_use, reason) for the list: reason is member/granted/domain/not_member/signed_out/no_workspace."""
    if user is None or not getattr(user, "is_authenticated", False):
        return False, "signed_out"
    if workspace is None:
        return False, "no_workspace"
    if active_member(user, workspace) is None:
        return False, "not_member"
    why = workspace_reason(workspace, pack)
    if why is None:
        return False, "not_member"
    return True, why


def pack_not_allowed(pack):
    company = pack.name
    return ApiError("pack_not_allowed", f"This design is only for employees of {company}.", 403, data={"company": company})


def find_design(ref):
    """The PackDesign a "slug/key" reference names, or None."""
    if not isinstance(ref, str) or not PACK_REF.match(ref):
        return None
    slug, key = ref.split("/", 1)
    return PackDesign.objects.select_related("pack").filter(pack__slug=slug, key=key).first()


def _available(ref):
    design = find_design(ref)
    if design is None or not design.enabled or not design.ready or not is_live(design.pack):
        raise validation_error({"design.pack": [CHOOSE]})
    return design


def check_pack_write(ref, user, workspace):
    """The checks of a card write that sets `pack`: an unknown, disabled or not-ready design is 400 on design.pack, a person who may
    not use the pack is 403 pack_not_allowed."""
    design = _available(ref)
    if not can_use_pack(user, workspace, design.pack):
        raise pack_not_allowed(design.pack)
    return design


def check_pack_for_template(ref, workspace):
    """A design template may hold a pack when the company workspace is entitled (an owner or admin writes it)."""
    design = _available(ref)
    if not workspace_entitled(workspace, design.pack):
        raise pack_not_allowed(design.pack)
    return design


def pack_for_design(design, workspace):
    """The `pack` object of a card payload, or None. Non-null only while the pack is live, the design is ready and enabled and the
    card's workspace is still entitled."""
    ref = design.get("pack") if isinstance(design, dict) else None
    if not ref:
        return None
    found = find_design(ref)
    if found is None or not found.enabled or not found.ready or not is_live(found.pack):
        return None
    if not workspace_entitled(workspace, found.pack):
        return None
    pack = found.pack
    return {
        "slug": pack.slug, "key": found.key, "name": pack.name, "name_ar": pack.name_ar,
        "url": design_url(pack, found), "logo_url": logo_url(pack), "colors": pack.colors or {},
    }


# ---------------------------------------------------------------- output
def design_json(pack, d):
    return {
        "key": d.key, "name": d.name, "name_ar": d.name_ar, "description": d.description, "description_ar": d.description_ar,
        "mechanic": d.mechanic, "url": design_url(pack, d),
    }


def public_pack_json(pack, designs):
    return {
        "slug": pack.slug, "name": pack.name, "name_ar": pack.name_ar, "sector": pack.sector, "logo_url": logo_url(pack),
        "colors": pack.colors or {}, "designs": [design_json(pack, d) for d in designs],
    }


DOMAIN_RE = re.compile(r"^(?=.{4,100}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$")


def clean_domains(value):
    """A list of at most 20 valid lower-case domains, or a validation error."""
    if not isinstance(value, list) or len(value) > 20:
        raise validation_error({"domains": ["Send a list of at most 20 domains."]})
    out = []
    for item in value:
        if not isinstance(item, str) or not DOMAIN_RE.match(item):
            raise validation_error({"domains": ["Use lower-case domains such as example.com."]})
        if item not in out:
            out.append(item)
    return out


def record_approval(pack, user, note):
    pack.approval_note = note.strip()
    pack.approved_by = user
    pack.approved_at = timezone.now()
