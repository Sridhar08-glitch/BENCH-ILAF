"""The people network: an opt-in listing of cards (Discover, Trending), connection requests, blocks, reports, chat and the
append-only event table that long-polling reads. Everything here sits behind the `network` feature switch (see network.services)."""
from django.conf import settings
from django.db import models
from django.db.models import Q

INDUSTRIES = [
    "technology", "finance", "healthcare", "real-estate", "retail", "hospitality", "media", "education", "construction", "logistics",
    "energy", "legal", "consulting", "marketing", "government", "nonprofit", "manufacturing", "creative", "sports", "other",
]


class CardListing(models.Model):
    """The opt-in listing of one card. A new card has no row; a row with `listed=False` keeps what the owner typed."""

    STATES = [("ok", "ok"), ("hidden", "hidden")]

    card = models.OneToOneField("cards.Card", on_delete=models.CASCADE, related_name="network_listing")
    listed = models.BooleanField(default=False)
    industry = models.CharField(max_length=24, blank=True, default="")
    city = models.CharField(max_length=60, blank=True, default="")
    country = models.CharField(max_length=2, blank=True, default="")
    headline = models.CharField(max_length=120, blank=True, default="")
    tags = models.JSONField(default=list, blank=True)
    # "hidden" is set by our team: the card stays out of Discover and the owner cannot bring it back.
    state = models.CharField(max_length=6, choices=STATES, default="ok")
    hidden_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    hidden_at = models.DateTimeField(null=True, blank=True)
    hidden_note = models.CharField(max_length=300, blank=True, default="")
    # True while the card's plan is not live: refreshed hourly by `refresh_trending`, so Discover needs no billing lookup per row.
    paused = models.BooleanField(default=False)
    # Lower-cased, Arabic-normalised text of the card name, title, company, headline and tags (refreshed on save and hourly).
    search_text = models.TextField(blank=True, default="")
    listed_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=["listed", "state", "listed_at"]),
            models.Index(fields=["listed", "state", "industry"]),
        ]


class TrendingEntry(models.Model):
    """One row of the hourly trending table (replaced as a whole by `refresh_trending`)."""

    PERIODS = [("week", "week"), ("month", "month")]

    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="trending_entries")
    period = models.CharField(max_length=5, choices=PERIODS)
    score = models.FloatField(default=0)
    rank = models.PositiveIntegerField()
    computed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["card", "period"], name="one_trending_row_per_card_period")]
        indexes = [models.Index(fields=["period", "rank"])]


class Connection(models.Model):
    STATUSES = [
        ("pending", "pending"), ("accepted", "accepted"), ("declined", "declined"), ("cancelled", "cancelled"),
        # An accepted connection that one side ended or that a block ended. Kept (with its messages) for moderation.
        ("removed", "removed"),
    ]
    ACTIVE = ("pending", "accepted")

    requester = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="network_sent")
    target = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="network_received")
    requester_card = models.ForeignKey("cards.Card", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    target_card = models.ForeignKey("cards.Card", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    status = models.CharField(max_length=10, choices=STATUSES, default="pending")
    message = models.CharField(max_length=300, blank=True, default="")
    # The two user ids in sorted order: makes "one active connection per pair of people" a database rule, whoever asked first.
    pair_key = models.CharField(max_length=73, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["pair_key"], condition=Q(status__in=("pending", "accepted")), name="one_active_connection_per_pair"),
        ]
        indexes = [
            models.Index(fields=["requester", "status", "created_at"]),
            models.Index(fields=["target", "status"]),
        ]

    @staticmethod
    def make_pair_key(a, b):
        first, second = sorted((str(a), str(b)))
        return f"{first}|{second}"


class Block(models.Model):
    blocker = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="network_blocks")
    blocked = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="network_blocked_by")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["blocker", "blocked"], name="one_block_per_pair")]


class Conversation(models.Model):
    connection = models.OneToOneField(Connection, on_delete=models.CASCADE, related_name="conversation")
    last_message_at = models.DateTimeField(null=True, blank=True)
    last_message_id = models.BigIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["-last_message_at"])]


class Message(models.Model):
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="network_messages_sent")
    body = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    read_at = models.DateTimeField(null=True, blank=True)
    # The sender removed it (or the sender's account was erased): the other side sees "message removed", the text is gone.
    deleted = models.BooleanField(default=False)

    class Meta:
        indexes = [models.Index(fields=["conversation", "id"]), models.Index(fields=["sender", "created_at"])]


class Report(models.Model):
    KINDS = [("message", "message"), ("profile", "profile")]
    REASONS = [("spam", "spam"), ("harassment", "harassment"), ("fake", "fake"), ("inappropriate", "inappropriate"), ("other", "other")]
    STATUSES = [("open", "open"), ("dismissed", "dismissed"), ("actioned", "actioned")]

    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    kind = models.CharField(max_length=8, choices=KINDS)
    message = models.ForeignKey(Message, null=True, blank=True, on_delete=models.SET_NULL, related_name="reports")
    target_user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="network_reports")
    card = models.ForeignKey("cards.Card", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reason = models.CharField(max_length=14, choices=REASONS)
    note = models.CharField(max_length=500, blank=True, default="")
    # The reported message and up to 10 messages before it, copied when the report is made: staff see this and nothing else of
    # the conversation, and it stays even if the sender removes the message afterwards.
    snapshot = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=10, choices=STATUSES, default="open")
    handled_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    handled_at = models.DateTimeField(null=True, blank=True)
    handled_action = models.CharField(max_length=20, blank=True, default="")
    handled_note = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["status", "created_at"])]


class NetworkEvent(models.Model):
    """Append-only: one row per thing a person's open app should hear about. The auto id IS the long-poll cursor."""

    id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    type = models.CharField(max_length=20)
    payload = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["user", "id"]), models.Index(fields=["type", "created_at"])]
