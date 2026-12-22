"""Owner-only single sign-on settings: GET, PUT, DELETE workspaces/{id}/sso and POST workspaces/{id}/sso/test."""
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from billing.services import require_enterprise
from ilaf.errors import ApiError, validation_error

from . import sso
from .access import get_workspace_and_member
from .models import SsoConnection


class SsoSerializer(serializers.Serializer):
    issuer = serializers.CharField(max_length=300, required=False, allow_blank=True)
    client_id = serializers.CharField(max_length=300, required=False, allow_blank=True)
    client_secret = serializers.CharField(max_length=500, required=False, allow_blank=True, trim_whitespace=True)
    domains = serializers.ListField(child=serializers.CharField(max_length=253), required=False, max_length=sso.MAX_DOMAINS)
    enabled = serializers.BooleanField(required=False)
    jit_provisioning = serializers.BooleanField(required=False)
    enforce = serializers.BooleanField(required=False)
    allow_upn_fallback = serializers.BooleanField(required=False)


def _owner(request, workspace_id):
    ws, member = get_workspace_and_member(request.user, workspace_id, ("owner",))
    if ws.kind != "company":
        raise validation_error({"issuer": ["Single sign-on is only available on company workspaces."]})
    return ws


class SsoView(APIView):
    def get(self, request, workspace_id):
        ws = _owner(request, workspace_id)
        return Response(sso.connection_json(ws, SsoConnection.objects.filter(workspace=ws).first()))

    def put(self, request, workspace_id):
        ws = _owner(request, workspace_id)
        ser = SsoSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        conn = sso.save_connection(request, ws, ser.validated_data)
        return Response(sso.connection_json(ws, conn))

    def delete(self, request, workspace_id):
        ws = _owner(request, workspace_id)
        sso.delete_connection(request, ws)
        return Response(status=204)


class SsoTestView(APIView):
    def post(self, request, workspace_id):
        ws = _owner(request, workspace_id)
        require_enterprise(ws)
        conn = SsoConnection.objects.filter(workspace=ws).first()
        if conn is None:
            raise ApiError("not_found", "Not found.", 404)
        return Response({**sso.check_connection(conn), "connection": sso.connection_json(ws, conn)})


class SsoIdentitiesView(APIView):
    """GET the members with their single sign-on link status."""

    def get(self, request, workspace_id):
        ws = _owner(request, workspace_id)
        return Response(sso.identities_json(ws))


class SsoIdentityView(APIView):
    """DELETE forgets one person's remembered provider id (a legitimate change of account at the provider)."""

    def delete(self, request, workspace_id, user_id):
        ws = _owner(request, workspace_id)
        sso.reset_identity(request, ws, user_id)
        return Response(status=204)
