"""Design templates: a saved full design that a company gives to everyone, or to one department, and can lock.

A template is `operations.models.DesignTemplate`. The rules:

* A template with an audience ("company" or "department") is what new members start with (the invite applies it to their draft card;
  a department template wins over the company one).
* A locked template is the look of every employee's card it is for: the public page and the card editor show the template whatever the
  card itself stores, and a design write by that employee that changes a locked key is refused (403 `design_locked`). Owners and admins
  are never locked. The card's own photo switch stays free, like under the older company lock.
* "Apply to everyone" copies the design onto the cards of the people it is for, in one step.

The lock check is on the path of every card read, so a company that has no locked template costs nothing: the company's `brand` carries
a flag (`tpl_locked`) that is kept in step by `sync_flag`, and the locked templates themselves are cached for a minute.
"""
from django.core.cache import cache
from django.db import transaction

from cards.models import Card
from ilaf.branding import has_palette
from ilaf.design import COMPANY_COLOUR, LOCKED_KEYS, require_pack2_face, require_page_styles, validate_design
from ilaf.errors import ApiError, validation_error
from rest_framework.exceptions import ValidationError
from designs.services import custom_face_checker

from .models import DesignTemplate

# What a template holds and locks: the keys of the older company lock plus the brand colours switch and the footer. The photo switch is not part of it.
TEMPLATE_KEYS = LOCKED_KEYS + ("brand_colors", "foot")
MAX_TEMPLATES = 20
CACHE_SECONDS = 60
LOCK_MESSAGE = "Your company controls the look of your card."


# ---------------------------------------------------------------- the design of a template
def clean_design(raw, workspace, base=None):
    """A full, checked design for a template. Missing keys take the default (or `base`); the photo switch is not stored."""
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise validation_error({"design": ["Send the design as an object."]})
    require_pack2_face(raw, workspace)
    require_page_styles(raw, workspace)
    try:
        full = validate_design(
            raw, base=base, company_colour_ok=has_palette(workspace), custom_face_ok=custom_face_checker(workspace)
        )
    except ValidationError as exc:
        raise validation_error({f"design.{k}": [str(m) for m in v] for k, v in exc.detail.items()})
    if full["colour"] == COMPANY_COLOUR and not has_palette(workspace):
        full["colour"] = 0
    if full["pack"] and full["pack"] != (base or {}).get("pack"):
        from packs.services import check_pack_for_template

        check_pack_for_template(full["pack"], workspace)  # 400 unknown design, 403 pack_not_allowed when the company has no access
    return {k: full[k] for k in TEMPLATE_KEYS}


def card_template_design(card):
    """The part of a card's design a template can hold."""
    full = validate_design(card.design)
    return {k: full[k] for k in TEMPLATE_KEYS}


# ---------------------------------------------------------------- which template is for whom
def _rows(workspace_id):
    return DesignTemplate.objects.filter(workspace_id=workspace_id).exclude(audience="none")


def _audience_ok(row):
    return row.audience == "company" or (row.audience == "department" and row.department_id is not None)


def template_for_member(workspace, member):
    """The template a member starts with and follows: their department's, else the company's. None when there is none."""
    rows = [r for r in _rows(workspace.id) if _audience_ok(r)]
    if member is not None and member.department_id:
        for r in rows:
            if r.audience == "department" and r.department_id == member.department_id:
                return r
    return next((r for r in rows if r.audience == "company"), None)


def _cache_key(workspace_id):
    return f"design-locks:{workspace_id}"


def forget(workspace_id):
    cache.delete(_cache_key(workspace_id))


def sync_flag(workspace):
    """Keep `brand.tpl_locked` and the cache right after a template or a department changed."""
    locked = any(_audience_ok(r) and r.locked for r in _rows(workspace.id))
    brand = dict(workspace.brand or {})
    if bool(brand.get("tpl_locked")) != locked:
        brand["tpl_locked"] = locked
        workspace.brand = brand
        workspace.save(update_fields=["brand"])
    forget(workspace.id)


def _locked_rows(workspace):
    key = _cache_key(workspace.id)
    found = cache.get(key)
    if found is None:
        found = [
            {"id": str(r.id), "name": r.name, "audience": r.audience, "department_id": str(r.department_id) if r.department_id else None, "design": r.design}
            for r in _rows(workspace.id).filter(locked=True) if _audience_ok(r)
        ]
        cache.set(key, found, CACHE_SECONDS)
    return found


def locked_template_for_card(card):
    """{id, name, design} of the locked template an employee's card follows, else None. Quiet and cheap for everyone else."""
    ws = card.workspace
    if ws.kind != "company" or not card.member_id or card.is_company or not (ws.brand or {}).get("tpl_locked"):
        return None
    member = card.member
    if member.role != "employee":
        return None
    rows = _locked_rows(ws)
    mine = next((r for r in rows if r["audience"] == "department" and member.department_id and r["department_id"] == str(member.department_id)), None)
    if mine is None and not _has_own_department_template(ws, member):
        mine = next((r for r in rows if r["audience"] == "company"), None)
    return mine


def _has_own_department_template(ws, member):
    """A department that has its own (unlocked) template is not covered by the locked company one."""
    if not member.department_id:
        return False
    return DesignTemplate.objects.filter(workspace_id=ws.id, audience="department", department_id=member.department_id, locked=False).exists()


def refuse_locked_change(card, incoming):
    """Raise 403 `design_locked` when `incoming` (a design write by an employee) would change what a locked template fixes.
    Returns the write without the locked keys otherwise (a client that sends the whole design back is not an error)."""
    locked = locked_template_for_card(card)
    if locked is None:
        return incoming
    for key in TEMPLATE_KEYS:
        if key in incoming and incoming[key] != locked["design"].get(key):
            raise ApiError("design_locked", "Your company controls the look of your card.", 403, {"design": [LOCK_MESSAGE]})
    return {k: v for k, v in incoming.items() if k not in TEMPLATE_KEYS}


# ---------------------------------------------------------------- putting a template on cards
def set_card_design(card, template_design):
    """The card takes the template's keys; its own photo switch stays."""
    own = validate_design(card.design)
    own.update({k: template_design[k] for k in TEMPLATE_KEYS if k in template_design})
    own["pack"] = template_design.get("pack")  # a template without a pack key means no pack
    card.design = own
    card.save(update_fields=["design", "updated_at"])


def audience_cards(workspace, template):
    """The cards a template is for: every member's card, or those of the department. The company's own card is not one of them."""
    cards = Card.objects.filter(workspace=workspace, member__isnull=False, is_company=False).exclude(member__status="suspended")
    if template.audience == "department" and template.department_id:
        cards = cards.filter(member__department_id=template.department_id)
    return cards


@transaction.atomic
def apply_to_everyone(workspace, template):
    """Copy the template onto the cards it is for. Returns how many cards changed."""
    changed = 0
    for card in audience_cards(workspace, template).select_related("workspace"):
        before = validate_design(card.design)
        set_card_design(card, template.design)
        if validate_design(card.design) != before:
            changed += 1
    return changed


def apply_to_member_cards(workspace, member):
    """A member just joined (or moved): their draft cards start from the template they follow."""
    template = template_for_member(workspace, member)
    if template is None:
        return 0
    n = 0
    for card in member.cards.filter(is_company=False):
        set_card_design(card, template.design)
        n += 1
    return n


# ---------------------------------------------------------------- output
def template_json(template, members=None):
    department = template.department if template.audience == "department" else None
    audience = template.audience if _audience_ok(template) or template.audience == "none" else "none"
    return {
        "id": str(template.id),
        "name": template.name,
        "design": template.design,
        "audience": audience,
        "department": {"id": str(department.id), "name": department.name} if department else None,
        "locked": bool(template.locked and audience != "none"),
        "members": members,
        "created_at": template.created_at.isoformat().replace("+00:00", "Z"),
        "updated_at": template.updated_at.isoformat().replace("+00:00", "Z"),
    }
