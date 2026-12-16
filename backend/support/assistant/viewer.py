"""Who is asking: the assistant reads only the role and the plan, never the person's data."""
from dataclasses import dataclass

from workspaces.models import Member


@dataclass(frozen=True)
class Viewer:
    signed_in: bool = False
    user_id: int | None = None
    email_verified: bool = True
    role: str = "visitor"  # visitor, "" (signed in without a workspace), owner, admin, employee
    kind: str = ""  # personal, company or "" (no workspace)
    enterprise: bool = False

    @property
    def plan_kind(self):
        if not self.signed_in or not self.kind:
            return ""
        if self.kind == "company":
            return "enterprise" if self.enterprise else "company"
        return "personal"

    @property
    def is_manager(self):
        return self.role in ("owner", "admin")

    @property
    def group(self):
        """The word that picks the default quick replies."""
        if not self.signed_in:
            return "visitor"
        if self.role == "employee":
            return "employee"
        if self.kind == "company" and self.is_manager:
            return "manager"
        return "personal"


VISITOR = Viewer()


def _member(user, workspace_id):
    rows = Member.objects.filter(user=user, status="active", workspace__deleted_at__isnull=True).select_related("workspace")
    if workspace_id:
        try:
            member = rows.filter(workspace_id=workspace_id).first()
        except (ValueError, Exception):
            member = None
        if member is not None:
            return member
    # no (valid) workspace named: the person's own personal workspace, else their first company
    ordered = sorted(rows, key=lambda m: (m.workspace.kind != "personal", m.workspace.created_at, str(m.id)))
    return ordered[0] if ordered else None


def viewer_for(request, workspace_id=None):
    from billing.services import enterprise_allowed

    user = getattr(request, "user", None)
    if user is None or not getattr(user, "is_authenticated", False):
        return VISITOR
    member = _member(user, workspace_id)
    if member is None:
        return Viewer(signed_in=True, user_id=user.pk, email_verified=bool(user.email_verified), role="", kind="")
    ws = member.workspace
    enterprise = ws.kind == "company" and enterprise_allowed(ws)
    return Viewer(
        signed_in=True, user_id=user.pk, email_verified=bool(user.email_verified), role=member.role, kind=ws.kind, enterprise=enterprise,
    )
