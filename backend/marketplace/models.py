"""The public marketplace of shops: an opt-in listing of a shop's public card. See marketplace.services for the eligibility rules."""
from django.conf import settings
from django.db import models
from django.utils import timezone


class ShopListing(models.Model):
    card = models.OneToOneField("cards.Card", on_delete=models.CASCADE, related_name="shop_listing")
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="shop_listings")
    # The owner's opt-in. A row with enabled=False keeps what the owner typed.
    enabled = models.BooleanField(default=False)
    category = models.CharField(max_length=40, blank=True, default="")
    tagline = models.CharField(max_length=160, blank=True, default="")
    city = models.CharField(max_length=100, blank=True, default="")
    country = models.CharField(max_length=8, blank=True, default="")
    # Set by our team: the shop stays out of the marketplace and the owner cannot bring it back.
    hidden_by_staff = models.BooleanField(default=False)
    hidden_note = models.CharField(max_length=300, blank=True, default="")
    hidden_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    hidden_at = models.DateTimeField(null=True, blank=True)
    # Chosen by our team only (never sold): the "Featured" row of the marketplace shows up to 6 of them.
    featured = models.BooleanField(default=False)
    featured_at = models.DateTimeField(null=True, blank=True)
    # True while the card's plan is not live or does not include the store: refreshed on save and hourly by `refresh_marketplace`.
    paused = models.BooleanField(default=False)
    # Lower-cased, Arabic-normalised text of the shop name, tagline and product titles (refreshed on save and hourly).
    search_text = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    last_activity_at = models.DateTimeField(default=timezone.now)

    class Meta:
        indexes = [
            models.Index(fields=["enabled", "hidden_by_staff", "paused", "category"], name="mkt_listing_state_idx"),
            models.Index(fields=["featured", "featured_at"], name="mkt_listing_featured_idx"),
        ]

    def __str__(self):
        return f"Shop listing of {self.card_id}"
