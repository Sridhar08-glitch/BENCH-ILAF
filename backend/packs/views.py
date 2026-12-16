"""The public list of company packs: anyone can browse, the answer says whether the asking person's workspace may use them."""
import uuid

from django.db.models import Prefetch
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.throttles import PublicReadThrottle
from workspaces.models import Workspace

from . import services
from .models import CompanyPack, PackDesign, PackGrant


class CompanyPacksView(APIView):
    """GET company-packs?workspace_id=<uuid> (sign-in optional).

    Only packs that are live and have at least one design that is ready and enabled are listed. `can_use` is null without a
    workspace_id; with one it says whether this person may put the pack on a card of that workspace, and `reason` why."""

    permission_classes = [AllowAny]
    throttle_classes = [PublicReadThrottle]

    def get(self, request):
        user = request.user if request.user and request.user.is_authenticated else None
        raw = request.query_params.get("workspace_id")
        asked = bool(raw)
        packs = list(
            CompanyPack.objects.filter(enabled=True).exclude(approval_note="").exclude(approved_at=None).prefetch_related(
                Prefetch("designs", queryset=PackDesign.objects.filter(ready=True, enabled=True).order_by("sort_order", "key"))
            )
        )
        packs = [p for p in packs if p.designs.all()]

        decide = None
        if asked:
            workspace = None
            try:
                workspace = Workspace.objects.filter(id=uuid.UUID(str(raw)), kind="company").first()
            except ValueError:
                pass
            decide = self.decider(user, workspace, packs)

        out = []
        for pack in packs:
            body = services.public_pack_json(pack, list(pack.designs.all()))
            if decide is None:
                body["can_use"], body["reason"] = None, ("signed_out" if user is None else "no_workspace")
            else:
                body["can_use"], body["reason"] = decide(pack)
            out.append(body)
        response = Response({"packs": out})
        # Nothing here is personal; the only per-viewer part is can_use/reason, so only the plain list may be shared by caches.
        response["Cache-Control"] = "public, max-age=300" if (user is None and not asked) else "private, max-age=60"
        return response

    @staticmethod
    def decider(user, workspace, packs):
        """pack -> (can_use, reason), with the person's membership, the grants and the verified domains looked up once."""
        if user is None:
            return lambda pack: (False, "signed_out")
        if workspace is None:
            return lambda pack: (False, "not_member")
        if services.active_member(user, workspace) is None:
            return lambda pack: (False, "not_member")
        granted = set(PackGrant.objects.filter(workspace=workspace, pack__in=packs).values_list("pack_id", flat=True))
        domains = {d.lower() for d in services._verified_domains(workspace)}

        def decide(pack):
            if not services.is_live(pack):
                return False, "member"
            if pack.id in granted:
                return True, "granted"
            if domains & {d.lower() for d in (pack.domains or [])}:
                return True, "domain"
            return False, "member"

        return decide
