"""Business proposals between two connected people (see network.models.Connection)."""
from django.conf import settings
from django.db import models
from django.db.models import Q


class PartnershipProposal(models.Model):
    KINDS = [("partnership", "partnership"), ("referral", "referral"), ("supplier", "supplier"), ("distribution", "distribution")]
    STATUSES = [("pending", "pending"), ("accepted", "accepted"), ("declined", "declined"), ("withdrawn", "withdrawn")]

    from_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="proposals_sent")
    to_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="proposals_received")
    from_card = models.ForeignKey("cards.Card", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    to_card = models.ForeignKey("cards.Card", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    title = models.CharField(max_length=120)
    message = models.TextField(blank=True, default="")
    kind = models.CharField(max_length=12, choices=KINDS, default="partnership")
    status = models.CharField(max_length=10, choices=STATUSES, default="pending")
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["from_user", "to_user", "kind"], condition=Q(status="pending"), name="one_pending_proposal_per_pair_kind"),
        ]
        indexes = [models.Index(fields=["to_user", "status"]), models.Index(fields=["from_user", "status"])]
