"""Endpoints for digital goods and memberships.

Owner side (a person with a signed-in card): members-only posts, the members list (revoke, extend, resend, CSV), and the download rights
of an order (resend, revoke). Buyer side (no sign-in): the download link, the download on the order status page, and the members area.
A wrong, expired, used-up or revoked token always gets the same answer, so nobody can tell which links exist.
"""
import csv

from django.http import Http404, StreamingHttpResponse
from django.utils import timezone
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from cards.views_commerce import _card_for_write
from ilaf.errors import ApiError, validation_error
from ilaf.throttles import PublicDownloadThrottle
from ilaf.utils import clean_line, clean_multiline, iso
from leads.views import _csv_safe, _Echo
from operations import audit
from public.views import PublicBase
from public.views_commerce import _live_card
from workspaces.access import card_for_user
from workspaces.views_commerce import _open_order

from . import digital, private_files
from .models import DownloadGrant, MemberPost, Membership, Order

MAX_POSTS_PER_CARD = 200
MAX_MEMBERS_EXPORT = 50000


def not_found():
    return ApiError("not_found", "Not found.", 404)


# ---------------------------------------------------------------- members-only posts (owner)
def post_json(post):
    return {
        "id": str(post.id), "title": post.title, "body": post.body, "pinned": post.pinned, "file": private_files.file_json(post),
        "published_at": iso(post.published_at), "created_at": iso(post.created_at),
    }


def _post(card, post_id):
    post = MemberPost.objects.filter(card=card, pk=post_id).first()
    if post is None:
        raise not_found()
    return post


def clean_post(data, creating):
    if not isinstance(data, dict):
        raise validation_error({"non_field_errors": ["Send the post as an object."]})
    errors, out = {}, {}
    if creating or "title" in data:
        raw = data.get("title")
        try:
            title = clean_line(raw, 120) if isinstance(raw, str) else ""
        except DRFValidationError as exc:
            title = ""
            errors["title"] = [str(m) for m in exc.detail]
        if not title and "title" not in errors:
            errors["title"] = ["Give the post a title."]
        out["title"] = title
    if "body" in data or creating:
        raw = data.get("body") or ""
        if not isinstance(raw, str):
            errors["body"] = ["Must be text."]
        else:
            try:
                out["body"] = clean_multiline(raw, 5000)
            except DRFValidationError as exc:
                errors["body"] = [str(m) for m in exc.detail]
    if "pinned" in data:
        if isinstance(data["pinned"], bool):
            out["pinned"] = data["pinned"]
        else:
            errors["pinned"] = ["Must be true or false."]
    if errors:
        raise validation_error(errors)
    return out


class MemberPostsView(APIView):
    def get(self, request, card_id):
        card, _ = card_for_user(request.user, card_id)
        return Response([post_json(p) for p in MemberPost.objects.filter(card=card)])

    def post(self, request, card_id):
        card, _ = _card_for_write(request, card_id)
        if MemberPost.objects.filter(card=card).count() >= MAX_POSTS_PER_CARD:
            raise validation_error({"title": ["A card can hold up to 200 members-only posts. Remove one first."]})
        post = MemberPost.objects.create(card=card, **clean_post(request.data, creating=True))
        return Response(post_json(post), status=201)


class MemberPostDetailView(APIView):
    def patch(self, request, card_id, post_id):
        card, _ = _card_for_write(request, card_id)
        post = _post(card, post_id)
        for name, value in clean_post(request.data, creating=False).items():
            setattr(post, name, value)
        post.save()
        return Response(post_json(post))

    def delete(self, request, card_id, post_id):
        card, _ = _card_for_write(request, card_id)
        post = _post(card, post_id)
        if post.file:
            post.file.storage.delete(post.file.name)
        post.delete()
        return Response(status=204)


class MemberPostFileView(APIView):
    parser_classes = [MultiPartParser]

    def post(self, request, card_id, post_id):
        card, _ = _card_for_write(request, card_id)
        post = _post(card, post_id)
        private_files.replace_file(post, request.FILES.get("file"))
        return Response(post_json(post))

    def delete(self, request, card_id, post_id):
        card, _ = _card_for_write(request, card_id)
        post = _post(card, post_id)
        if post.file:
            private_files.drop_file(post)
        return Response(post_json(post))


# ---------------------------------------------------------------- the members list (owner)
class MembershipsView(APIView):
    def get(self, request, card_id):
        card, _ = card_for_user(request.user, card_id)
        rows = Membership.objects.filter(card=card).order_by("-ends_at", "-created_at")[:2000]
        return Response([digital.membership_json(r) for r in rows])


class MembershipDetailView(APIView):
    """PATCH {"action": "revoke" | "extend" | "resend"}: take the access away, add 30 days (noted in the audit log), or send a new link."""

    def patch(self, request, card_id, member_id):
        card, _ = _card_for_write(request, card_id)
        row = Membership.objects.filter(card=card, pk=member_id).first()
        if row is None:
            raise not_found()
        data = request.data if isinstance(request.data, dict) else {}
        action = data.get("action")
        if action == "revoke":
            digital.revoke_membership(row)
        elif action == "extend":
            old_end = row.ends_at
            digital.extend_membership(row)
            audit.log(
                request, card.workspace, "membership.extended", "membership", row.id, row.name or row.email,
                {"days": digital.EXTEND_DAYS, "from": iso(old_end), "to": iso(row.ends_at), "note": "Extended by hand by the owner"},
            )
        elif action == "resend":
            if not digital.resend_membership(row):
                raise validation_error({"action": ["This member has no e-mail address, or the access was revoked."]})
        else:
            raise validation_error({"action": ["Choose revoke, extend or resend."]})
        if action == "revoke":
            audit.log(request, card.workspace, "membership.revoked", "membership", row.id, row.name or row.email)
        return Response(digital.membership_json(row))


MEMBERS_CSV_HEADER = ["name", "phone", "email", "starts_at", "ends_at", "status", "days_left"]


class MembershipsExportView(APIView):
    def get(self, request, card_id):
        card, _ = card_for_user(request.user, card_id)
        qs = Membership.objects.filter(card=card).order_by("-ends_at", "-created_at")[:MAX_MEMBERS_EXPORT]
        writer = csv.writer(_Echo())

        def lines():
            yield "﻿" + writer.writerow(MEMBERS_CSV_HEADER)
            for row in qs.iterator(chunk_size=500):
                yield writer.writerow([
                    _csv_safe(row.name), _csv_safe(row.phone), _csv_safe(row.email), iso(row.starts_at), iso(row.ends_at), row.state,
                    digital.days_left(row),
                ])

        audit.log(request, card.workspace, "membership.exported", "memberships", "", card.name or "")
        response = StreamingHttpResponse(lines(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="members.csv"'
        response["Cache-Control"] = "no-store"
        return response


# ---------------------------------------------------------------- download rights of an order (owner)
class OrderGrantActionView(APIView):
    """POST .../orders/<order>/downloads/<grant>/resend or /revoke."""

    def post(self, request, workspace_id, order_id, grant_id, action):
        workspace, _, order = _open_order(request, workspace_id, order_id)
        grant = DownloadGrant.objects.select_related("product", "order").filter(order=order, pk=grant_id).first()
        if grant is None:
            raise Http404
        if action == "revoke":
            digital.revoke_grant(grant)
        elif order.status == "cancelled" or order.payment_status == "refunded":
            raise validation_error({"action": ["A cancelled or refunded order cannot get its download again."]})
        elif not digital.resend_grant(grant):
            raise validation_error({"action": ["This order has no e-mail address. Ask the buyer for one in the note, or give the file another way."]})
        audit.log(request, workspace, f"order.download_{action}", "order", order.id, order.number, {"product": str(grant.product_id)})
        return Response(digital.grant_json(grant))


# ---------------------------------------------------------------- the buyer's download
class PublicDownloadView(PublicBase):
    throttle_classes = [PublicDownloadThrottle]

    def get(self, request, token):
        grant = digital.grant_by_token(token)
        if grant is None or grant.state != "ready" or not grant.product.file:
            raise not_found()
        if not digital.take_download(grant):
            raise not_found()
        return private_files.stream(grant.product)


class PublicDownloadInfoView(PublicBase):
    """What the download page shows before the buyer presses the button. Does not count as a download."""

    throttle_classes = [PublicDownloadThrottle]

    def get(self, request, token):
        grant = digital.grant_by_token(token)
        if grant is None or grant.state != "ready" or not grant.product.file:
            raise not_found()
        product = grant.product
        return Response({
            "title": product.title, "file_name": product.file_name, "file_size": product.file_size,
            "downloads_left": max(0, grant.max_downloads - grant.downloads), "expires_at": iso(grant.expires_at),
            "shop": grant.order.card.name if grant.order.card_id else grant.order.card_name,
        })


class PublicOrderDownloadView(PublicBase):
    """The same download from the order status page: the order number and the phone number take the place of the token."""

    throttle_classes = [PublicDownloadThrottle]

    def get(self, request, number, grant_id):
        from .services import phones_match

        order = Order.objects.filter(number=str(number).strip().upper()).first()
        if order is None or not phones_match(order.customer_phone, request.query_params.get("phone") or ""):
            raise not_found()
        grant = DownloadGrant.objects.select_related("product", "order").filter(order=order, pk=grant_id).first()
        if grant is None or grant.state != "ready" or not grant.product.file or not digital.take_download(grant):
            raise not_found()
        return private_files.stream(grant.product)


# ---------------------------------------------------------------- the members area
def _member_or_404(key, data):
    card = _live_card(key)
    token = data.get("token") if isinstance(data, dict) else None
    membership = digital.membership_by_token(card, token)
    if membership is None:
        raise not_found()
    return card, membership


class PublicMemberAreaView(PublicBase):
    """POST {"token"} -> the posts, newest first (pinned ones on top), for a live membership; only the state for an expired one."""

    throttle_classes = [PublicDownloadThrottle]

    def post(self, request, key):
        card, membership = _member_or_404(key, request.data)
        live = membership.ends_at > timezone.now()
        body = {
            "state": "active" if live else "expired", "card_name": card.name, "card_code": card.public_code, "name": membership.name,
            "ends_at": iso(membership.ends_at), "days_left": digital.days_left(membership), "posts": [],
        }
        if live:
            body["posts"] = [
                {
                    "id": str(p.id), "title": p.title, "body": p.body, "pinned": p.pinned, "published_at": iso(p.published_at),
                    "file": private_files.file_json(p),
                }
                for p in MemberPost.objects.filter(card=card)
            ]
        return Response(body)


class PublicMemberFileView(PublicBase):
    throttle_classes = [PublicDownloadThrottle]

    def post(self, request, key, post_id):
        card, membership = _member_or_404(key, request.data)
        if membership.ends_at <= timezone.now():
            raise not_found()
        post = MemberPost.objects.filter(card=card, pk=post_id).first()
        if post is None or not post.file:
            raise not_found()
        return private_files.stream(post)
