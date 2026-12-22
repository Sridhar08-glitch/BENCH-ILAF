"""Stripe Checkout and the Billing Portal.

A plan is bought as a Stripe subscription (mode="subscription", one yearly recurring price made inline with price_data), so
Stripe charges again every year until the owner cancels. With STRIPE_RECURRING off the old one-off payment is used instead
(the owner pays again each period); that is the fallback for a Stripe account or region that cannot take recurring payments.
"""
import logging

import stripe
from django.conf import settings

from ilaf.errors import ApiError

log = logging.getLogger(__name__)


def dev_activation_enabled():
    """Skip Stripe when explicitly allowed, or when no Stripe key is set while DEBUG is on."""
    return settings.CARDS_DEV_ACTIVATE or (not settings.STRIPE_SECRET_KEY and settings.DEBUG)


def require_stripe():
    if not settings.STRIPE_SECRET_KEY:
        raise ApiError("payments_unavailable", "Payments are not configured yet.", 503)
    stripe.api_key = settings.STRIPE_SECRET_KEY


def create_checkout(user, workspace, plan, seats, unit_amount, extra_metadata=None, interval=None, extra_cards=0, extra_card_amount=0):
    """Start a Stripe Checkout for `seats` seats at `unit_amount` (minor units per seat, or per plan when it is not per seat),
    plus `extra_cards` extra cards at `extra_card_amount` each. `interval` is "month" or "year". Returns the checkout URL.
    Nothing is granted until the webhook arrives."""
    require_stripe()
    label = f"{settings.PRODUCT_NAME} - {plan.name}"
    if plan.per_seat:
        label += f" ({seats} seats)"
    interval = interval or plan.interval
    metadata = {
        "workspace_id": str(workspace.id), "plan_code": plan.code, "seats": str(seats), "interval": interval,
        "extra_cards": str(extra_cards or 0), **(extra_metadata or {}),
    }
    quantity = seats if plan.per_seat else 1
    price_data = {
        "currency": plan.currency.lower(),
        "unit_amount": unit_amount,
        "product_data": {"name": label},
    }
    from .models import Subscription

    sub = Subscription.objects.filter(workspace=workspace).first()
    customer = {"customer": sub.stripe_customer_id} if sub and sub.stripe_customer_id else {"customer_email": user.email}
    common = dict(
        client_reference_id=str(workspace.id),
        metadata=metadata,
        success_url=f"{settings.WEB_BASE_URL}/app/billing?paid=1&session_id={{CHECKOUT_SESSION_ID}}",
        cancel_url=f"{settings.WEB_BASE_URL}/app/billing?canceled=1",
        **customer,
    )
    try:
        if getattr(settings, "STRIPE_RECURRING", True):
            items = [{"quantity": quantity, "price_data": {**price_data, "recurring": {"interval": interval}}}]
            if extra_cards:
                items.append({
                    "quantity": extra_cards,
                    "price_data": {
                        "currency": plan.currency.lower(), "unit_amount": extra_card_amount,
                        "product_data": {"name": f"{settings.PRODUCT_NAME} - extra card"}, "recurring": {"interval": interval},
                    },
                })
            session = stripe.checkout.Session.create(
                mode="subscription", line_items=items, subscription_data={"metadata": metadata}, **common,
            )
        else:
            price_data["unit_amount"] = unit_amount * quantity + (extra_card_amount * extra_cards if extra_cards else 0)
            session = stripe.checkout.Session.create(
                mode="payment",
                line_items=[{"quantity": 1, "price_data": price_data}],
                payment_intent_data={
                    "statement_descriptor_suffix": settings.STATEMENT_DESCRIPTOR_SUFFIX[:22],
                    "metadata": metadata,
                },
                **common,
            )
    except stripe.error.StripeError:
        log.exception("Stripe checkout creation failed")
        raise ApiError("payments_unavailable", "We could not start the payment. Please try again.", 502)
    return session.url


def create_addon_checkout(user, workspace, sub, label, amount, metadata):
    """A one-off Stripe payment for something added in the middle of a period (extra cards, an extra on one card): the full
    price for the current period. The webhook records it and applies it (billing.addons). Returns the checkout URL."""
    require_stripe()
    meta = {"workspace_id": str(workspace.id), **metadata}
    customer = {"customer": sub.stripe_customer_id} if sub.stripe_customer_id else {"customer_email": user.email}
    try:
        session = stripe.checkout.Session.create(
            mode="payment",
            line_items=[{"quantity": 1, "price_data": {
                "currency": sub.plan.currency.lower(), "unit_amount": amount,
                "product_data": {"name": f"{settings.PRODUCT_NAME} - {label}"},
            }}],
            payment_intent_data={"statement_descriptor_suffix": settings.STATEMENT_DESCRIPTOR_SUFFIX[:22], "metadata": meta},
            client_reference_id=str(workspace.id), metadata=meta,
            success_url=f"{settings.WEB_BASE_URL}/app/billing?paid=1&session_id={{CHECKOUT_SESSION_ID}}",
            cancel_url=f"{settings.WEB_BASE_URL}/app/billing?canceled=1",
            **customer,
        )
    except stripe.error.StripeError:
        log.exception("Stripe add-on checkout creation failed")
        raise ApiError("payments_unavailable", "We could not start the payment. Please try again.", 502)
    return session.url


def add_subscription_item(sub, label, unit_amount, quantity=1):
    """Add a recurring line to the workspace's Stripe subscription so the next renewals include it (no charge now: the add-on
    was paid in full for the current period). Returns the item id, or "" when there is no Stripe subscription or it failed."""
    if not sub.stripe_subscription_id or not settings.STRIPE_SECRET_KEY:
        return ""
    stripe.api_key = settings.STRIPE_SECRET_KEY
    try:
        item = stripe.SubscriptionItem.create(
            subscription=sub.stripe_subscription_id, quantity=quantity, proration_behavior="none",
            price_data={
                "currency": sub.plan.currency.lower(), "unit_amount": unit_amount, "recurring": {"interval": sub.interval},
                "product": _product_id(label),
            },
        )
        return item["id"]
    except stripe.error.StripeError:
        log.exception("Stripe could not add the line to the subscription")
        return ""


def _product_id(label):
    product = stripe.Product.create(name=f"{settings.PRODUCT_NAME} - {label}")
    return product["id"]


def set_item_quantity(item_id, quantity):
    """Change (or, at 0, remove) an add-on line of the Stripe subscription from the next renewal on."""
    if not item_id or not settings.STRIPE_SECRET_KEY:
        return
    stripe.api_key = settings.STRIPE_SECRET_KEY
    try:
        if quantity <= 0:
            stripe.SubscriptionItem.delete(item_id, proration_behavior="none")
        else:
            stripe.SubscriptionItem.modify(item_id, quantity=quantity, proration_behavior="none")
    except stripe.error.StripeError:
        log.exception("Stripe could not change the subscription line")


def set_cancel_at_period_end(stripe_subscription_id, value):
    """Switch the automatic renewal off (value True) or back on (False) at Stripe. The period already paid keeps running."""
    require_stripe()
    try:
        stripe.Subscription.modify(stripe_subscription_id, cancel_at_period_end=bool(value))
    except stripe.error.StripeError:
        log.exception("Stripe could not change the renewal")
        raise ApiError("payments_unavailable", "We could not change the renewal. Please try again.", 502)


def create_portal(customer_id, return_url):
    """A Stripe Billing Portal link where the owner changes the card, cancels or resumes the renewal."""
    require_stripe()
    try:
        session = stripe.billing_portal.Session.create(customer=customer_id, return_url=return_url)
    except stripe.error.StripeError:
        log.exception("Stripe billing portal creation failed")
        raise ApiError("payments_unavailable", "We could not open the billing page. Please try again.", 502)
    return session.url
