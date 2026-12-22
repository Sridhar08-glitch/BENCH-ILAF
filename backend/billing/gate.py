"""The plan feature gate for the owner endpoints, in one place (see billing.features for the keys).

A request is checked before its view runs: the path says which feature it belongs to, the workspace (from the path, or from the
card in the path) says which plan applies. Only creating and editing is gated (POST, PUT, PATCH); reading and removing stay
possible, and the public endpoints (buyers, visitors, event registration) are never touched. Network features, which belong to a
person and not to a workspace, are checked inside their views instead.
"""
import re

from django.http import JsonResponse

from ilaf.errors import error_body
from ilaf.i18n import DEFAULT_LANGUAGE, request_language, translate_message

from .features import feature_error, store_account_error, workspace_allows

WRITE = ("POST", "PUT", "PATCH")
ANY = ("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE")
P = "/api/v1/"
WS = P + r"workspaces/(?P<ws>[0-9a-fA-F-]{36})/"
CARD = P + r"cards/(?P<card>[0-9a-fA-F-]{36})/"

# (pattern, methods, feature key). The first match wins.
RULES = [
    (re.compile(WS + r"cards/[0-9a-fA-F-]{36}/marketplace$"), WRITE, "store"),
    (re.compile(CARD + r"(products|store-settings|discount-codes|shop-automation|member-posts|memberships|tables|table-requests)(/|$)"), WRITE, "store"),
    (re.compile(WS + r"(quick-replies|broadcasts)(/|$)"), WRITE, "store"),
    (re.compile(WS + r"orders/[0-9a-fA-F-]{36}/downloads/"), WRITE, "store"),
    (re.compile(WS + r"customers/[^/]+/(labels|loyalty-adjust)$"), WRITE, "store"),
    (re.compile(WS + r"reviews(/|$)"), WRITE, "store"),
    (re.compile(WS + r"events(/|$)"), WRITE, "events"),
    (re.compile(WS + r"(members|members/import|invites|members/[0-9a-fA-F-]{36}/resend-invite)$"), ("POST",), "team"),
    (re.compile(WS + r"(logo|symbol|background|template-front|template-back)$"), WRITE, "brand"),
    (re.compile(WS + r"(webhooks|api-keys)(/|$)"), WRITE, "integrations_basic"),
    (re.compile(WS + r"analytics/(people|departments|links|sources)$"), ANY, "analytics_full"),
]


def _workspace_of(match):
    ws = match.groupdict().get("ws")
    if ws:
        from workspaces.models import Workspace

        return Workspace.objects.filter(pk=ws).first()
    from cards.models import Card

    return _workspace_of_card(match.group("card"), Card)


def _workspace_of_card(card_id, Card):
    card = Card.objects.select_related("workspace").filter(pk=card_id).first()
    return card.workspace if card else None


def _signed_in(request):
    return bool(request.META.get("HTTP_AUTHORIZATION")) or getattr(getattr(request, "user", None), "is_authenticated", False)


def _is_individual(request):
    """Is the signed-in person's own account type Individual? The token is read here (the view has not run yet); a bad token is left
    for the view to refuse."""
    from rest_framework_simplejwt.authentication import JWTAuthentication

    try:
        result = JWTAuthentication().authenticate(request)
    except Exception:
        return False
    return bool(result) and getattr(result[0], "account_type", "") == "individual"


class PlanFeatureMiddleware:
    """Answers 403 plan_feature before the view when the workspace's plan lacks the feature the path belongs to."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path.startswith(P) and request.method in ANY and _signed_in(request):
            for pattern, methods, key in RULES:
                match = pattern.match(request.path)
                if match is None:
                    continue
                if request.method in methods:
                    workspace = _workspace_of(match)
                    if workspace is not None and not workspace_allows(workspace, key):
                        return self._refuse(request, key)
                    if key == "store" and workspace is not None and _is_individual(request):
                        return self._refuse(request, key, store_account_error())
                break
        return self.get_response(request)

    def _refuse(self, request, key, err=None):
        err = err or feature_error(key)
        body = error_body(err.code, err.message, None, err.data)
        lang = request_language(request)
        if lang != DEFAULT_LANGUAGE:
            body["error"]["message"] = translate_message(lang, body["error"]["message"])
        return JsonResponse(body, status=403)
