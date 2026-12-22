"""REST hooks for the public API (Zapier and similar tools).

A subscription is a WebhookEndpoint owned by an API key, so deliveries are signed, queued, retried and switched off by the
same machinery as the company's lead webhooks (`leads/webhooks.py`, run by `deliver_webhooks`). Lead events already go
through `webhooks.enqueue`; the order and event-registration events are raised here, from model signals."""
from django.db.models import Q
from django.db.models.signals import post_save, pre_save
from django.utils import timezone

from ilaf.utils import iso
from leads import webhooks
from leads.models import WebhookDelivery, WebhookEndpoint

HOOK_EVENTS = {
    "lead.created": "leads:read",
    "order.created": "orders:read",
    "order.status_changed": "orders:read",
    "event.registered": "events:read",
}
MAX_SUBSCRIPTIONS_PER_KEY = 20
SAMPLE_ID = "0b6f4c1e-5a3d-4d52-9c11-7c2a9e4d8f10"
SAMPLE_TIME = "2026-12-01T09:30:00+00:00"


# ---------------------------------------------------------------- payloads
def money(value):
    return f"{value:.2f}"


def order_company_owned(order):
    card = order.card if order.card_id else None
    return card is None or bool(card.is_company) or card.member_id is None or bool(order.shared_with_company)


def company_orders(workspace):
    from orders.models import Order

    return Order.objects.filter(workspace=workspace).filter(
        Q(card__isnull=True) | Q(card__is_company=True) | Q(card__member__isnull=True) | Q(shared_with_company=True)
    ).select_related("card")


def company_registrations(workspace):
    from events.models import EventRegistration

    return EventRegistration.objects.filter(event__workspace=workspace).select_related("event")


def order_payload(order):
    return {
        "id": str(order.id), "number": order.number, "status": order.status,
        "payment_status": order.payment_status, "payment_method": order.payment_method,
        "customer": {"name": order.customer_name, "phone": order.customer_phone, "email": order.customer_email},
        "address": order.address, "note": order.note, "items": order.items or [],
        "subtotal": money(order.subtotal), "delivery_fee": money(order.delivery_fee),
        "discount_code": order.discount_code, "discount_amount": money(order.discount_amount),
        "total": money(order.total), "currency": order.currency,
        "card_id": str(order.card_id) if order.card_id else None,
        "card_name": order.card.name if order.card_id else order.card_name,
        "created_at": iso(order.created_at), "updated_at": iso(order.updated_at),
    }


def registration_payload(row):
    event = row.event
    return {
        "id": str(row.id), "name": row.name, "email": row.email, "phone": row.phone, "company": row.company,
        "note": row.note, "consented": row.consented_at is not None,
        "checked_in": row.checked_in_at is not None, "lead_id": str(row.lead_id) if row.lead_id else None,
        "event": {"id": str(event.id), "title": event.title, "starts_at": iso(event.starts_at), "location": event.location},
        "created_at": iso(row.created_at),
    }


def _sample_order(status="new"):
    return {
        "id": SAMPLE_ID, "number": "B-7K3MQ2", "status": status, "payment_status": "unpaid", "payment_method": "cod",
        "customer": {"name": "Sara Al-Thani", "phone": "+974 5555 0100", "email": "sara@example.com"},
        "address": "West Bay, Doha", "note": "Please call before delivery.",
        "items": [{"product_id": SAMPLE_ID, "title": "Gift box", "unit_price": "120.00", "currency": "QAR", "qty": 2}],
        "subtotal": "240.00", "delivery_fee": "15.00", "discount_code": "", "discount_amount": "0.00", "total": "255.00",
        "currency": "QAR", "card_id": SAMPLE_ID, "card_name": "Sample card", "created_at": SAMPLE_TIME, "updated_at": SAMPLE_TIME,
    }


def sample_data(event_type):
    """The `data` part of the event, for the sample endpoint and the Zapier test data. Fixed values, so it never changes."""
    if event_type == "lead.created":
        return {"lead": {
            "id": SAMPLE_ID, "name": "Sample Visitor", "email": "visitor@example.com", "phone": "+974 5555 0000",
            "company": "Example Co", "message": "Please call me back.", "source": "exchange", "channel": "qr",
            "status": "new", "meeting_times": [], "card_id": SAMPLE_ID, "card_name": "Sample card", "assignee": None,
            "consent": {"given": True, "at": SAMPLE_TIME}, "created_at": SAMPLE_TIME,
        }}
    if event_type == "order.created":
        return {"order": _sample_order()}
    if event_type == "order.status_changed":
        return {"order": _sample_order("confirmed"), "previous_status": "new"}
    if event_type == "event.registered":
        return {"registration": {
            "id": SAMPLE_ID, "name": "Omar Hassan", "email": "omar@example.com", "phone": "+974 5555 0200",
            "company": "Example Co", "note": "", "consented": True, "checked_in": False, "lead_id": SAMPLE_ID,
            "event": {"id": SAMPLE_ID, "title": "Networking evening", "starts_at": "2026-12-15T17:00:00+00:00", "location": "Doha"},
            "created_at": SAMPLE_TIME,
        }}
    raise KeyError(event_type)


def sample_envelope(event_type, workspace_id=None):
    return {
        "id": SAMPLE_ID, "type": event_type, "created_at": SAMPLE_TIME,
        "workspace_id": str(workspace_id or SAMPLE_ID), "data": sample_data(event_type),
    }


# ---------------------------------------------------------------- raising events
def emit(workspace, event_type, data):
    """Queue one event for every live subscription of the company to this event. Never raises."""
    try:
        if workspace is None or workspace.kind != "company" or workspace.deletion_due_at is not None:
            return 0
        from billing.services import enterprise_allowed, is_live

        if not is_live(workspace) or not enterprise_allowed(workspace):
            return 0
        now = timezone.now()
        endpoints = []
        for e in WebhookEndpoint.objects.filter(
            workspace=workspace, enabled=True, hook_subscription__event=event_type,
            hook_subscription__api_key__revoked_at__isnull=True,
        ).select_related("hook_subscription__api_key"):
            key = e.hook_subscription.api_key
            if not (key.expires_at and key.expires_at <= now):
                endpoints.append(e)
        if not endpoints:
            return 0
        event = webhooks.envelope(event_type, workspace.id, data)
        WebhookDelivery.objects.bulk_create([
            WebhookDelivery(endpoint=e, event_id=event["id"], event_type=event_type, payload=event, next_attempt_at=now)
            for e in endpoints
        ])
        return len(endpoints)
    except Exception:  # a hook problem must never block an order or a registration
        return 0


def _order_before_save(sender, instance, **kwargs):
    instance._hook_prev_status = None
    if not instance._state.adding:
        from orders.models import Order

        instance._hook_prev_status = Order.objects.filter(pk=instance.pk).values_list("status", flat=True).first()


def _order_saved(sender, instance, created, **kwargs):
    try:
        if not order_company_owned(instance):
            return
        if created:
            emit(instance.workspace, "order.created", {"order": order_payload(instance)})
            return
        prev = getattr(instance, "_hook_prev_status", None)
        if prev and prev != instance.status:
            emit(instance.workspace, "order.status_changed", {"order": order_payload(instance), "previous_status": prev})
    except Exception:
        pass


def _registration_saved(sender, instance, created, **kwargs):
    if not created:
        return
    try:
        emit(instance.event.workspace, "event.registered", {"registration": registration_payload(instance)})
    except Exception:
        pass


def connect_signals():
    from events.models import EventRegistration
    from orders.models import Order

    pre_save.connect(_order_before_save, sender=Order, dispatch_uid="publicapi_order_pre")
    post_save.connect(_order_saved, sender=Order, dispatch_uid="publicapi_order_post")
    post_save.connect(_registration_saved, sender=EventRegistration, dispatch_uid="publicapi_registration_post")
