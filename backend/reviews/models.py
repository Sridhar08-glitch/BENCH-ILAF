"""A buyer's review of a delivered order: one per order, a 1 to 5 rating, a few words, and optional ratings of the products."""
import uuid

from django.db import models


class Review(models.Model):
    STATUSES = [("visible", "visible"), ("hidden", "hidden")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.OneToOneField("orders.Order", on_delete=models.CASCADE, related_name="review")
    # Like orders: when a card is deleted its reviews stay with the company.
    card = models.ForeignKey("cards.Card", null=True, blank=True, on_delete=models.SET_NULL, related_name="reviews")
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="reviews")
    rating = models.PositiveSmallIntegerField()
    title = models.CharField(max_length=60, blank=True, default="")
    text = models.CharField(max_length=600, blank=True, default="")
    # Only the first name is ever stored here, so nothing else can leak onto the public page.
    buyer_name = models.CharField(max_length=40, blank=True, default="")
    # {product_id: 1-5} for the products of the order the buyer chose to rate.
    product_ratings = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=8, choices=STATUSES, default="visible")
    owner_reply = models.CharField(max_length=400, blank=True, default="")
    replied_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["card", "status", "created_at"], name="reviews_card_status_idx"),
            models.Index(fields=["workspace", "created_at"], name="reviews_ws_created_idx"),
        ]

    def __str__(self):
        return f"{self.order_id} {self.rating}/5"
