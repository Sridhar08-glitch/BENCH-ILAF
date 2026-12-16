"""Design templates: `workspaces/{id}/design-templates` (list, make, change, delete) and `.../{template_id}/apply` (put on everyone)."""
from django.db import IntegrityError, transaction
from django.http import Http404
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from billing.services import require_company_plan, require_enterprise
from cards.models import Card
from ilaf.errors import ApiError, validation_error
from ilaf.utils import clean_line

from . import audit, templates as logic
from .models import DesignTemplate
from .views import _company, _is_uuid


def _template_or_404(ws, template_id):
    try:
        return ws.design_templates.select_related("department").get(pk=template_id)
    except (DesignTemplate.DoesNotExist, ValueError):
        raise Http404


def _body(ws, data, template=None):
    """Checked fields of a template write: name, audience, department, locked."""
    out = {}
    if template is None or "name" in data:
        try:
            name = clean_line(str(data.get("name") or ""), 60)
        except ValidationError as exc:
            raise validation_error({"name": [str(m) for m in exc.detail]})
        if not name:
            raise validation_error({"name": ["Enter a template name."]})
        clash = ws.design_templates.filter(name__iexact=name)
        if template is not None:
            clash = clash.exclude(pk=template.pk)
        if clash.exists():
            raise validation_error({"name": ["You already have a template with this name."]})
        out["name"] = name
    audience = data.get("audience", template.audience if template else "none")
    if audience not in ("none", "company", "department"):
        raise validation_error({"audience": ["Choose none, company or department."]})
    out["audience"] = audience
    department = template.department if template else None
    if "department_id" in data or (audience == "department" and department is None):
        raw = data.get("department_id")
        department = None
        if audience == "department":
            if not raw or not _is_uuid(raw):
                raise validation_error({"department_id": ["Choose a department."]})
            department = ws.departments.filter(pk=raw).first()
            if department is None:
                raise validation_error({"department_id": ["Choose a department of this company."]})
    if audience != "department":
        department = None
    out["department"] = department
    if "locked" in data and not isinstance(data["locked"], bool):
        raise validation_error({"locked": ["Choose on or off."]})
    locked = data.get("locked", template.locked if template else False)
    if locked and audience == "none":
        raise validation_error({"locked": ["Choose who the template is for before you lock it."]})
    out["locked"] = bool(locked)
    return out


def _check_audience(ws, body, template=None):
    if body["audience"] == "department":
        require_enterprise(ws)  # departments are an Enterprise feature
    clash = ws.design_templates.filter(audience=body["audience"])
    if body["audience"] == "department":
        clash = clash.filter(department=body["department"])
    if template is not None:
        clash = clash.exclude(pk=template.pk)
    if body["audience"] != "none" and clash.exists():
        raise validation_error({"audience": ["Another template is already set for this group. Change that one first."]})


def _members_in(ws, template):
    return logic.audience_cards(ws, template).count() if template.audience != "none" else None


def _json(ws, template):
    return logic.template_json(template, _members_in(ws, template))


class DesignTemplatesView(APIView):
    """Owners and admins list and make templates. Writes need a live company plan; a department audience needs Enterprise."""

    def get(self, request, workspace_id):
        ws, _ = _company(request, workspace_id)
        rows = ws.design_templates.select_related("department").order_by("name")
        return Response([_json(ws, t) for t in rows])

    def post(self, request, workspace_id):
        ws, _ = _company(request, workspace_id)
        require_company_plan(ws)
        data = request.data if isinstance(request.data, dict) else {}
        if ws.design_templates.count() >= logic.MAX_TEMPLATES:
            raise ApiError("plan_limit", "You can keep up to 20 templates.", 403)
        body = _body(ws, data)
        _check_audience(ws, body)
        if data.get("from_card_id"):
            card = Card.objects.filter(pk=data["from_card_id"], workspace=ws).first() if _is_uuid(data["from_card_id"]) else None
            if card is None:
                raise validation_error({"from_card_id": ["Choose a card of this company."]})
            raw = logic.card_template_design(card)
        else:
            raw = data.get("design")
        design = logic.clean_design(raw, ws)
        try:
            with transaction.atomic():
                template = DesignTemplate.objects.create(workspace=ws, design=design, created_by=request.user, **body)
        except IntegrityError:
            raise validation_error({"name": ["You already have a template with this name."]})
        logic.sync_flag(ws)
        audit.log(request, ws, "template.created", "template", template.id, template.name, {"audience": template.audience, "locked": template.locked})
        return Response(_json(ws, template), status=201)


class DesignTemplateDetailView(APIView):
    def get(self, request, workspace_id, template_id):
        ws, _ = _company(request, workspace_id)
        return Response(_json(ws, _template_or_404(ws, template_id)))

    def patch(self, request, workspace_id, template_id):
        ws, _ = _company(request, workspace_id)
        require_company_plan(ws)
        template = _template_or_404(ws, template_id)
        data = request.data if isinstance(request.data, dict) else {}
        body = _body(ws, data, template)
        _check_audience(ws, body, template)
        changed = [k for k in ("name", "audience", "locked") if k in body and getattr(template, k) != body[k]]
        if body["department"] != template.department:
            changed.append("department")
        for key, value in body.items():
            setattr(template, key, value)
        if "design" in data:
            template.design = logic.clean_design(data["design"], ws, base=template.design)
            changed.append("design")
        try:
            with transaction.atomic():
                template.save()
        except IntegrityError:
            raise validation_error({"name": ["You already have a template with this name."]})
        logic.sync_flag(ws)
        if changed:
            audit.log(request, ws, "template.updated", "template", template.id, template.name, {"keys": changed, "locked": template.locked})
        return Response(_json(ws, template))

    def delete(self, request, workspace_id, template_id):
        ws, _ = _company(request, workspace_id)
        template = _template_or_404(ws, template_id)
        audit.log(request, ws, "template.deleted", "template", template.id, template.name)
        template.delete()
        logic.sync_flag(ws)
        return Response(status=204)


class DesignTemplateApplyView(APIView):
    """Copy the template onto the cards of everyone it is for (the whole company when it has no audience yet). Answers the count."""

    def post(self, request, workspace_id, template_id):
        ws, _ = _company(request, workspace_id)
        require_company_plan(ws)
        template = _template_or_404(ws, template_id)
        if template.audience == "department":
            require_enterprise(ws)
        total = logic.audience_cards(ws, template).count()
        changed = logic.apply_to_everyone(ws, template)
        audit.log(
            request, ws, "template.applied", "template", template.id, template.name,
            {"cards": total, "changed": changed, "audience": template.audience},
        )
        return Response({"applied": total, "changed": changed})
