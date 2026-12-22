"""Partnership proposals. Behind the same `network` switch as the people network (404 while off, 403 for a banned person)."""
from rest_framework.response import Response

from billing.features import require_user_feature
from ilaf.errors import validation_error
from network.views import NetworkView, body_of

from . import services


def _need_partnerships(request):
    require_user_feature(request.user, "partnerships")  # a plan feature (billing.features)


class ProposalsView(NetworkView):
    """GET partnerships?box=received|sent&status=pending|accepted|declined|withdrawn. POST: send a proposal."""

    def get(self, request):
        _need_partnerships(request)
        box = request.query_params.get("box") or "received"
        if box not in ("received", "sent"):
            raise validation_error({"box": ["Choose received or sent."]})
        status = request.query_params.get("status") or ""
        if status and status not in services.STATUSES:
            raise validation_error({"status": ["Choose pending, accepted, declined or withdrawn."]})
        rows = services.listing(request.user, box, status)
        return Response({"results": [services.proposal_json(p, request.user, request) for p in rows]})

    def post(self, request):
        _need_partnerships(request)
        proposal = services.send(request.user, body_of(request))
        proposal = services.find(request.user, proposal.pk)
        return Response(services.proposal_json(proposal, request.user, request), status=201)


class ProposalRespondView(NetworkView):
    """POST partnerships/{id}/respond with {"action": "accept" | "decline"}."""

    def post(self, request, proposal_id):
        _need_partnerships(request)
        proposal = services.find(request.user, proposal_id)
        proposal = services.respond(request.user, proposal, body_of(request).get("action"))
        return Response(services.proposal_json(proposal, request.user, request))


class ProposalWithdrawView(NetworkView):
    """POST partnerships/{id}/withdraw (the sender, while it is pending)."""

    def post(self, request, proposal_id):
        proposal = services.find(request.user, proposal_id)
        proposal = services.withdraw(request.user, proposal)
        return Response(services.proposal_json(proposal, request.user, request))
