"""Loyalty and shop automations: the owner's settings, quick replies and offer broadcasts, and the public loyalty check, saved basket
and unsubscribe endpoints. Public writes follow the order form's rules: honeypot, a minimum fill time, throttles and consent."""
import uuid
from html import escape

from django.conf import settings
from django.http import Http404, HttpResponse
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from rest_framework import serializers
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from cards import extras
from cards.models import Product
from cards.slugs import resolve_card
from cards.views_commerce import _card_for_write
from ilaf.errors import validation_error
from ilaf.i18n import request_language
from ilaf.throttles import PublicBasketThrottle, PublicLoyaltyThrottle, PublicReadThrottle
from ilaf.utils import run_after_response
from leads import services as lead_services
from leads.views import lead_access
from operations import audit
from public.views import PublicBase, card_state
from workspaces.access import MANAGER_ROLES, card_for_user, commerce_orders

from . import automation, loyalty, services as order_services
from .models import QuickReply

EMAIL_OK = serializers.EmailField()


# ---------------------------------------------------------------- owner: settings of one card
class ShopAutomationView(APIView):
    """Loyalty points, the basket reminder switch and the after-delivery follow-up of a card."""

    def get(self, request, card_id):
        card, _ = card_for_user(request.user, card_id)
        return Response(loyalty.settings_json(loyalty.automation_of(card)))

    def put(self, request, card_id):
        from .models import ShopAutomation

        card, _ = _card_for_write(request, card_id)
        extras.check_allowed(card, "products")
        row = loyalty.automation_of(card)
        values = loyalty.clean_settings(request.data, row, card)
        row, _ = ShopAutomation.objects.update_or_create(card=card, defaults=values)
        return Response(loyalty.settings_json(row))


# ---------------------------------------------------------------- owner: quick replies
class QuickRepliesView(APIView):
    def get(self, request, workspace_id):
        workspace, _ = lead_access(request.user, workspace_id)
        return Response([automation.quick_reply_json(r) for r in QuickReply.objects.filter(workspace=workspace)])

    def post(self, request, workspace_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        values = automation.clean_quick_reply(request.data)
        automation.check_quick_reply_room(workspace)
        return Response(automation.quick_reply_json(QuickReply.objects.create(workspace=workspace, **values)), status=201)


class QuickReplyDetailView(APIView):
    def _row(self, request, workspace_id, reply_id):
        workspace, _ = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        row = QuickReply.objects.filter(workspace=workspace, pk=reply_id).first()
        if row is None:
            raise Http404
        return row

    def patch(self, request, workspace_id, reply_id):
        row = self._row(request, workspace_id, reply_id)
        for name, value in automation.clean_quick_reply(request.data, current=row).items():
            setattr(row, name, value)
        row.save()
        return Response(automation.quick_reply_json(row))

    def delete(self, request, workspace_id, reply_id):
        self._row(request, workspace_id, reply_id).delete()
        return Response(status=204)


# ---------------------------------------------------------------- owner: broadcast to customers who accepted offers
class BroadcastsView(APIView):
    """GET ?label=: who a message would reach (counts, and the WhatsApp list: name and phone) and the last sends.
    POST {subject, message, label?}: e-mail it to those who said yes to offers and have an address, once per 24 hours."""

    def get(self, request, workspace_id):
        workspace, member = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        label = (request.query_params.get("label") or "").strip() or None
        people = automation.audience(commerce_orders(member), workspace.pk, label)
        return Response({
            "customers": len(people), "emails": sum(1 for p in people if p["email"]),
            "max_recipients": automation.BROADCAST_MAX,
            "whatsapp": [{"name": p["name"], "phone": p["phone"]} for p in people[:automation.BROADCAST_MAX]],
            "history": [automation.broadcast_json(b) for b in workspace.broadcasts.all()[:10]],
        })

    def post(self, request, workspace_id):
        workspace, member = lead_access(request.user, workspace_id, roles=MANAGER_ROLES)
        subject, message, label = automation.clean_broadcast(request.data)
        emails = sorted({p["email"] for p in automation.audience(commerce_orders(member), workspace.pk, label) if p["email"]})
        record = automation.reserve_broadcast(workspace, subject, label, emails)
        audit.log(request, workspace, "customers.broadcast", "broadcast", record.id, subject, {"recipients": len(emails), "label": label or ""})
        run_after_response(automation.send_broadcast, workspace.pk, subject, message, emails)
        return Response(automation.broadcast_json(record), status=201)


# ---------------------------------------------------------------- public
def _live_card(key):
    card = resolve_card(key)
    if card is None or card_state(card) != "live":
        raise Http404
    return card


def _body(request):
    return request.data if isinstance(request.data, dict) else {}


class PublicLoyaltyCheckView(PublicBase):
    """POST {phone, opened_at, website_url}: the points balance for a phone, so the checkout can offer "Use my points". The answer has
    the same shape for every phone (balance 0 when unknown, loyalty off or the number is too short) and never carries a name."""

    throttle_classes = [PublicLoyaltyThrottle]

    def post(self, request, key):
        card = _live_card(key)
        data = _body(request)
        if lead_services.is_honeypot(data):
            return Response(loyalty.check_json(card, ""))
        lead_services.check_not_too_fast(data)
        return Response(loyalty.check_json(card, data.get("phone")))


class PublicBasketSaveView(PublicBase):
    """POST {email, items, consent, opened_at, website_url}: keep the basket and send it back to the buyer in one reminder. The answer
    is always the same, whether or not the address was kept (opted out, owner switched it off)."""

    throttle_classes = [PublicBasketThrottle]

    def post(self, request, key):
        card = _live_card(key)
        data = _body(request)
        ok = Response({"ok": True}, status=201)
        if lead_services.is_honeypot(data):
            return ok
        lead_services.check_not_too_fast(data)
        lead_services.check_consent(data)
        email = data.get("email")
        if not isinstance(email, str) or not email.strip():
            raise validation_error({"email": ["Enter your email address."]})
        try:
            EMAIL_OK.run_validation(email.strip())
        except DRFValidationError:
            raise validation_error({"email": ["Enter a valid email address."]})
        lines = order_services.clean_lines(data)
        lead_services.check_card_cap(card, request)
        if not extras.is_allowed(card, "products") or not loyalty.automation_of(card).basket_reminders_enabled:
            return ok
        if automation.opted_out(card.workspace_id, email):
            return ok
        order_services.basket_subtotal(card, data)  # the products are really on this card
        lang = card.language if card.language in ("en", "ar") else request_language(request)
        automation.save_basket(card, email, lines, lang)
        lead_services.count_for_cap(card, request)
        return ok


class PublicBasketRestoreView(PublicBase):
    """GET ?token=: the lines of a saved basket for the "back to my basket" link. A bad, old or foreign token is a plain 404."""

    throttle_classes = [PublicReadThrottle]

    def get(self, request, key):
        card = _live_card(key)
        basket = automation.basket_from_token(request.query_params.get("token"), card)
        if basket is None:
            raise Http404
        live = set(str(p) for p in Product.objects.filter(card=card, on=True, pk__in=[i["product_id"] for i in basket.items]).values_list("pk", flat=True))
        return Response({"items": [i for i in basket.items if i["product_id"] in live]})


def _page(title, message, token="", undo=False):
    form = ""
    if undo and token:
        form = (f'<form method="post"><input type="hidden" name="token" value="{escape(token, quote=True)}">'
                f'<input type="hidden" name="resubscribe" value="1"><button>Undo</button></form>')
    html = (
        f'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<title>{escape(title)}</title></head><body style="font-family:{settings.BRAND_FONT};color:{settings.BRAND_BLACK};">'
        f'<div style="max-width:460px;margin:12vh auto;padding:0 24px;"><h1 style="font-size:22px;">{escape(title)}</h1>'
        f'<p style="line-height:1.6;color:{settings.BRAND_MUTED};">{escape(message)}</p>{form}</div></body></html>'
    )
    return HttpResponse(html, content_type="text/html; charset=utf-8")


@method_decorator(csrf_exempt, name="dispatch")
class ShopUnsubscribeView(PublicBase):
    """GET public/shop/unsubscribe?token=: no more shop mail (basket reminders, follow-ups, offers) from this company to this address.
    POST does the same (one-click mail programs); POST with resubscribe=1 undoes it."""

    authentication_classes = []
    permission_classes = []
    throttle_classes = [PublicReadThrottle]

    def _apply(self, token, optout):
        who = automation.read_unsubscribe_token(token)
        if who is None:
            return False
        try:
            uuid.UUID(who[0])
        except ValueError:
            return False
        automation.set_optout(who[0], who[1], optout)
        return True

    def get(self, request):
        token = request.query_params.get("token", "")
        if not self._apply(token, True):
            return _page("This link is not valid", "It may be incomplete.")
        return _page("You are unsubscribed", "You will not get more messages from this shop.", token, undo=True)

    def post(self, request):
        data = _body(request)
        token = data.get("token") or request.query_params.get("token", "")
        again = str(data.get("resubscribe", "")) == "1"
        if not self._apply(token, not again):
            return _page("This link is not valid", "It may be incomplete.")
        if again:
            return _page("You are subscribed again", "You will get messages from this shop.")
        return _page("You are unsubscribed", "You will not get more messages from this shop.", token, undo=True)

