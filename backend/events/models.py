"""Events a company or a person hosts, and the people who register for them from the public page."""
import uuid

from django.conf import settings
from django.db import models


class Event(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="events")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    title = models.CharField(max_length=140)
    description = models.TextField(blank=True, default="")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField(null=True, blank=True)
    # The event's own time zone (IANA name): the public page and the cards show its times in this zone, not in UTC.
    timezone = models.CharField(max_length=64, default="Asia/Qatar")
    location = models.CharField(max_length=160, blank=True, default="")
    city = models.CharField(max_length=60, blank=True, default="")
    country = models.CharField(max_length=2, blank=True, default="")
    # Public events show on the public pages and take registrations; a private one is only a note for the owners.
    public = models.BooleanField(default=True)
    capacity = models.PositiveIntegerField(null=True, blank=True)
    # The last thank-you mail to the registrants: when it went out and to how many people (one per 24 hours).
    follow_up_sent_at = models.DateTimeField(null=True, blank=True)
    follow_up_count = models.PositiveIntegerField(default=0)
    # The opt-in attendee directory (public page /e/{id}/people): off until the owner switches it on.
    directory_enabled = models.BooleanField(default=False)
    # Automatic reminder mails (24 hours and 1 hour before the start); the owner can switch them off per event.
    reminders_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["starts_at", "id"]
        indexes = [models.Index(fields=["workspace", "starts_at"]), models.Index(fields=["public", "starts_at"])]


class EventRegistration(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name="registrations")
    name = models.CharField(max_length=120)
    email = models.EmailField()
    phone = models.CharField(max_length=40, blank=True, default="")
    company = models.CharField(max_length=120, blank=True, default="")
    note = models.TextField(blank=True, default="")
    consented_at = models.DateTimeField(null=True, blank=True)
    lead = models.ForeignKey("leads.Lead", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    # A short code the person shows at the door (text and QR); unique inside the event.
    checkin_code = models.CharField(max_length=12, blank=True, default="")
    checked_in_at = models.DateTimeField(null=True, blank=True)
    # The person used the unsubscribe link in a thank-you mail.
    mail_optout = models.BooleanField(default=False)
    # The person ticked "list me in the attendee directory"; separate from consent and off by default.
    directory_opt_in = models.BooleanField(default=False)
    # When each automatic reminder went out (never twice).
    reminder_24_sent_at = models.DateTimeField(null=True, blank=True)
    reminder_1_sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.UniqueConstraint(fields=["event", "email"], name="one_registration_per_event_email"),
            models.UniqueConstraint(fields=["event", "checkin_code"], name="one_checkin_code_per_event"),
        ]


class EventSession(models.Model):
    """One item of an event's agenda (a talk, a break, a workshop)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name="sessions")
    title = models.CharField(max_length=140)
    description = models.TextField(blank=True, default="")
    speaker = models.CharField(max_length=120, blank=True, default="")
    room = models.CharField(max_length=100, blank=True, default="")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["starts_at", "sort_order", "id"]


class Poll(models.Model):
    """A live poll: the owner opens it during the event and the attendees vote once with their check-in code."""
    DRAFT, OPEN, CLOSED = "draft", "open", "closed"
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name="polls")
    question = models.CharField(max_length=200)
    options = models.JSONField(default=list)  # 2 to 8 short texts; a vote stores the index
    status = models.CharField(max_length=8, default=DRAFT, choices=[(DRAFT, "Draft"), (OPEN, "Open"), (CLOSED, "Closed")])
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]


class PollVote(models.Model):
    poll = models.ForeignKey(Poll, on_delete=models.CASCADE, related_name="votes")
    registration = models.ForeignKey(EventRegistration, on_delete=models.CASCADE, related_name="+")
    option = models.PositiveSmallIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["poll", "registration"], name="one_vote_per_poll_registration")]


class Question(models.Model):
    """A question an attendee asks the speakers; other attendees upvote it."""
    VISIBLE, HIDDEN, ANSWERED = "visible", "hidden", "answered"
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name="questions")
    registration = models.ForeignKey(EventRegistration, on_delete=models.CASCADE, related_name="+")
    text = models.CharField(max_length=300)
    status = models.CharField(max_length=8, default=VISIBLE, choices=[(VISIBLE, "Visible"), (HIDDEN, "Hidden"), (ANSWERED, "Answered")])
    upvotes = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-upvotes", "created_at", "id"]


class QuestionVote(models.Model):
    question = models.ForeignKey(Question, on_delete=models.CASCADE, related_name="votes")
    registration = models.ForeignKey(EventRegistration, on_delete=models.CASCADE, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["question", "registration"], name="one_upvote_per_question_registration")]
