"""Company single sign-on: start (e-mail -> provider URL) and callback (code + state -> tokens). The flow is explained in
workspaces/sso.py. The provider sends the browser to the web app, which posts the code here (same design as Google sign-in)."""
from django.utils import timezone
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.throttles import SsoAuthThrottle
from operations import audit
from security import services as security
from workspaces import sso

from .services import sign_in_blocker, tokens_for
from .views import user_json


def _body(request):
    return request.data if isinstance(request.data, dict) else {}


class SsoStartView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [SsoAuthThrottle]

    def post(self, request):
        data = _body(request)
        return Response({"authorize_url": sso.start_login(str(data.get("email") or ""), data.get("binding") or "")})


class SsoCallbackView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [SsoAuthThrottle]

    def post(self, request):
        data = _body(request)
        conn, claims = sso.complete_login(data.get("code"), data.get("state"), data.get("binding") or "")
        user, member, created = sso.resolve_member(conn, claims, request)
        blocker = sign_in_blocker(user)
        if blocker is not None:
            raise blocker
        audit.log(
            request, conn.workspace, "sso.signed_in", "member", member.id, user.email,
            {"first_time": created or member.joined_at is not None and (timezone.now() - member.joined_at).total_seconds() < 5},
            actor=user,
        )
        gate = security.sign_in_gate(request, user, "sso", data)
        if gate is not None:
            return Response(gate)
        return Response({"user": user_json(user, request), **tokens_for(user, request, "sso")}, status=201 if created else 200)
