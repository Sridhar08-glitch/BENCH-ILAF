"""The Zapier-ready part of the public API: REST-hook subscriptions, samples, polling lists and two actions."""
from django.core.validators import validate_email
from django.db import transaction
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response

from ilaf.errors import ApiError, validation_error
from ilaf.utils import clean_line, iso, run_after_response
from leads import webhooks, workflow
from leads.models import Lead, WebhookEndpoint
from operations import audit

from . import hooks
from .base import PublicApiView, json_body, paginate
from .models import HookSubscription
from .views import get_or_404


def _need_scope(key, scope):
    if scope not in (key.scopes or []):
        raise ApiError("insufficient_scope", f"This API key does not have the '{scope}' permission.", 403)


def subscription_out(sub, secret=None):
    data = {
        "id": str(sub.id), "event": sub.event, "target_url": sub.endpoint.url,
        "enabled": sub.endpoint.enabled, "created_at": iso(sub.created_at),
    }
    if secret:
        data["secret"] = secret
    return data


def _since(request):
    raw = request.query_params.get("since")
    if not raw:
        return None
    when = parse_datetime(raw)
    if when is None:
        raise validation_error({"since": ["Use a date and time such as 2026-11-01T00:00:00Z."]})
    return when


# ---------------------------------------------------------------- hooks
class HooksView(PublicApiView):
    """GET lists this key's subscriptions; POST {event, target_url} subscribes. The secret is shown once."""

    required_scopes = {"GET": None, "POST": None}

    def get(self, request):
        rows = HookSubscription.objects.filter(api_key=request.user.key).select_related("endpoint")
        return Response({"events": list(hooks.HOOK_EVENTS), "data": [subscription_out(s) for s in rows]})

    def post(self, request):
        key = request.user.key
        data = json_body(request)
        event = data.get("event")
        url = data.get("target_url")
        errors = {}
        if event not in hooks.HOOK_EVENTS:
            errors["event"] = ["Use one of: " + ", ".join(hooks.HOOK_EVENTS) + "."]
        if not isinstance(url, str) or not url.strip():
            errors["target_url"] = ["Send the https address that should receive the events."]
        elif len(url.strip()) > 500:
            errors["target_url"] = ["That address is too long."]
        else:
            try:
                webhooks.check_target(url.strip())
            except webhooks.UnsafeTarget as exc:
                errors["target_url"] = [str(exc)]
        if errors:
            raise validation_error(errors)
        _need_scope(key, hooks.HOOK_EVENTS[event])
        url = url.strip()
        existing = HookSubscription.objects.filter(api_key=key, event=event, endpoint__url=url).select_related("endpoint").first()
        if existing is not None:  # the same subscription again (Zapier retries) answers with the first one
            return Response(subscription_out(existing, existing.endpoint.secret), status=200)
        if HookSubscription.objects.filter(api_key=key).count() >= hooks.MAX_SUBSCRIPTIONS_PER_KEY:
            raise ApiError("plan_limit", "One API key can have up to 20 subscriptions.", 403)
        with transaction.atomic():
            secret = webhooks.new_secret()
            endpoint = WebhookEndpoint.objects.create(
                workspace=key.workspace, name=f"API key {key.prefix}: {event}"[:80], url=url, secret=secret,
                events=[event], enabled=True,
            )
            sub = HookSubscription.objects.create(api_key=key, endpoint=endpoint, event=event)
            audit.log(request, key.workspace, "hook.subscribed", "hook", sub.id, event, {"key_prefix": key.prefix})
        return Response(subscription_out(sub, secret), status=201)


class HookDetailView(PublicApiView):
    required_scopes = {"DELETE": None}

    def delete(self, request, hook_id):
        sub = get_or_404(HookSubscription.objects.filter(api_key=request.user.key).select_related("endpoint"), hook_id)
        with transaction.atomic():
            audit.log(request, request.user.key.workspace, "hook.unsubscribed", "hook", sub.id, sub.event, {"key_prefix": request.user.key.prefix})
            sub.endpoint.delete()  # the subscription goes with it
        return Response(status=204)


class HookSampleView(PublicApiView):
    """A realistic example of one event, exactly as it is delivered (the Zapier editor needs this)."""

    required_scopes = {"GET": None}

    def get(self, request, event):
        if event not in hooks.HOOK_EVENTS:
            raise validation_error({"event": ["Use one of: " + ", ".join(hooks.HOOK_EVENTS) + "."]})
        return Response({"event": event, "sample": hooks.sample_envelope(event, request.user.workspace.id)})


# ---------------------------------------------------------------- polling lists
class OrdersView(PublicApiView):
    required_scopes = {"GET": "orders:read"}

    def get(self, request):
        qs = hooks.company_orders(self.workspace)
        params = request.query_params
        if params.get("status"):
            qs = qs.filter(status__in=[s for s in params["status"].split(",") if s])
        if params.get("number"):
            qs = qs.filter(number__iexact=params["number"].strip())
        since = _since(request)
        if since:
            qs = qs.filter(created_at__gt=since)
        return Response(paginate(request, qs, lambda rows: [hooks.order_payload(o) for o in rows]))


class OrderDetailView(PublicApiView):
    required_scopes = {"GET": "orders:read"}

    def get(self, request, order_id):
        return Response(hooks.order_payload(get_or_404(hooks.company_orders(self.workspace), order_id)))


class OrderStatusView(PublicApiView):
    """Set an order's status. A finished order (delivered, cancelled) cannot change. Repeating the same status is fine."""

    required_scopes = {"POST": "orders:write"}

    def post(self, request, order_id):
        from orders import discounts as order_discounts, services as order_services
        from orders.models import Order

        order = get_or_404(hooks.company_orders(self.workspace), order_id)
        status = json_body(request).get("status")
        if status not in [k for k, _ in Order.STATUSES]:
            raise validation_error({"status": ["Choose one of the listed statuses."]})
        if status != order.status:
            if order.status in Order.FINAL_STATUSES:
                raise validation_error({"status": ["This order is finished and cannot change status."]})
            old = order.status
            order.status = status
            order.save(update_fields=["status", "updated_at"])
            audit.log(request, self.workspace, "order.updated", "order", order.id, order.number,
                      {"status": {"from": old, "to": status}, "via": request.user.key.prefix})
            if status == "cancelled":
                order_discounts.give_back_use(order)
            if order.customer_email:
                run_after_response(order_services.send_status_update, order.pk, status)
        return Response(hooks.order_payload(get_or_404(hooks.company_orders(self.workspace), order_id)))


class RegistrationsView(PublicApiView):
    required_scopes = {"GET": "events:read"}

    def get(self, request):
        qs = hooks.company_registrations(self.workspace)
        params = request.query_params
        if params.get("event_id"):
            try:
                qs = qs.filter(event_id=params["event_id"])
            except (ValueError, DjangoValidationError):
                raise validation_error({"event_id": ["Not a valid event id."]})
        if params.get("email"):
            qs = qs.filter(email__iexact=params["email"].strip())
        since = _since(request)
        if since:
            qs = qs.filter(created_at__gt=since)
        return Response(paginate(request, qs, lambda rows: [hooks.registration_payload(r) for r in rows]))


# ---------------------------------------------------------------- create a contact
def create_lead_for(request, workspace, data):
    errors, out = {}, {}
    for field, limit in (("name", 120), ("email", 254), ("phone", 40), ("company", 120)):
        raw = data.get(field, "")
        if raw is None:
            raw = ""
        if not isinstance(raw, str):
            errors[field] = ["Must be text."]
            continue
        try:
            out[field] = clean_line(raw, limit)
        except DRFValidationError as exc:
            errors[field] = [str(m) for m in exc.detail]
    note = data.get("note", "")
    if note is None:
        note = ""
    if not isinstance(note, str) or len(note) > 2000:
        errors["note"] = ["Use up to 2000 characters of text."]
    if not out.get("name") and "name" not in errors:
        errors["name"] = ["Send the contact's name."]
    if out.get("email") and "email" not in errors:
        try:
            validate_email(out["email"])
        except DjangoValidationError:
            errors["email"] = ["Enter a valid email address."]
    if errors:
        raise validation_error(errors)
    lead = Lead.objects.create(
        workspace=workspace, card=None, card_name="", source="zapier", note=note.strip(), **out,
    )
    try:
        workflow.note_created(lead)
    except Exception:  # the timeline and the queue must never lose the contact
        pass
    workflow.auto_assign(lead)
    return lead
