"""Reviews: the buyer writes one for a delivered order (public), the card's owner reads, answers and hides them."""
from django.http import Http404
from django.utils import timezone
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from cards.slugs import resolve_card
from ilaf.errors import validation_error
from ilaf.throttles import PublicReviewThrottle
from ilaf.utils import clean_multiline, run_after_response
from leads import services as lead_services
from leads.views import lead_access
from notify import owner_mail
from operations import audit
from orders import services as order_services
from orders.models import Order
from public.views import PublicBase, card_state
from workspaces.access import commerce_orders

from . import services
from .models import Review

FILTERS = ("all", "visible", "hidden", "needs_reply")


class PublicReviewView(PublicBase):
    """The buyer rates a delivered order with the number and the phone they ordered with. One review per order: a second
    submit changes it for 7 days after it was written, then it is refused."""

    throttle_classes = [PublicReviewThrottle]

    def post(self, request, number):
        data = request.data if isinstance(request.data, dict) else {}
        if lead_services.is_honeypot(data):
            return Response({"ok": True}, status=201)  # a bot filled the hidden field: pretend it worked, store nothing
        order = Order.objects.select_related("card").filter(number=str(number).strip().upper()).first()
        phone = data.get("phone")
        if order is None or not isinstance(phone, str) or not order_services.phones_match(order.customer_phone, phone):
            raise Http404
        lead_services.check_not_too_fast(data)
        if order.status != "delivered":
            raise validation_error({"order": ["You can rate an order once it was delivered."]})
        fields = services.clean_review(order, data)
        review = Review.objects.filter(order=order).first()
        if review is not None:
            if not services.can_edit(review):
                raise validation_error({"order": ["This review can no longer be changed."]})
            for name, value in fields.items():
                setattr(review, name, value)
            review.save(update_fields=list(fields) + ["updated_at"])
            return Response({"review": services.buyer_json(review)})
        review = Review.objects.create(
            order=order, card=order.card, workspace_id=order.workspace_id, buyer_name=services.first_name(order.customer_name), **fields,
        )
        run_after_response(owner_mail.notify_new_review, review.pk)
        return Response({"review": services.buyer_json(review)}, status=201)


class PublicReviewsView(PublicBase):
    """The latest visible reviews of a live card and its average."""

    def get(self, request, key):
        card = resolve_card(key)
        if card is None or card_state(card) != "live":
            raise Http404
        return Response(services.public_list(card))


# ---------------------------------------------------------------- the owner
def scoped_reviews(member):
    """The reviews of the orders this member may see (same rule as the orders)."""
    return Review.objects.filter(order__in=commerce_orders(member)).select_related("order", "card")


class ReviewsView(APIView):
    def get(self, request, workspace_id):
        _, member = lead_access(request.user, workspace_id)
        qs = scoped_reviews(member)
        summary = services.summary(qs)
        mode = request.query_params.get("filter") or "all"
        if mode not in FILTERS:
            raise validation_error({"filter": ["Choose all, visible, hidden or needs_reply."]})
        if mode == "visible":
            qs = qs.filter(status="visible")
        elif mode == "hidden":
            qs = qs.filter(status="hidden")
        elif mode == "needs_reply":
            qs = qs.filter(status="visible", owner_reply="")
        try:
            page = max(1, int(request.query_params.get("page", 1)))
        except (TypeError, ValueError):
            raise validation_error({"page": ["Must be a number."]})
        size = 25
        count = qs.count()
        rows = qs.order_by("-created_at", "-id")[(page - 1) * size: page * size]
        return Response({
            "count": count, "page": page, "pages": max(1, (count + size - 1) // size), "summary": summary,
            "results": [services.owner_json(r) for r in rows],
        })


class ReviewDetailView(APIView):
    def patch(self, request, workspace_id, review_id):
        workspace, member = lead_access(request.user, workspace_id)
        review = scoped_reviews(member).filter(pk=review_id).first()
        if review is None:
            raise Http404
        data = request.data if isinstance(request.data, dict) else {}
        if not any(k in data for k in ("reply", "status")):
            raise validation_error({"reply": ["Send a reply or a status."]})
        errors, fields = {}, []
        if "status" in data:
            if data["status"] not in ("visible", "hidden"):
                errors["status"] = ["Choose visible or hidden."]
            elif data["status"] != review.status:
                review.status = data["status"]
                fields.append("status")
        if "reply" in data:
            raw = data["reply"]
            if raw is None:
                raw = ""
            try:
                if not isinstance(raw, str):
                    raise DRFValidationError(["Must be text."])
                reply = clean_multiline(raw, 400)
            except DRFValidationError as exc:
                errors["reply"] = [str(m) for m in exc.detail]
            else:
                if reply != review.owner_reply:
                    review.owner_reply = reply
                    review.replied_at = timezone.now() if reply else None
                    fields += ["owner_reply", "replied_at"]
        if errors:
            raise validation_error(errors)
        if fields:
            review.save(update_fields=fields + ["updated_at"])
            audit.log(request, workspace, "review.updated", "review", review.id, review.order.number, {"fields": [f for f in fields if f != "replied_at"]})
        return Response(services.owner_json(review))
