import json
import logging
import uuid

import stripe
from django.conf import settings
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from django.http import Http404, HttpResponse

from ilaf.errors import ApiError, validation_error
from ilaf.i18n import user_language
from ilaf.utils import iso
from operations import audit
from workspaces.access import MANAGER_ROLES, get_workspace_and_member

from . import checkout, enterprise, invoices, webhooks
from .checkout import dev_activation_enabled
from .models import Payment, Plan
from .services import (
    ENTERPRISE_PLAN_CODE, LEGACY_PLAN_CODES, PER_CARD_PLAN_CODE, SOLD_PLAN_CODES, activate, default_interval, get_subscription, is_live,
    plan_is_paid, plan_total, seats_for, seats_used, subscription_json,
)

from .features import plan_keys

log = logging.getLogger(__name__)


class BillingProfileSerializer(serializers.Serializer):
    legal_name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    address = serializers.CharField(max_length=500, required=False, allow_blank=True)
    tax_id = serializers.CharField(max_length=60, required=False, allow_blank=True)

def saving_percent(month, year):
    """How much cheaper a year is than twelve months, in whole percent (None unless both prices exist)."""
    if not month or not year:
        return None
    return max(0, round(100 * (1 - year / (month * 12))))


def plan_json(plan):
    """One plan as the API shows it (public list, staff list). Prices are minor units, per seat for a per-seat plan."""
    month, year = plan.price_for("month"), plan.price_for("year")
    by_quote = plan.code == ENTERPRISE_PLAN_CODE
    legacy = plan.code in LEGACY_PLAN_CODES
    return {
        "code": plan.code,
        "name": plan.name,
        "kind": plan.kind,
        "interval": plan.interval,
        "price_minor": plan.price_minor,
        "monthly_price_minor": plan.monthly_price_minor,
        "price_month_minor": month,
        "price_year_minor": year,
        "intervals": plan.intervals(),
        # How much cheaper the year is than twelve months, in whole percent (null unless both prices exist).
        "yearly_saving_percent": saving_percent(month, year),
        "extra_card_month_minor": plan.extra_card_month_minor,
        "extra_card_year_minor": plan.extra_card_year_minor,
        "currency": plan.currency,
        "max_cards": plan.max_cards,
        "per_seat": plan.per_seat,
        "min_seats": plan.min_seats,
        "max_seats": plan.max_seats,
        "included_extras": "all" if plan.included_all() else plan.included_codes(),
        "allow_extras": plan.allow_extras,
        "features": plan.features or [],
        "name_ar": plan.name_ar or "",
        "features_ar": plan.features_ar or [],
        # The product features the plan includes (billing.features.FEATURES keys); the web shows them as an "Includes" list.
        "feature_keys": plan_keys(plan),
        # The free trial and the retired plans are never sold to new customers; Enterprise has no list price (by_quote): the company
        # asks and staff set the seats and the price for that customer.
        "purchasable": plan.active and plan.code in SOLD_PLAN_CODES and not by_quote and bool(plan.intervals()),
        "by_quote": by_quote,
        "legacy": legacy,
        "per_card": plan.code == PER_CARD_PLAN_CODE,
    }


def sold_plans():
    """The plans a visitor may see and buy, cheapest first: by what the cheapest possible purchase costs per month (a per-seat plan
    counts its minimum seats), Enterprise (by quote) last."""
    def key(plan):
        month = plan.price_for("month")
        if month is None:
            year = plan.price_for("year")
            month = (year or 0) / 12
        return (plan.code == ENTERPRISE_PLAN_CODE, month * (plan.min_seats if plan.per_seat else 1), plan.sort_order, plan.code)

    return sorted(Plan.objects.filter(active=True, code__in=SOLD_PLAN_CODES), key=key)


class PlansView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response([plan_json(p) for p in sold_plans()])


class CheckoutSerializer(serializers.Serializer):
    plan_code = serializers.CharField()
    seats = serializers.IntegerField(required=False, min_value=1, max_value=10000)
    # Empty means the yearly price when the plan has one, else the monthly price.
    interval = serializers.ChoiceField(choices=["year", "month"], required=False)
    # Extra cards on top of the plan's own (only for plans that sell them).
    extra_cards = serializers.IntegerField(required=False, min_value=0, max_value=1000)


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
        data = ser.validated_data
        plan = Plan.objects.filter(code=data["plan_code"]).first()
        if plan is None or (not plan.active and plan.code not in LEGACY_PLAN_CODES):
            raise validation_error({"plan_code": ["Unknown plan."]})
        if plan.kind != workspace.kind:
            raise validation_error({"plan_code": [f"This plan is for {plan.kind} workspaces."]})
        if plan.code == ENTERPRISE_PLAN_CODE:
            raise validation_error({"plan_code": ["Enterprise is by quote. Ask us for a quote from the billing page."]})
        if plan.code == PER_CARD_PLAN_CODE or (plan.code in LEGACY_PLAN_CODES and not has_plan_history(workspace, plan)):
            raise validation_error({"plan_code": ["This plan is no longer sold. Add a card with the extras you need instead."]})
        if not plan.intervals():
            raise validation_error({"plan_code": ["This plan is not for sale."]})
        if plan.per_seat and plan.max_seats and (data.get("seats") or 0) > plan.max_seats:
            raise validation_error({"seats": ["That is more seats than this plan allows. For a larger team, ask us for an Enterprise quote."]})
        seats = seats_for(plan, data.get("seats"))
        if plan.per_seat and seats < seats_used(workspace):
            raise validation_error(
                {"seats": [f"You already use {seats_used(workspace)} seats. Choose at least that many."]}
            )
        refuse_if_renewing(workspace)
        interval = data.get("interval") or default_interval(plan)
        unit_amount = plan.price_for(interval)
        if unit_amount is None:
            raise validation_error({"interval": ["This plan is only sold monthly." if interval == "year" else "This plan is only sold yearly."]})
        extra_cards = data.get("extra_cards")
        if extra_cards is None:
            sub = get_subscription(workspace)
            extra_cards = sub.extra_cards if sub is not None and sub.plan_id == plan.code and plan.extra_card_price_for(interval) else 0
        if extra_cards and not plan.extra_card_price_for(interval):
            raise validation_error({"extra_cards": ["This plan does not offer extra cards."]})
        total = plan_total(plan, seats, interval, extra_cards)

        if dev_activation_enabled():
            activate(workspace, plan, seats, source="dev", amount_minor=total, interval=interval, extra_cards=extra_cards)
            return Response({"checkout_url": f"{settings.WEB_BASE_URL}/app/billing?paid=1"})

        url = checkout.create_checkout(
            request.user, workspace, plan, seats, unit_amount, interval=interval, extra_cards=extra_cards,
            extra_card_amount=plan.extra_card_price_for(interval) or 0,
        )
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
        workspace, _ = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES, permission="view_billing")
        payments = Payment.objects.filter(workspace=workspace).select_related("card_purchase").order_by("-paid_at")
        if request.query_params.get("card_id"):
            try:
                payments = payments.filter(card_purchase__card_id=uuid.UUID(request.query_params["card_id"]))
            except ValueError:
                raise validation_error({"card_id": ["Not a valid card id."]})
        return Response([
            {
                "id": str(p.id),
                "number": p.number,
                "amount_minor": p.amount_minor,
                "currency": p.currency,
                "plan_code": p.plan_id,
                "paid_at": iso(p.paid_at),
                "vat_minor": p.vat_minor,
                "vat_rate_bp": p.vat_rate_bp,
                "card_purchase_id": str(p.card_purchase_id) if p.card_purchase_id else None,
                "card_id": str(p.card_purchase.card_id) if p.card_purchase_id and p.card_purchase.card_id else None,
                "card_name": (p.card_purchase.card.name if p.card_purchase.card_id else p.card_purchase.card_name) if p.card_purchase_id else None,
            }
            for p in payments
        ])


class InvoiceDocumentView(APIView):
    """The printable invoice of one payment (HTML, in the signed-in person's language). Owner and admin only."""

    def get(self, request, workspace_id, payment_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES, permission="view_billing")
        payment = Payment.objects.select_related("plan", "workspace", "card_purchase").filter(workspace=workspace, pk=payment_id).first()
        if payment is None:
            raise Http404
        response = HttpResponse(invoices.render_html(payment, user_language(request.user)), content_type="text/html; charset=utf-8")
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        # The page is static print markup: no script, no outside content, even if a name in it were ever not escaped.
        response["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
        return response


class BillingProfileView(APIView):
    """What the invoices print as the buyer: legal name, address, tax number. Owner and admin read it; the owner or an admin saves."""

    def get(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES, permission="view_billing")
        return Response(invoices.profile_json(workspace))

    def put(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES)
        ser = BillingProfileSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(invoices.save_profile(workspace, ser.validated_data))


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
                workspace, plan, seats, amount_minor=req.quoted_total_minor, currency=req.currency, source="dev", interval=req.interval,
            )
            enterprise.mark_accepted(req.id, workspace)
            audit.log(request, workspace, "enterprise.accepted", "workspace", workspace.id, workspace.name, {"seats": seats})
            return Response({"checkout_url": f"{settings.WEB_BASE_URL}/app/billing?paid=1"})
        url = checkout.create_checkout(
            request.user, workspace, plan, seats, req.quoted_price_per_seat_minor,
            {"enterprise_request_id": str(req.id)}, interval=req.interval,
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
