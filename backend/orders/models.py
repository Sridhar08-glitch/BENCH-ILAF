"""An order a visitor placed from a card's products section."""
import hashlib
import hmac
import re
import secrets
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone

from designs.models import PrivateStorage

# No 0/O or 1/I, so a number read out over the phone cannot be misheard.
NUMBER_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
NUMBER_LENGTH = 6
NUMBER_PREFIX = "B-"


def phone_key(phone):
    """What makes two spellings of one phone number the same customer: its last 8 digits ("" when there are none)."""
    return re.sub(r"\D", "", phone or "")[-8:]


def new_number():
    return NUMBER_PREFIX + "".join(secrets.choice(NUMBER_ALPHABET) for _ in range(NUMBER_LENGTH))


class Order(models.Model):
    PAYMENT_METHODS = [("cod", "cash on delivery"), ("whatsapp", "whatsapp"), ("card_later", "card later")]
    PAYMENT_STATUSES = [("unpaid", "unpaid"), ("paid", "paid"), ("refunded", "refunded")]
    STATUSES = [
        ("new", "new"), ("confirmed", "confirmed"), ("ready", "ready"), ("delivered", "delivered"), ("cancelled", "cancelled"),
    ]
    FINAL_STATUSES = ("delivered", "cancelled")

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # The short number the customer keeps ("B-7K3MQ2"): what the status page and the phone call use.
    number = models.CharField(max_length=12, unique=True, editable=False)
    # Orders belong to the company: when a card is deleted they stay, with the card's name kept as text.
    card = models.ForeignKey("cards.Card", null=True, blank=True, on_delete=models.SET_NULL, related_name="orders")
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="orders")
    card_name = models.CharField(max_length=120, blank=True, default="")
    customer_name = models.CharField(max_length=120)
    customer_phone = models.CharField(max_length=40)
    # The last 8 digits of the phone, so a customer's orders group in the database (kept by save(); see phone_key).
    phone_key = models.CharField(max_length=8, blank=True, default="", editable=False)
    customer_email = models.EmailField(blank=True, default="")
    note = models.CharField(max_length=500, blank=True, default="")
    address = models.CharField(max_length=300, blank=True, default="")
    # What was ordered, as it was at that moment: [{product_id, title, unit_price, currency, qty}].
    items = models.JSONField(default=list)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    # What the shop charged for delivery, kept on the order. total = subtotal + delivery_fee (old orders: fee 0, total = subtotal).
    delivery_fee = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    # The discount code the buyer used and what it took off the subtotal (old orders: empty and 0). total = subtotal - discount_amount + delivery_fee.
    discount_code = models.CharField(max_length=20, blank=True, default="")
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    currency = models.CharField(max_length=3)
    payment_method = models.CharField(max_length=12, choices=PAYMENT_METHODS, default="cod")
    payment_status = models.CharField(max_length=10, choices=PAYMENT_STATUSES, default="unpaid")
    # Where a card payment happens once payments are connected; empty until then.
    pay_url = models.URLField(max_length=500, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUSES, default="new")
    consented_at = models.DateTimeField(null=True, blank=True)
    # The language the buyer saw the card in ("en", "ar"); empty for orders from before this was kept. Drives the status e-mails.
    lang = models.CharField(max_length=5, blank=True, default="")
    # Snapshot at creation of the card holder's "share my new contacts with the company" switch (see workspaces/sharing.py).
    shared_with_company = models.BooleanField(default=False)
    # The buyer ticked "Send me offers" (never ticked for them). Only these buyers can get a broadcast.
    marketing_ok = models.BooleanField(default=False)
    # Loyalty points the buyer spent on this order (the reward is part of discount_amount, discount_code is "POINTS").
    points_used = models.PositiveIntegerField(default=0)
    # When the owner moved the order to delivered (the follow-up mail counts days from here) and when that mail went out.
    delivered_at = models.DateTimeField(null=True, blank=True)
    followup_sent_at = models.DateTimeField(null=True, blank=True)
    # Restaurant mode: how the order is served (old orders and shop orders are "delivery"), the table (kept as text too, the table may
    # be removed later), the short number of the day (#17) and the pickup time the buyer asked for ("HH:MM", empty = as soon as ready).
    ORDER_TYPES = [("delivery", "delivery"), ("dine_in", "dine in"), ("pickup", "pickup")]
    order_type = models.CharField(max_length=10, choices=ORDER_TYPES, default="delivery")
    table = models.ForeignKey("cards.Table", null=True, blank=True, on_delete=models.SET_NULL, related_name="orders")
    table_name = models.CharField(max_length=20, blank=True, default="")
    ticket_number = models.PositiveIntegerField(null=True, blank=True)
    pickup_time = models.CharField(max_length=5, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["workspace", "created_at"], name="orders_orde_workspa_1c7d3b_idx"),
            models.Index(fields=["card", "created_at"], name="orders_orde_card_id_7a94e0_idx"),
            models.Index(fields=["workspace", "status"], name="orders_orde_workspa_52be1f_idx"),
            models.Index(fields=["workspace", "phone_key"], name="orders_orde_ws_phonekey_idx"),
        ]

    def __str__(self):
        return f"{self.number} ({self.status})"

    def save(self, *args, **kwargs):
        key = phone_key(self.customer_phone)
        if key != self.phone_key:
            self.phone_key = key
            if kwargs.get("update_fields") is not None:
                kwargs["update_fields"] = list(kwargs["update_fields"]) + ["phone_key"]
        super().save(*args, **kwargs)


class DiscountCode(models.Model):
    """A code a card's owner hands out: a percent or a fixed amount off the items, with optional least order, last day and use cap."""

    KINDS = [("percent", "percent"), ("fixed", "fixed amount")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="discount_codes")
    code = models.CharField(max_length=20)  # upper case letters and digits
    kind = models.CharField(max_length=8, choices=KINDS, default="percent")
    value = models.DecimalField(max_digits=10, decimal_places=2)
    min_order = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    expires_on = models.DateField(null=True, blank=True)  # still valid on this day
    max_uses = models.PositiveIntegerField(null=True, blank=True)
    used = models.PositiveIntegerField(default=0)
    on = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["card", "code"], name="orders_discount_card_code_uniq")]

    def __str__(self):
        return f"{self.code} ({self.kind} {self.value})"


POINTS_CODE = "POINTS"  # what an order's discount_code says when loyalty points paid the discount


class ShopAutomation(models.Model):
    """The owner's switches for loyalty points and the shop mails of one card. No row means the defaults: loyalty off, basket
    reminders on, follow-up off."""

    card = models.OneToOneField("cards.Card", on_delete=models.CASCADE, related_name="shop_automation")
    loyalty_enabled = models.BooleanField(default=False)
    points_per_unit = models.DecimalField(max_digits=8, decimal_places=2, default=1)  # points for each 1 unit of currency spent
    reward_points = models.PositiveIntegerField(default=500)  # points one reward costs
    reward_value = models.DecimalField(max_digits=10, decimal_places=2, default=10)  # amount off for one reward
    basket_reminders_enabled = models.BooleanField(default=True)
    followup_enabled = models.BooleanField(default=False)
    followup_text = models.CharField(max_length=300, blank=True, default="")
    followup_discount_code = models.CharField(max_length=20, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Shop automation of {self.card_id}"


class LoyaltyEntry(models.Model):
    """One line of a customer's points ledger. The balance is the sum of the lines; lines are never edited or deleted."""

    REASONS = [("earn", "earned"), ("redeem", "spent"), ("refund", "returned"), ("adjust", "adjusted by the owner")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="loyalty_entries")
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="loyalty_entries")
    phone_key = models.CharField(max_length=8)
    order = models.ForeignKey("orders.Order", null=True, blank=True, on_delete=models.SET_NULL, related_name="loyalty_entries")
    points = models.IntegerField()
    reason = models.CharField(max_length=8, choices=REASONS)
    note = models.CharField(max_length=120, blank=True, default="")
    by_user = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["card", "phone_key"], name="orders_loy_card_phone_idx")]
        constraints = [
            # One earn, one redeem and one refund per order, so a repeated call cannot count twice.
            models.UniqueConstraint(
                fields=["order", "reason"], condition=models.Q(order__isnull=False), name="orders_loyalty_order_reason_uniq"
            ),
        ]


def email_hash(email):
    """The keyed one-way hash of an e-mail address (lower case) that the opt-out list stores instead of the address."""
    key = settings.SECRET_KEY.encode()
    return hmac.new(key, (email or "").strip().lower().encode(), hashlib.sha256).hexdigest()


class MailOptOut(models.Model):
    """An address that asked to get no more shop mail (basket reminders, follow-ups, offers) from a company.
    Only a keyed hash of the address is stored (see email_hash), so the list keeps blocking mail after the person's data is erased
    and holds no readable address."""

    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="shop_mail_optouts")
    email_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["workspace", "email_hash"], name="orders_mailoptout_hash_uniq")]


class AbandonedBasket(models.Model):
    """A basket a buyer asked to get by e-mail: product ids and quantities only, never the buyer's name or phone."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="saved_baskets")
    email = models.EmailField()  # lower case
    locale = models.CharField(max_length=5, blank=True, default="en")
    items = models.JSONField(default=list)  # [{product_id, qty, options?}]
    created_at = models.DateTimeField(auto_now_add=True)
    reminded_at = models.DateTimeField(null=True, blank=True)
    recovered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["card", "email"], name="orders_basket_card_email_idx")]


class CustomerLabel(models.Model):
    """A free-text label the owner put on a customer (a phone key of a company)."""

    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="customer_labels")
    phone_key = models.CharField(max_length=8)
    label = models.CharField(max_length=24)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["label"]
        constraints = [models.UniqueConstraint(fields=["workspace", "phone_key", "label"], name="orders_label_uniq")]
        indexes = [models.Index(fields=["workspace", "label"], name="orders_label_ws_label_idx")]


class QuickReply(models.Model):
    """A saved message the owner picks in the orders dialog; {name} {number} {total} are filled in per order."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="quick_replies")
    name = models.CharField(max_length=40)
    text = models.CharField(max_length=600)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name", "created_at"]


class Broadcast(models.Model):
    """The record of one e-mail message to customers who accepted offers (counts only, no addresses)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="broadcasts")
    subject = models.CharField(max_length=120)
    audience = models.CharField(max_length=40, blank=True, default="")  # "offers" or the label
    recipients = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


# ---------------------------------------------------------------- digital goods and memberships
def hash_token(raw):
    """What is stored of a download or members token: its SHA-256. The token itself exists only in the e-mail to the buyer."""
    return hashlib.sha256((raw or "").encode()).hexdigest()


def new_token():
    return secrets.token_urlsafe(32)


GRANT_DAYS = 14
GRANT_MAX_DOWNLOADS = 5


def post_file_name(instance, filename):
    return f"member-files/{instance.card_id}/{secrets.token_hex(16)}"


class DownloadGrant(models.Model):
    """The buyer's right to download the file of one digital line of an order: a limited number of times, for a limited time."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="download_grants")
    product = models.ForeignKey("cards.Product", on_delete=models.CASCADE, related_name="download_grants")
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    max_downloads = models.PositiveSmallIntegerField(default=GRANT_MAX_DOWNLOADS)
    downloads = models.PositiveSmallIntegerField(default=0)
    revoked_at = models.DateTimeField(null=True, blank=True)
    last_sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]
        constraints = [models.UniqueConstraint(fields=["order", "product"], name="orders_grant_order_product_uniq")]

    def save(self, *args, **kwargs):
        if not self.expires_at:
            self.expires_at = timezone.now() + timedelta(days=GRANT_DAYS)
        super().save(*args, **kwargs)

    @property
    def state(self):
        if self.revoked_at:
            return "revoked"
        if self.expires_at <= timezone.now():
            return "expired"
        if self.downloads >= self.max_downloads:
            return "used_up"
        return "ready"


class Membership(models.Model):
    """A customer's paid access to the members-only posts of a card, until `ends_at`."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="memberships")
    name = models.CharField(max_length=120, blank=True, default="")
    phone = models.CharField(max_length=40, blank=True, default="")
    phone_key = models.CharField(max_length=8, blank=True, default="")
    email = models.EmailField(blank=True, default="")
    lang = models.CharField(max_length=5, blank=True, default="")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    token_hash = models.CharField(max_length=64, unique=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    # The ends_at a renewal reminder was already sent for (a renewal moves ends_at, so the next period is reminded again).
    reminded_end = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-ends_at", "-created_at"]
        indexes = [models.Index(fields=["card", "ends_at"], name="orders_member_card_end_idx")]

    @property
    def state(self):
        if self.revoked_at:
            return "revoked"
        return "active" if self.ends_at > timezone.now() else "expired"


class MembershipOrder(models.Model):
    """Which order paid for which membership: one row per order, so an order can never add its days twice."""

    order = models.OneToOneField(Order, on_delete=models.CASCADE, related_name="membership_link")
    membership = models.ForeignKey(Membership, on_delete=models.CASCADE, related_name="paid_by")
    days = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)


class MemberPost(models.Model):
    """A members-only post of a card: plain text and one optional file, shown only to people with a live membership."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="member_posts")
    title = models.CharField(max_length=120)
    body = models.TextField(max_length=5000, blank=True, default="")
    file = models.FileField(upload_to=post_file_name, storage=PrivateStorage(), max_length=200, blank=True, null=True)
    file_name = models.CharField(max_length=120, blank=True, default="")
    file_type = models.CharField(max_length=120, blank=True, default="")
    file_size = models.PositiveIntegerField(default=0)
    pinned = models.BooleanField(default=False)
    published_at = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-pinned", "-published_at", "-created_at"]
        indexes = [models.Index(fields=["card", "published_at"], name="orders_post_card_pub_idx")]
