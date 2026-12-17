"""The starter-kit endpoints: the list and the preview of the kits, the public sample photos, and applying a kit to a card."""
from django.http import FileResponse
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.errors import ApiError, validation_error
from ilaf.throttles import PublicReadThrottle
from workspaces.access import MANAGER_ROLES, card_for_user

from . import kits
from .apply import apply_kit

KIT_CACHE_SECONDS = 300
ASSET_CACHE_SECONDS = 7 * 24 * 3600


class StarterListView(APIView):
    """GET /starter/: every kit, cheap (a few words and counts each)."""

    def get(self, request):
        response = Response(kits.list_json())
        response["Cache-Control"] = f"private, max-age={KIT_CACHE_SECONDS}"
        return response


class StarterBusinessListView(APIView):
    """GET /starter/business/: the home-business kits (baking, beauty, tailoring and so on)."""

    def get(self, request):
        response = Response(kits.business_list_json(request))
        response["Cache-Control"] = f"private, max-age={KIT_CACHE_SECONDS}"
        return response


class StarterBusinessDetailView(APIView):
    """GET /starter/business/<key>/: the preview of one home-business kit."""

    def get(self, request, key):
        kit = kits.get_business(key)
        if kit is None:
            raise ApiError("not_found", "Not found.", 404)
        response = Response(kits.detail_json(kit, request))
        response["Cache-Control"] = f"private, max-age={KIT_CACHE_SECONDS}"
        return response


class StarterDetailView(APIView):
    """GET /starter/<top>/: the preview of one kit."""

    def get(self, request, top):
        kit = kits.get_kit(top)
        if kit is None:
            raise ApiError("not_found", "Not found.", 404)
        response = Response(kits.detail_json(kit, request))
        response["Cache-Control"] = f"private, max-age={KIT_CACHE_SECONDS}"
        return response


class StarterAssetView(APIView):
    """GET /public/starter/<token>.jpg: a sample photo. Public (it is only sample content) and cached for a week."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [PublicReadThrottle]

    def get(self, request, token):
        path = kits.asset_path(token)
        if path is None:
            raise ApiError("not_found", "Not found.", 404)
        response = FileResponse(path.open("rb"), content_type="image/jpeg")
        response["Cache-Control"] = f"public, max-age={ASSET_CACHE_SECONDS}"
        return response


def _parts(data):
    raw = data.get("parts")
    if raw is None:
        return list(kits.PARTS)
    if not isinstance(raw, list) or not raw or any(not isinstance(p, str) or p not in kits.PARTS for p in raw):
        raise validation_error({"parts": [f"Choose one of: {', '.join(kits.PARTS)}."]})
    return list(dict.fromkeys(raw))


class CardStarterView(APIView):
    """POST /cards/<id>/starter/: put a kit's sample content on the card (the parts asked for, all six by default)."""

    def post(self, request, card_id):
        from ..views import _card_response

        card, member = card_for_user(request.user, card_id)
        if card.status == "suspended" and member.role not in MANAGER_ROLES:
            raise ApiError("forbidden", "This card is suspended.", 403)
        data = request.data if isinstance(request.data, dict) else {}
        parts = _parts(data)
        if data.get("business") is not None:
            kit = kits.get_business(data["business"])
        else:
            top = data.get("top")
            if isinstance(top, bool) or not isinstance(top, int):
                raise validation_error({"top": ["Choose a design that has sample content."]})
            kit = kits.get_kit(top)
        if kit is None:
            raise ApiError("not_found", "Not found.", 404)
        applied, skipped = apply_kit(card, member, kit, parts, request)
        return Response({"applied": applied, "skipped": skipped, "card": _card_response(card, request).data})
