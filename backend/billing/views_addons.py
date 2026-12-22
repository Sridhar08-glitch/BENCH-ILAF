"""The owner endpoints for add-ons on a subscription (billing/addons.py): what can be bought, extra cards, an extra for one card."""
from django.http import Http404
from rest_framework.response import Response
from rest_framework.views import APIView

from cards.models import Card
from ilaf.errors import ApiError, validation_error
from operations import audit
from workspaces.access import MANAGER_ROLES, get_workspace_and_member

from . import addons, checkout
from .checkout import dev_activation_enabled
from .models import SubscriptionExtra
from .services import subscription_json


class OptionsView(APIView):
    """What this workspace can buy: its plan, the intervals, the seats range, the extra-card price, and per card the extras it can add."""

    def get(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES, permission="view_billing")
        return Response(addons.options_json(workspace))


class ExtraCardsView(APIView):
    """POST {quantity}: buy more cards now (charged in full for the current period; they renew with the plan).
    PUT {extra_cards}: lower the number from the next renewal (the cards already paid for stay until then)."""

    def post(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES)
        data = request.data if isinstance(request.data, dict) else {}
        quantity = addons.whole_quantity(data.get("quantity"))
        sub = addons.live_subscription(workspace)
        unit = addons.extra_card_unit(sub)
        if dev_activation_enabled():
            addons.add_extra_cards(workspace, quantity, source="dev")
            audit.log(request, workspace, "subscription.extra_cards_added", "workspace", workspace.id, workspace.name, {"quantity": quantity})
            return Response({**subscription_json(workspace), "checkout_url": None})
        url = checkout.create_addon_checkout(
            request.user, workspace, sub, "extra cards", unit * quantity, {"addon": "extra_cards", "quantity": str(quantity)},
        )
        return Response({"checkout_url": url})

    def put(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, ("owner",))
        data = request.data if isinstance(request.data, dict) else {}
        number = addons.whole_quantity(data.get("extra_cards"), "extra_cards", low=0)
        sub = addons.set_next_extra_cards(workspace, number)
        audit.log(request, workspace, "subscription.extra_cards_reduced", "workspace", workspace.id, workspace.name, {"next": sub.extra_cards_next})
        return Response(subscription_json(workspace))


class CardExtrasView(APIView):
    """POST {card_id, extra_code, interval?}: add an extra to ONE card now (charged in full for the current period; renews with
    the plan). Only on plans that sell extras (Professional)."""

    def post(self, request, workspace_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES)
        data = request.data if isinstance(request.data, dict) else {}
        card_id = data.get("card_id")
        try:
            card = Card.objects.filter(pk=card_id, workspace=workspace).first() if isinstance(card_id, str) else None
        except (ValueError, TypeError):
            card = None
        if card is None:
            raise validation_error({"card_id": ["Choose a card of this workspace."]})
        interval = data.get("interval")
        if interval is not None and interval not in ("month", "year"):
            raise validation_error({"interval": ["Choose year or month."]})
        sub, extra, interval, price = addons.check_extra_buyable(workspace, card, data.get("extra_code"), interval)
        if dev_activation_enabled():
            row, _payment, _ = addons.add_card_extra(workspace, card, extra.code, source="dev")
            audit.log(request, workspace, "subscription.extra_added", "card", card.id, card.name, {"extra": extra.code, "interval": interval})
            return Response({**row_json(row), "checkout_url": None}, status=201)
        url = checkout.create_addon_checkout(
            request.user, workspace, sub, extra.name_en, price,
            {"addon": "extra", "card_id": str(card.id), "extra_code": extra.code},
        )
        return Response({"checkout_url": url})


def row_json(row):
    return {
        "id": str(row.id), "card_id": str(row.card_id), "extra_code": row.extra_id, "interval": row.interval,
        "price_minor": row.price_minor, "currency": row.currency,
        "started_at": row.started_at.isoformat().replace("+00:00", "Z"),
        "ends_at": row.ends_at.isoformat().replace("+00:00", "Z") if row.ends_at else None,
        "cancelled": row.cancelled_at is not None,
    }


class CardExtraDetailView(APIView):
    """DELETE: stop an extra at the end of the paid period (nothing is refunded; it keeps working until then)."""

    def delete(self, request, workspace_id, extra_id):
        workspace, _ = get_workspace_and_member(request.user, workspace_id, MANAGER_ROLES)
        try:
            row = SubscriptionExtra.objects.select_related("subscription", "subscription__workspace").filter(
                pk=extra_id, subscription__workspace=workspace,
            ).first()
        except (ValueError, TypeError):
            row = None
        if row is None:
            raise Http404
        addons.cancel_card_extra(row)
        audit.log(request, workspace, "subscription.extra_cancelled", "card", row.card_id, row.card.name, {"extra": row.extra_id})
        return Response(row_json(row))
