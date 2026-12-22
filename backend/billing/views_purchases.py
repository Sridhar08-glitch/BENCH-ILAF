"""Per-card purchases: the public list of extras, pricing and buying a card, Manage extras, renewal, and what each card may use.

Only owners and admins of a PERSONAL workspace buy. Company and Enterprise cards have every extra included in the plan price,
so there is nothing to buy there (the same endpoints answer 400 for a company workspace).
"""
from django.conf import settings
from django.db import transaction
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from cards.models import Card
from cards.services import new_card
from ilaf.errors import ApiError, validation_error
from workspaces.access import ALL_ROLES, MANAGER_ROLES, card_for_user, get_workspace_and_member, visible_cards

from . import entitlements, purchase_checkout, purchases
from .checkout import dev_activation_enabled
from .models import CardPurchase


class ExtrasView(APIView):
    """The extras for sale, with prices, for the pay screen. Public (no sign-in)."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        base = purchases.base_extra()
        return Response({
            "base": purchases.catalogue_json(base),
            "extras": [purchases.catalogue_json(e) for e in purchases.buyable_extras()],
        })


def _personal_workspace(request, workspace_id):
    workspace, member = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES)
    if workspace.kind != "personal":
        raise validation_error({"workspace": ["Extras are included in company plans. There is nothing to buy."]})
    return workspace, member


def _personal_card(request, card_id, roles=MANAGER_ROLES):
    card, member = card_for_user(request.user, card_id, roles)
    if card.workspace.kind != "personal":
        raise validation_error({"card_id": ["Extras are included in company plans. There is nothing to buy."]})
    return card, member


def _purchase_or_404(card):
    purchase = CardPurchase.objects.filter(card=card).first()
    if purchase is None:
        from django.http import Http404

        raise Http404
    return purchase


def _existing_codes(card):
    purchase = CardPurchase.objects.filter(card=card).first()
    return [r.extra_id for r in purchases.live_extra_rows(purchase)] if purchase else []


class QuoteView(APIView):
    """What one card with these extras costs. Nothing is saved."""

    def post(self, request, workspace_id):
        workspace, _ = _personal_workspace(request, workspace_id)
        data = request.data if isinstance(request.data, dict) else {}
        existing = []
        if data.get("card_id"):
            card = Card.objects.filter(pk=data["card_id"], workspace=workspace).first() if _is_uuid(data["card_id"]) else None
            if card is None:
                raise validation_error({"card_id": ["Choose one of your cards."]})
            existing = _existing_codes(card)
        selection = purchases.parse_selection(data.get("extras"), existing)
        return Response(purchases.quote(selection))


def _is_uuid(value):
    import uuid

    try:
        uuid.UUID(str(value))
        return True
    except ValueError:
        return False


class CardPurchasesView(APIView):
    def get(self, request, workspace_id):
        workspace, _ = _personal_workspace(request, workspace_id)
        rows = CardPurchase.objects.filter(workspace=workspace).select_related("card").prefetch_related("extras__extra")
        return Response([purchases.purchase_json(p) for p in rows])

    def post(self, request, workspace_id):
        """Buy a card with its extras. `card_id` buys an existing card (a draft or a lapsed one); without it a new card is made
        (`name` optional). With Stripe the answer carries `checkout_url`; in development the card is paid at once."""
        workspace, member = _personal_workspace(request, workspace_id)
        # Buying cards one by one is retired: only a workspace that already bought a card this way may buy another (or renew it).
        if not getattr(settings, "LEGACY_PLANS_SELLABLE", False) and not CardPurchase.objects.filter(workspace=workspace).exists():
            raise validation_error({"workspace": ["Cards are no longer sold one by one. Choose a plan instead."]})
        data = request.data if isinstance(request.data, dict) else {}
        card = None
        if data.get("card_id"):
            card = Card.objects.filter(pk=data["card_id"], workspace=workspace).first() if _is_uuid(data["card_id"]) else None
            if card is None:
                raise validation_error({"card_id": ["Choose one of your cards."]})
        existing = _existing_codes(card) if card is not None else []
        selection = purchases.parse_selection(data.get("extras"), existing)
        name = data.get("name")
        if name is not None and (not isinstance(name, str) or len(name) > 120):
            raise validation_error({"name": ["Use a name of up to 120 characters."]})
        if not (dev_activation_enabled() or settings.STRIPE_SECRET_KEY):
            raise ApiError("payments_unavailable", "Payments are not configured yet.", 503)
        with transaction.atomic():
            created = card is None
            if created:
                business = data.get("purpose") == "home_business"
                card = new_card(workspace, request.user, member, name=(name or request.user.full_name or "").strip()[:120],
                                purpose="home_business" if business else "individual", label="Business" if business else "")
            purchase = purchases.create_purchase(workspace, card, selection)
        if dev_activation_enabled():
            purchases.activate_purchase(purchase, source="dev")
            purchase.refresh_from_db()
            return Response({
                "purchase": purchases.purchase_json(purchase), "card_id": str(card.id), "created_card": created,
                "checkout_url": f"{settings.WEB_BASE_URL}/app/billing?paid=1&card={card.id}",
            }, status=201)
        try:
            url = purchase_checkout.create_purchase_checkout(request.user, purchase, purchases.checkout_lines(purchase))
        except ApiError:
            if created:  # nothing was paid: do not leave an empty card behind
                purchase.delete()
                card.delete()
            raise
        return Response({
            "purchase": purchases.purchase_json(purchase), "card_id": str(card.id), "created_card": created, "checkout_url": url,
        }, status=201)


class CardPurchaseView(APIView):
    def get(self, request, card_id):
        card, _ = _personal_card(request, card_id, ALL_ROLES)
        return Response(purchases.purchase_json(_purchase_or_404(card)))

    def patch(self, request, card_id):
        """Switch this card's automatic renewal on or off: {"auto_renew": false}."""
        card, _ = _personal_card(request, card_id)
        purchase = _purchase_or_404(card)
        data = request.data if isinstance(request.data, dict) else {}
        if not isinstance(data.get("auto_renew"), bool):
            raise validation_error({"auto_renew": ["Send true or false."]})
        purchases.set_auto_renew(purchase, data["auto_renew"])
        purchase.refresh_from_db()
        return Response(purchases.purchase_json(purchase))


class CardRenewView(APIView):
    """Pay the next year of this card by hand (a card that does not renew by itself, or one that has lapsed)."""

    def post(self, request, card_id):
        card, _ = _personal_card(request, card_id)
        purchase = _purchase_or_404(card)
        if purchase.status == "pending":
            raise validation_error({"card_id": ["Pay for this card first."]})
        if purchase.auto_renew and not purchase.cancel_at_period_end and purchase.stripe_subscription_id and entitlements.purchase_live(purchase):
            raise ApiError("already_subscribed", "Your plan renews automatically. Use Manage billing to change or cancel it.", 409)
        if dev_activation_enabled():
            purchases.activate_purchase(purchase, source="dev")
            purchase.refresh_from_db()
            return Response({"purchase": purchases.purchase_json(purchase), "checkout_url": f"{settings.WEB_BASE_URL}/app/billing?paid=1&card={card.id}"})
        purchases.refresh_snapshots(purchase, push=False)
        purchase.refresh_from_db()
        rows = purchases.live_extra_rows(purchase)
        lines = [(purchases.base_extra().code, purchases.base_extra().name_en, purchase.price_minor, 1)] + [
            (r.extra_id, r.extra.name_en, r.price_minor, r.quantity) for r in rows if not r.complimentary and r.extra.interval == "year"
        ]
        url = purchase_checkout.create_purchase_checkout(request.user, purchase, lines)
        return Response({"purchase": purchases.purchase_json(purchase), "checkout_url": url})


class CardExtrasView(APIView):
    def post(self, request, card_id):
        """Add an extra to this paid card: {"code": "products_pack", "quantity": 1}."""
        card, _ = _personal_card(request, card_id)
        purchase = _purchase_or_404(card)
        data = request.data if isinstance(request.data, dict) else {}
        if not isinstance(data.get("code"), str):
            raise validation_error({"code": ["Choose an extra."]})
        row, payment, charged = purchases.add_extra(purchase, data["code"], data.get("quantity", 1))
        purchase.refresh_from_db()
        return Response({
            "purchase": purchases.purchase_json(purchase), "added": purchases.extra_row_json(row),
            "charged_minor": charged, "currency": purchase.currency,
            "invoice": purchases.invoice_json(payment) if payment else None,
        }, status=201)


class CardExtraDetailView(APIView):
    def delete(self, request, card_id, code):
        """Remove an extra (and the packs that add to it) from this card."""
        card, _ = _personal_card(request, card_id)
        purchase = _purchase_or_404(card)
        removed, credit = purchases.remove_extra(purchase, code)
        purchase.refresh_from_db()
        return Response({
            "purchase": purchases.purchase_json(purchase), "removed": removed, "credit_minor": credit, "currency": purchase.currency,
        })


class CardEntitlementsView(APIView):
    def get(self, request, card_id):
        card, _ = card_for_user(request.user, card_id)
        return Response(entitlements.entitlements_json(card))


class WorkspaceEntitlementsView(APIView):
    """What every card of the workspace (that the caller sees) may use: {card_id: entitlements}."""

    def get(self, request, workspace_id):
        _, member = get_workspace_and_member(request.user, workspace_id)
        cards = visible_cards(member).select_related("workspace")
        return Response({str(c.id): entitlements.entitlements_json(c) for c in cards})
