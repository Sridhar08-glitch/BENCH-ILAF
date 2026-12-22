"""Browser push subscriptions, what a person wants to be told about, and the daily summary log."""
from django.conf import settings
from django.db import models


class PushSubscription(models.Model):
    """One browser that agreed to push notifications. A dead endpoint (the push service answers 404 or 410) is deleted."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="push_subscriptions")
    endpoint = models.TextField()
    endpoint_hash = models.CharField(max_length=64, unique=True)
    p256dh = models.CharField(max_length=128)
    auth = models.CharField(max_length=64)
    user_agent = models.CharField(max_length=300, blank=True)
    label = models.CharField(max_length=80, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_success_at = models.DateTimeField(null=True, blank=True)
    last_failure_at = models.DateTimeField(null=True, blank=True)
    failure_count = models.PositiveIntegerField(default=0)


class NotificationPrefs(models.Model):
    """What a person is told about. Push alerts also need a subscribed browser; the daily summary is off until asked for."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notification_prefs")
    push_leads = models.BooleanField(default=True)
    push_support = models.BooleanField(default=True)
    daily_summary = models.BooleanField(default=False)
    # An e-mail for a new connection request in the people network (off until asked for).
    network_email = models.BooleanField(default=False)
    # IANA name such as "Asia/Qatar"; empty means Asia/Qatar. Set from the browser when the summary is switched on.
    timezone = models.CharField(max_length=40, blank=True, default="")
    # The local date of the last summary sent, which makes the daily command safe to run any number of times.
    last_summary_date = models.DateField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class AlertPreference(models.Model):
    """The e-mail alerts one person wants in one workspace. No row means the defaults: lead alerts on for the person's own
    cards, milestones on, view spikes off, and no company-wide lead alerts."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="+")
    lead_email = models.BooleanField(default=True)
    # Owners and admins of a company: also hear about the other company leads they are allowed to see.
    lead_email_all = models.BooleanField(default=False)
    milestone_email = models.BooleanField(default=True)
    spike_email = models.BooleanField(default=False)
    # An e-mail to the owner for each new order and each new event registration.
    order_email = models.BooleanField(default=True)
    event_email = models.BooleanField(default=True)
    # An e-mail to the owner when a buyer leaves a review.
    review_email = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "workspace"], name="one_alert_preference")]


class LeadAlertState(models.Model):
    """Rate limit of the lead alert for one person and one card: one mail per 5 minutes, the leads that arrive in between wait
    here as a count and go out as "N new leads"."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="+")
    last_sent_at = models.DateTimeField(null=True, blank=True)
    pending = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "card"], name="one_lead_alert_state")]


class MilestoneLog(models.Model):
    """A view milestone a card has reached. The unique key means one e-mail per card and milestone, ever. A milestone passed
    over (a jump from 90 to 600 views) is logged too with `mailed=False`, so it is never mailed late."""

    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="+")
    milestone = models.PositiveIntegerField()
    mailed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["card", "milestone"], name="one_milestone_per_card")]


class SpikeLog(models.Model):
    """A day with a view spike that was already mailed about: at most one per card per day."""

    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="+")
    day = models.DateField()
    views = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["card", "day"], name="one_spike_per_card_day")]


class InAppNotice(models.Model):
    """A short in-app notification (the bell): no text is stored, the app words it from `kind` and `data` in the person's language."""

    KINDS = [("network_request", "network_request"), ("network_message", "network_message"), ("network_accepted", "network_accepted"),
             ("partnership", "partnership")]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="in_app_notices")
    kind = models.CharField(max_length=20, choices=KINDS)
    data = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["user", "-id"]), models.Index(fields=["user", "kind", "created_at"])]
