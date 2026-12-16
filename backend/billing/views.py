import json
import logging

import stripe
from django.conf import settings
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.errors import ApiError, validation_error
from ilaf.utils import iso
from operations import audit
from workspaces.access import MANAGER_ROLES, get_workspace_and_member

from . import checkout, enterprise, webhooks
from .checkout import dev_activation_enabled
from .models import Payment, Plan
from .services import (
    ENTERPRISE_PLAN_CODE, activate, get_subscription, is_live, plan_is_paid, price_for, seats_for, seats_used,
    subscription_json,
)

log = logging.getLogger(__name__)

LEGACY_PLAN_CODES = ("business", "personal")  # no longer sold: personal cards are bought one by one (billing/purchases.py); kept for current customers
PER_CARD_PLAN_CODE = "card"  # the workspace plan that carries per-card purchases; never sold as a plan


def plan_json(plan):
    return {
        "code": plan.code,
        "name": plan.name,
        "kind": plan.kind,
        "interval": plan.interval,
        "price_minor": plan.price_minor,
        "monthly_price_minor": plan.monthly_price_minor,
        # How much cheaper the year is than twelve months, in whole percent (null when there is no monthly price).
        "yearly_saving_percent": (
            max(0, round(100 * (1 - plan.price_minor / (plan.monthly_price_minor * 12)))) if plan.monthly_price_minor and plan.interval == "year" else None
        ),
        "currency": plan.currency,
        "max_cards": plan.max_cards,
        "per_seat": plan.per_seat,
        "min_seats": plan.min_seats,
        "features": plan.features or [],
        # The free trial plan and the retired Business plan are never sold to new customers; Enterprise has no price
        # (by_quote): the company asks and staff set the seats and the price for that customer.
        "purchasable": plan.price_minor > 0 and plan.code not in LEGACY_PLAN_CODES and plan.code not in (ENTERPRISE_PLAN_CODE, PER_CARD_PLAN_CODE),
        "by_quote": plan.code == ENTERPRISE_PLAN_CODE,
        "legacy": plan.code in LEGACY_PLAN_CODES,
        "per_card": plan.code == PER_CARD_PLAN_CODE,
    }


class PlansView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response([plan_json(p) for p in Plan.objects.filter(active=True)])


class CheckoutSerializer(serializers.Serializer):
    plan_code = serializers.CharField()
    seats = serializers.IntegerField(required=False, min_value=1, max_value=10000)
    interval = serializers.ChoiceField(choices=["year", "month"], required=False, default="year")


def has_plan_history(workspace, plan):
    """A current (or past) customer of a plan that is no longer sold may renew it; nobody else can buy it."""
    if getattr(settings, "LEGACY_PLANS_SELLABLE", False):
        return True
    sub = get_subscription(workspace)
    return (sub is not None and sub.plan_id == plan.code) or Payment.objects.filter(workspace=workspace, plan=plan).exists()


def refuse_if_renewing(workspace):
    """A plan that renews by itself is changed through Manage billing (or by us for Enterprise), never by paying a second time:
    a second Stripe subscription would charge twice."""
    sub = get_subscription(workspace)
    if (
        sub is not None and sub.auto_renew and not sub.cancel_at_period_end and sub.stripe_subscription_id
        and plan_is_paid(sub.plan) and is_live(workspace)
    ):
        raise ApiError("already_subscribed", "Your plan renews automatically. Use Manage billing to change or cancel it.", 409)


class CheckoutView(APIView):
    def post(self, request, workspace_id):
        workspace, member = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES)
        ser = CheckoutSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        plan = Plan.objects.filter(code=ser.validated_data["plan_code"], active=True).first()
        if plan is None:
            raise validation_error({"plan_code": ["Unknown plan."]})
        if plan.kind != workspace.kind:
            raise validation_error({"plan_code": [f"This plan is for {plan.kind} workspaces."]})
        if plan.code == ENTERPRISE_PLAN_CODE:
            raise validation_error({"plan_code": ["Enterprise is by quote. Ask us for a quote from the billing page."]})
        if plan.code == PER_CARD_PLAN_CODE or (plan.code in LEGACY_PLAN_CODES and not has_plan_history(workspace, plan)):
            raise validation_error({"plan_code": ["This plan is no longer sold. Add a card with the extras you need instead."]})
        seats = seats_for(plan, ser.validated_data.get("seats"))
        if plan.per_seat and seats < seats_used(workspace):
            raise validation_error(
                {"seats": [f"You already use {seats_used(workspace)} seats. Choose at least that many."]}
            )
        refuse_if_renewing(workspace)
        interval = ser.validated_data["interval"]
        unit_amount = plan.price_minor
        if interval == "month":
            if not plan.monthly_price_minor:
                raise validation_error({"interval": ["This plan is only sold yearly."]})
            unit_amount = plan.monthly_price_minor

        if dev_activation_enabled():
            activate(workspace, plan, seats, source="dev", amount_minor=unit_amount * (seats if plan.per_seat else 1), interval=interval)
            return Response({"checkout_url": f"{settings.WEB_BASE_URL}/app/billing?paid=1"})

        url = checkout.create_checkout(request.user, workspace, plan, seats, unit_amount, interval=interval)
        return Response({"checkout_url": url})


class SubscriptionView(APIView):
    def get(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id)
        return Response(subscription_json(workspace))


class SubscriptionRenewalView(APIView):
    """Owner only: POST with {"auto_renew": false} switches the renewal off at the end of the paid period, {"auto_renew": true}
    turns it back on. What is already paid keeps running either way."""

    def post(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, ("owner",))
        want = request.data.get("auto_renew")
        if not isinstance(want, bool):
            raise validation_error({"auto_renew": ["Send true or false."]})
        sub = get_subscription(workspace)
        if sub is None or not plan_is_paid(sub.plan) or not is_live(workspace):
            raise ApiError("no_active_plan", "There is no paid plan to change.", 409)
        if sub.plan_id == ENTERPRISE_PLAN_CODE:
            raise ApiError("enterprise_by_contact", "Enterprise renewals are changed by us. Contact support.", 409)
        if want and sub.payment_failed_at is not None:
            raise ApiError("payment_failed", "Update your card first, then turn the renewal back on.", 409)
        cancelling = not want
        if sub.stripe_subscription_id:
            checkout.set_cancel_at_period_end(sub.stripe_subscription_id, cancelling)
        elif want and not sub.auto_renew:
            raise ApiError("no_billing_account", "This plan was paid once and does not renew by itself. Pay again to extend it.", 409)
        if sub.cancel_at_period_end != cancelling:
            sub.cancel_at_period_end = cancelling
            sub.save(update_fields=["cancel_at_period_end", "updated_at"])
            audit.log(
                request, workspace, "subscription.auto_renew_off" if cancelling else "subscription.auto_renew_on",
                "workspace", workspace.id, workspace.name, {"plan": sub.plan_id},
            )
        return Response(subscription_json(workspace))


class InvoicesView(APIView):
    def get(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES)
        payments = Payment.objects.filter(workspace=workspace).select_related("card_purchase").order_by("-paid_at")
        if request.query_params.get("card_id"):
            payments = payments.filter(card_purchase__card_id=request.query_params["card_id"])
        return Response([
            {
                "id": str(p.id),
                "number": p.number,
                "amount_minor": p.amount_minor,
                "currency": p.currency,
                "plan_code": p.plan_id,
                "paid_at": iso(p.paid_at),
                "card_purchase_id": str(p.card_purchase_id) if p.card_purchase_id else None,
                "card_id": str(p.card_purchase.card_id) if p.card_purchase_id and p.card_purchase.card_id else None,
                "card_name": (p.card_purchase.card.name if p.card_purchase.card_id else p.card_purchase.card_name) if p.card_purchase_id else None,
            }
            for p in payments
        ])


class BillingPortalView(APIView):
    """A Stripe Billing Portal link for the owner: change the card, cancel the renewal or turn it back on."""

    def post(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, ("owner",))
        if dev_activation_enabled() or not settings.STRIPE_SECRET_KEY:
            raise ApiError("payments_unavailable", "Payments are not configured yet.", 503)
        sub = get_subscription(workspace)
        if sub is None or not sub.stripe_customer_id:
            raise ApiError("no_billing_account", "There is no card payment to manage yet.", 409)
        return Response({"url": checkout.create_portal(sub.stripe_customer_id, f"{settings.WEB_BASE_URL}/app/billing")})


# ---------------------------------------------------------------- Enterprise by request
def _owner_company(request, workspace_id):
    workspace, member = get_workspace_and_member(request.user, workspace_id, ("owner",))
    if workspace.kind != "company":
        raise validation_error({"workspace": ["Enterprise is only available to companies."]})
    return workspace


def _request_answer(workspace, status=200):
    req = enterprise.latest_request(workspace)
    return Response({"request": enterprise.request_json(req) if req else None}, status=status)


class EnterpriseRequestView(APIView):
    """The owner asks for an Enterprise quote (POST), reads the request and its quote (GET) or withdraws it (DELETE)."""

    def get(self, request, workspace_id):
        return _request_answer(_owner_company(request, workspace_id))

    def post(self, request, workspace_id):
        workspace = _owner_company(request, workspace_id)
        data = request.data if isinstance(request.data, dict) else {}
        req = enterprise.create_request(workspace, request.user, data)
        audit.log(request, workspace, "enterprise.requested", "workspace", workspace.id, workspace.name, {"seats": req.seats_wanted})
        return _request_answer(workspace, 201)

    def delete(self, request, workspace_id):
        workspace = _owner_company(request, workspace_id)
        req = enterprise.open_request(workspace)
        if req is None:
            raise ApiError("enterprise_request_closed", "This Enterprise request is already closed.", 409)
        enterprise.cancel_request(req)
        audit.log(request, workspace, "enterprise.cancelled", "workspace", workspace.id, workspace.name)
        return _request_answer(workspace)


class EnterpriseAcceptView(APIView):
    """The owner accepts the quote: pay the quoted amount (Stripe Checkout; in development the plan starts at once)."""

    def post(self, request, workspace_id):
        workspace = _owner_company(request, workspace_id)
        req = enterprise.open_request(workspace)
        if req is None:
            raise ApiError("enterprise_not_quoted", "There is no quote to accept yet.", 409)
        enterprise.checkable_quote(req)
        plan = enterprise.enterprise_plan()
        if plan is None:
            raise ApiError("payments_unavailable", "Payments are not configured yet.", 503)
        seats = req.quoted_seats
        if dev_activation_enabled():
            activate(
                workspace, plan, seats, amount_minor=req.quoted_total_minor, currency=req.currency, source="dev",
            )
            enterprise.mark_accepted(req.id, workspace)
            audit.log(request, workspace, "enterprise.accepted", "workspace", workspace.id, workspace.name, {"seats": seats})
            return Response({"checkout_url": f"{settings.WEB_BASE_URL}/app/billing?paid=1"})
        url = checkout.create_checkout(
            request.user, workspace, plan, seats, req.quoted_price_per_seat_minor,
            {"enterprise_request_id": str(req.id)},
        )
        audit.log(request, workspace, "enterprise.accepted", "workspace", workspace.id, workspace.name, {"seats": seats})
        return Response({"checkout_url": url})


class StripeWebhookView(APIView):
    """Receives Stripe events. The signature is always verified; unknown events are acknowledged and ignored."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        secret = settings.STRIPE_WEBHOOK_SECRET
        if not secret:
            return Response({"error": {"code": "validation_error", "message": "Webhook is not configured."}}, status=400)
        payload = request.body
        signature = request.META.get("HTTP_STRIPE_SIGNATURE", "")
        try:
            event = stripe.Webhook.construct_event(payload, signature, secret)
        except (ValueError, stripe.error.SignatureVerificationError):
            return Response({"error": {"code": "validation_error", "message": "Invalid signature."}}, status=400)

        if event["type"] not in webhooks.EVENTS:
            return Response({"received": True})
        # Read the already-verified payload as plain JSON so field access is simple and predictable.
        webhooks.handle(event["type"], json.loads(payload)["data"]["object"])
        return Response({"received": True})
