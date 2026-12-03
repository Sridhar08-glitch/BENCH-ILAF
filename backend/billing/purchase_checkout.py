"""Stripe for per-card purchases: one subscription per card, the base card and every extra as its own line item.

Everything that talks to Stripe lives here so the tests can replace these few functions. Nothing is granted until the webhook
(billing/webhooks.py) confirms the payment.
"""
import logging

import stripe
from django.conf import settings

from ilaf.errors import ApiError

from .checkout import require_stripe

log = logging.getLogger(__name__)


def _fail(message="We could not start the payment. Please try again."):
    return ApiError("payments_unavailable", message, 502)


def create_purchase_checkout(user, purchase, lines):
    """Start a Stripe Checkout for one card. `lines` is [(code, label, unit_amount_minor, quantity)]: the base card first, then each extra.
    Returns the checkout URL."""
    require_stripe()
    workspace = purchase.workspace
    metadata = {"workspace_id": str(workspace.id), "card_purchase_id": str(purchase.id), "kind": "card_purchase"}
    currency = purchase.currency.lower()
    customer = {"customer": purchase.stripe_customer_id} if purchase.stripe_customer_id else {"customer_email": user.email}
    common = dict(
        client_reference_id=str(purchase.id),
        metadata=metadata,
        success_url=f"{settings.WEB_BASE_URL}/app/billing?paid=1&card={purchase.card_id}&session_id={{CHECKOUT_SESSION_ID}}",
        cancel_url=f"{settings.WEB_BASE_URL}/app/billing?canceled=1&card={purchase.card_id}",
        **customer,
    )
    try:
        if getattr(settings, "STRIPE_RECURRING", True):
            items = [
                {
                    "quantity": qty,
                    "price_data": {
                        "currency": currency, "unit_amount": amount, "product_data": {"name": f"{settings.PRODUCT_NAME} - {label}", "metadata": {"extra_code": code}},
                        "recurring": {"interval": purchase.interval},
                    },
                }
                for code, label, amount, qty in lines if amount > 0
            ]
            session = stripe.checkout.Session.create(
                mode="subscription", line_items=items, subscription_data={"metadata": metadata}, **common,
            )
        else:
            total = sum(amount * qty for _, _, amount, qty in lines)
            session = stripe.checkout.Session.create(
                mode="payment",
                line_items=[{
                    "quantity": 1,
                    "price_data": {"currency": currency, "unit_amount": total, "product_data": {"name": f"{settings.PRODUCT_NAME} - {lines[0][1]}"}},
                }],
                payment_intent_data={"statement_descriptor_suffix": settings.STATEMENT_DESCRIPTOR_SUFFIX[:22], "metadata": metadata},
                **common,
            )
    except stripe.error.StripeError:
        log.exception("Stripe card checkout creation failed")
        raise _fail()
    return session.url


def add_item(purchase, code, label, unit_amount, quantity):
    """Add an extra to the card's Stripe subscription and bill the prorated part of the period at once. Returns the item id.
    A card that cannot be charged raises (nothing is added)."""
    require_stripe()
    try:
        product = stripe.Product.create(name=f"{settings.PRODUCT_NAME} - {label}", metadata={"extra_code": code})
        item = stripe.SubscriptionItem.create(
            subscription=purchase.stripe_subscription_id,
            price_data={
                "currency": purchase.currency.lower(), "unit_amount": unit_amount, "product": product["id"],
                "recurring": {"interval": purchase.interval},
            },
            quantity=quantity,
            proration_behavior="always_invoice",
            payment_behavior="error_if_incomplete",
        )
    except stripe.error.StripeError:
        log.exception("Stripe could not add the extra")
        raise _fail("We could not charge your card for this extra. Please check your card and try again.")
    return item["id"]


def remove_item(item_id):
    """Take an extra off the subscription; Stripe credits the unused part of the period on the next invoice."""
    require_stripe()
    try:
        stripe.SubscriptionItem.delete(item_id, proration_behavior="create_prorations")
    except stripe.error.StripeError:
        log.exception("Stripe could not remove the extra")
        raise _fail("We could not remove this extra. Please try again.")


def update_item_price(item_id, unit_amount, currency, interval):
    """Give an item its new price for the next period (no charge now). Used before a renewal when staff changed the catalogue."""
    require_stripe()
    try:
        item = stripe.SubscriptionItem.retrieve(item_id)
        product = item["price"]["product"]
        stripe.SubscriptionItem.modify(
            item_id,
            price_data={"currency": currency.lower(), "unit_amount": unit_amount, "product": product, "recurring": {"interval": interval}},
            proration_behavior="none",
        )
    except stripe.error.StripeError:
        log.exception("Stripe could not update the price of %s", item_id)
        return False
    return True


def set_cancel_at_period_end(subscription_id, cancel):
    require_stripe()
    try:
        stripe.Subscription.modify(subscription_id, cancel_at_period_end=bool(cancel))
    except stripe.error.StripeError:
        log.exception("Stripe could not change the renewal")
        raise _fail("We could not change the renewal. Please try again.")


def item_ids(subscription_id):
    """{extra code: subscription item id} of a subscription (the base card is "card"), read from the product metadata."""
    require_stripe()
    out = {}
    try:
        sub = stripe.Subscription.retrieve(subscription_id, expand=["items.data.price.product"])
        for item in (sub.get("items") or {}).get("data") or []:
            product = (item.get("price") or {}).get("product") or {}
            code = (product.get("metadata") or {}).get("extra_code") if isinstance(product, dict) else None
            if code:
                out.setdefault(code, []).append(item["id"])
    except stripe.error.StripeError:
        log.exception("Stripe items of %s could not be read", subscription_id)
    return out
