"""Public "Add to Apple Wallet" and "Add to Google Wallet": no login, only for a published card that is live.

A pass holds only what the public card page shows: name, title, company and the card address as a QR code. No e-mail
address and no phone number are put on it.
"""
from django.http import HttpResponse
from rest_framework.response import Response

from ilaf.errors import ApiError
from ilaf.throttles import PublicWalletThrottle
from public.views import PublicBase, _live_card_or_404

from . import apple, passes
from .availability import wallet_flags

CACHE = "public, max-age=300"


class AppleWalletView(PublicBase):
    throttle_classes = [PublicWalletThrottle]

    def get(self, request, key):
        card = _live_card_or_404(key, request)
        apple.load_credentials()
        data = apple.build_pkpass(card)
        response = HttpResponse(data, content_type="application/vnd.apple.pkpass")
        name = "".join(c for c in (card.slug or card.public_code) if c.isalnum() or c in "-_") or "card"
        response["Content-Disposition"] = f'attachment; filename="{name}.pkpass"'
        response["Cache-Control"] = CACHE
        return response


class GoogleWalletPublicView(PublicBase):
    throttle_classes = [PublicWalletThrottle]

    def get(self, request, key):
        card = _live_card_or_404(key, request)
        if not wallet_flags(card)["google"]:
            raise ApiError("wallet_not_configured", "Google Wallet passes are not set up on this server.", 404)
        url, _warnings = passes.save_link(card, request)
        response = Response({"url": url})
        response["Cache-Control"] = CACHE
        return response
