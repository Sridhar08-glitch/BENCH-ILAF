from django.http import Http404
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.throttles import MarketplaceThrottle
from operations import audit
from workspaces.access import MANAGER_ROLES, get_workspace_and_member

from . import public, services
from .models import ShopListing


class PublicMarketplaceView(APIView):
    """GET public/marketplace?q=&category=&city=&country=&open=1&delivery=&pickup=&min_rating=&sort=&page= : 404 while staff keep the switch off."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [MarketplaceThrottle]

    def get(self, request):
        from staff.flags import flag_enabled

        if not flag_enabled("marketplace"):
            raise Http404
        response = Response(public.marketplace(request, request.query_params))
        response["Cache-Control"] = "public, max-age=300"
        return response


def _card_of(request, workspace_id, card_id):
    from cards.models import Card

    workspace, _member = get_workspace_and_member(request.user, workspace_id, roles=MANAGER_ROLES)
    card = Card.objects.select_related("workspace").filter(pk=card_id, workspace=workspace).first()
    if card is None:
        raise Http404
    return workspace, card


class OwnerMarketplaceView(APIView):
    """GET/PUT workspaces/{ws}/cards/{card}/marketplace : owners and admins of the company. The plan gate (billing/gate.py) guards the writes."""

    def get(self, request, workspace_id, card_id):
        _ws, card = _card_of(request, workspace_id, card_id)
        return Response(services.listing_json(card, ShopListing.objects.filter(card=card).first(), request))

    def put(self, request, workspace_id, card_id):
        workspace, card = _card_of(request, workspace_id, card_id)
        data = request.data if isinstance(request.data, dict) else {}
        listing = services.save_listing(card, data)
        audit.log(request, workspace, "marketplace.updated", "card", card.id, card.company or card.name,
                  {"enabled": listing.enabled, "category": listing.category})
        return Response(services.listing_json(card, listing, request))
