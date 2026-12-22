import uuid

from django.conf import settings
from django.db import models

from workspaces.models import Workspace

from .features import default_feature_keys


class Plan(models.Model):
    """A sellable plan. Prices are editable in the admin; seed_plans only creates the starting set."""

    code = models.SlugField(primary_key=True, max_length=40)
    name = models.CharField(max_length=80)
    kind = models.CharField(max_length=10, choices=[("personal", "personal"), ("company", "company")])
    interval = models.CharField(max_length=5, choices=[("year", "year"), ("month", "month")], default="year")
    price_minor = models.PositiveIntegerField(help_text="Price in minor units (dirhams for QAR). Per seat when per_seat.")
    monthly_price_minor = models.PositiveIntegerField(
        null=True, blank=True, help_text="Price for one month, same units as price_minor. Empty means the plan is only sold yearly.",
    )
    currency = models.CharField(max_length=3, default="QAR")
    max_cards = models.PositiveIntegerField(default=1, help_text="Cards allowed (per seat for per-seat plans).")
    per_seat = models.BooleanField(default=False)
    min_seats = models.PositiveIntegerField(default=1)
    features = models.JSONField(default=list, blank=True)
    # Arabic name and feature lines; empty means the screens fall back to the English ones.
    name_ar = models.CharField(max_length=80, blank=True, default="")
    features_ar = models.JSONField(default=list, blank=True)
    feature_keys = models.JSONField(
        default=default_feature_keys, blank=True,
        help_text="The product features this plan includes (billing.features.FEATURES). Every key by default.",
    )
    # Prices by interval, in minor units (per seat when per_seat, else flat). None = that interval is not offered. price_minor /
    # interval / monthly_price_minor above are the older single-price fields: they are kept in step by staff edits and used when
    # a row has no new price (see price_for).
    price_month_minor = models.PositiveIntegerField(null=True, blank=True, help_text="Price for one month. Empty = not sold monthly.")
    price_year_minor = models.PositiveIntegerField(null=True, blank=True, help_text="Price for one year. Empty = not sold yearly.")
    # Price of one extra card on top of the plan's own cards, by interval. Empty = extra cards are not offered.
    extra_card_month_minor = models.PositiveIntegerField(null=True, blank=True)
    extra_card_year_minor = models.PositiveIntegerField(null=True, blank=True)
    max_seats = models.PositiveIntegerField(null=True, blank=True, help_text="Hard cap on seats of a per-seat plan. Empty = no cap.")
    # The extras (billing.models.Extra codes) the plan includes: the string "all", or a list of codes.
    included_extras = models.JSONField(default=list, blank=True)
    allow_extras = models.BooleanField(default=False, help_text="Extras that are not included can be bought for one card each.")
    active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "code"]

    def __str__(self):
        return self.name

    def price_for(self, interval):
        """The price of one `interval` ("month" or "year") in minor units (per seat for per-seat plans), or None when the plan is
        not sold for that interval. A row without the new prices falls back to the old fields."""
        if self.price_month_minor is not None or self.price_year_minor is not None:
            return self.price_month_minor if interval == "month" else self.price_year_minor
        if not self.price_minor:
            return None  # free, Enterprise (by quote), or a plan staff took off sale
        if self.interval == "month":
            return self.price_minor if interval == "month" else None
        if interval == "year":
            return self.price_minor
        return self.monthly_price_minor or None

    def extra_card_price_for(self, interval):
        """The price of one extra card for `interval`, or None when extra cards are not offered for it."""
        return self.extra_card_month_minor if interval == "month" else self.extra_card_year_minor

    def intervals(self):
        return [i for i in ("month", "year") if self.price_for(i) is not None]

    def included_all(self):
        return self.included_extras == "all"

    def included_codes(self):
        return [] if self.included_extras == "all" or not isinstance(self.included_extras, list) else list(self.included_extras)

    def name_for(self, lang):
        """The plan name in `lang`; the Arabic name when the language is Arabic and one is set, else the English name."""
        return (self.name_ar or self.name) if lang == "ar" else self.name

    def features_for(self, lang):
        """The feature lines in `lang`, falling back to the English lines when there are no Arabic ones."""
        return list((self.features_ar if lang == "ar" and self.features_ar else self.features) or [])


class Subscription(models.Model):
    """The paid period of one workspace. A period is bought once and extended by paying again."""

    workspace = models.OneToOneField(Workspace, on_delete=models.CASCADE, related_name="subscription")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="subscriptions")
    status = models.CharField(
        max_length=10, choices=[("active", "active"), ("expired", "expired")], default="active"
    )
    seats_total = models.PositiveIntegerField(default=1)
    # How this subscription is billed ("month" or "year"): any plan can be either, the period length follows it.
    interval = models.CharField(max_length=5, default="year")
    # Cards bought on top of the plan's own cards (plan.max_cards x seats). extra_cards_next, when set, is the number that applies
    # from the next renewal (the owner reduced them; what is paid for runs to the end of the period).
    extra_cards = models.PositiveIntegerField(default=0)
    extra_cards_next = models.PositiveIntegerField(null=True, blank=True)
    stripe_extra_cards_item_id = models.CharField(max_length=64, blank=True, default="")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    # The ends_at value each reminder was last sent for, so a reminder is never sent twice for one period.
    reminder_7_for = models.DateTimeField(null=True, blank=True)
    reminder_1_for = models.DateTimeField(null=True, blank=True)
    # The same idea for the free week: the ends_at its "ends soon" and "has ended" e-mails were sent for.
    free_reminder_for = models.DateTimeField(null=True, blank=True)
    free_ended_for = models.DateTimeField(null=True, blank=True)
    # Automatic renewal (Stripe subscription). auto_renew is true while Stripe will charge for the next period;
    # cancel_at_period_end means the owner switched it off (the period still runs to ends_at).
    stripe_customer_id = models.CharField(max_length=64, blank=True, default="")
    stripe_subscription_id = models.CharField(max_length=64, blank=True, default="", db_index=True)
    auto_renew = models.BooleanField(default=False)
    cancel_at_period_end = models.BooleanField(default=False)
    # Set when Stripe could not charge the card for a renewal; cleared by the next paid invoice.
    payment_failed_at = models.DateTimeField(null=True, blank=True)
    failed_invoice_id = models.CharField(max_length=64, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.workspace} until {self.ends_at:%Y-%m-%d}"


class InvoiceSequence(models.Model):
    """One counter row that hands out gap-free invoice numbers."""

    name = models.CharField(max_length=20, primary_key=True)
    value = models.PositiveIntegerField(default=0)


class Payment(models.Model):
    """A completed payment and its invoice."""

    SOURCES = [("stripe", "stripe"), ("dev", "dev"), ("manual", "manual")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    number = models.CharField(max_length=24, unique=True)
    workspace = models.ForeignKey(Workspace, on_delete=models.CASCADE, related_name="payments")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="payments")
    seats = models.PositiveIntegerField(default=1)
    amount_minor = models.PositiveIntegerField()
    currency = models.CharField(max_length=3)
    # Unique so a Stripe event delivered twice can never grant two periods.
    stripe_session_id = models.CharField(max_length=255, unique=True, null=True, blank=True)
    # The Stripe invoice of a subscription payment, unique for the same reason (an invoice event may arrive twice).
    stripe_invoice_id = models.CharField(max_length=255, unique=True, null=True, blank=True)
    source = models.CharField(max_length=10, choices=SOURCES, default="stripe")
    # Set when the payment is for one card (a card purchase, a renewal of it, or an extra added in the middle of a period).
    card_purchase = models.ForeignKey("CardPurchase", null=True, blank=True, on_delete=models.SET_NULL, related_name="payments")
    period_start = models.DateTimeField()
    period_end = models.DateTimeField()
    paid_at = models.DateTimeField()
    # VAT as printed on the invoice, fixed when the payment is recorded (a later change of the rate never alters an issued
    # invoice). The amount is VAT-inclusive; vat_minor is the tax part of it. Rate in basis points (500 = 5 %).
    vat_rate_bp = models.PositiveSmallIntegerField(default=0)
    vat_minor = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-paid_at"]

    def save(self, *args, **kwargs):
        if self._state.adding and not self.vat_rate_bp:
            from .invoices import current_vat_rate_bp, vat_part

            self.vat_rate_bp = current_vat_rate_bp()
            self.vat_minor = vat_part(self.amount_minor, self.vat_rate_bp)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.number


class BillingProfile(models.Model):
    """What the owner wants printed as the buyer on invoices: legal name, address and tax number. Optional."""

    workspace = models.OneToOneField(Workspace, on_delete=models.CASCADE, related_name="billing_profile")
    legal_name = models.CharField(max_length=200, blank=True, default="")
    address = models.CharField(max_length=500, blank=True, default="")
    tax_id = models.CharField(max_length=60, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)


class EnterpriseRequest(models.Model):
    """A company's request for an Enterprise quote. Bench staff set the seats and the price for that customer; the
    owner accepts and pays; the plan then renews like the others. One open (requested or quoted) request per company."""

    STATUSES = [(s, s) for s in ("requested", "quoted", "accepted", "declined", "cancelled")]
    OPEN = ("requested", "quoted")

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(Workspace, on_delete=models.CASCADE, related_name="enterprise_requests")
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    seats_wanted = models.PositiveIntegerField()
    message = models.TextField(blank=True, default="")
    phone = models.CharField(max_length=40, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUSES, default="requested")
    quoted_seats = models.PositiveIntegerField(null=True, blank=True)
    # Per seat and per `interval` (month or year), in minor units.
    quoted_price_per_seat_minor = models.PositiveIntegerField(null=True, blank=True)
    currency = models.CharField(max_length=3, default="QAR")
    interval = models.CharField(max_length=5, default="year")
    staff_note = models.CharField(max_length=500, blank=True, default="")
    quoted_by = models.CharField(max_length=254, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    quoted_at = models.DateTimeField(null=True, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace"], condition=models.Q(status__in=("requested", "quoted")), name="one_open_enterprise_request",
            ),
        ]

    @property
    def quoted_total_minor(self):
        if self.quoted_seats is None or self.quoted_price_per_seat_minor is None:
            return None
        return self.quoted_seats * self.quoted_price_per_seat_minor

    def __str__(self):
        return f"{self.workspace_id} {self.status}"


# ---------------------------------------------------------------- per-card purchases and extras
class Extra(models.Model):
    """One sellable item of the catalogue (the base card, a section, a limit pack or a feature). Staff edit the price and the
    limit in the staff Catalogue page; seed_extras only creates the temporary placeholder set. Extras are bought per card by
    PERSONAL workspaces; company and Enterprise cards get everything included in their plan price."""

    KINDS = [("base", "base"), ("section", "section"), ("limit_pack", "limit_pack"), ("feature", "feature")]
    INTERVALS = [("year", "year"), ("one_time", "one_time")]
    APPLIES_TO = [("personal", "personal")]  # company and Enterprise cards have every extra included, nothing is sold to them

    code = models.SlugField(primary_key=True, max_length=40)
    name_en = models.CharField(max_length=80)
    name_ar = models.CharField(max_length=80, blank=True, default="")
    description_en = models.CharField(max_length=200, blank=True, default="")
    description_ar = models.CharField(max_length=200, blank=True, default="")
    kind = models.CharField(max_length=12, choices=KINDS, default="section")
    price_minor = models.PositiveIntegerField(help_text="Per card and per year, in minor units (dirhams for QAR). Same as price_year_minor.")
    # Per card and per month / per year when the extra is bought on a subscription plan (SubscriptionExtra). Empty month = not sold monthly.
    price_month_minor = models.PositiveIntegerField(null=True, blank=True)
    price_year_minor = models.PositiveIntegerField(null=True, blank=True)
    currency = models.CharField(max_length=3, default="QAR")
    interval = models.CharField(max_length=10, choices=INTERVALS, default="year")
    limit_value = models.PositiveIntegerField(null=True, blank=True, help_text="Empty = no number (all / not applicable).")
    limit_unit = models.CharField(max_length=20, blank=True, default="", help_text="buttons, videos, products, bookings, photos, events, people, ...")
    applies_to = models.CharField(max_length=10, choices=APPLIES_TO, default="personal")
    active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "code"]

    def __str__(self):
        return self.code

    def price_for(self, interval):
        """Price on a subscription plan for one `interval`, or None when not sold for it."""
        if interval == "month":
            return self.price_month_minor
        return self.price_year_minor if self.price_year_minor is not None else self.price_minor


class CardPurchase(models.Model):
    """One card bought on its own: the base price, the period it is paid for and its own renewal date. The price is a snapshot
    taken when the card was bought or last renewed, so a later change in the catalogue only applies from the next renewal."""

    STATUSES = [("pending", "pending"), ("active", "active"), ("expired", "expired"), ("cancelled", "cancelled")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(Workspace, on_delete=models.CASCADE, related_name="card_purchases")
    # The invoices stay when the card is deleted (card_name keeps what it was called).
    card = models.OneToOneField("cards.Card", null=True, blank=True, on_delete=models.SET_NULL, related_name="purchase")
    card_name = models.CharField(max_length=120, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUSES, default="pending")
    price_minor = models.PositiveIntegerField(help_text="Base card price snapshot, per period.")
    currency = models.CharField(max_length=3, default="QAR")
    interval = models.CharField(max_length=5, default="year")
    started_at = models.DateTimeField(null=True, blank=True)
    paid_until = models.DateTimeField(null=True, blank=True)
    stripe_customer_id = models.CharField(max_length=64, blank=True, default="")
    stripe_subscription_id = models.CharField(max_length=64, blank=True, default="", db_index=True)
    stripe_item_id = models.CharField(max_length=64, blank=True, default="")  # the base card line of the subscription
    auto_renew = models.BooleanField(default=False)
    cancel_at_period_end = models.BooleanField(default=False)
    payment_failed_at = models.DateTimeField(null=True, blank=True)
    failed_invoice_id = models.CharField(max_length=64, blank=True, default="")
    # Money owed back to the customer (an extra removed in the middle of a period); taken off the next renewal.
    credit_minor = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.card_name or self.card_id} until {self.paid_until}"


class CardExtra(models.Model):
    """An extra on one card. `price_minor` is the unit price taken when it was added or at the last renewal. `started_at` is empty
    while the purchase waits for payment. `ends_at` empty means "as long as the card purchase is paid for" (it renews with it); a
    date means it stops then (a removed extra, or a free extra granted to a customer who paid before extras existed)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    purchase = models.ForeignKey(CardPurchase, on_delete=models.CASCADE, related_name="extras")
    extra = models.ForeignKey(Extra, on_delete=models.PROTECT, related_name="card_extras")
    quantity = models.PositiveIntegerField(default=1)
    price_minor = models.PositiveIntegerField()
    currency = models.CharField(max_length=3, default="QAR")
    started_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    # Free grant (a customer who paid before extras existed): not charged at renewal and not counted in revenue.
    complimentary = models.BooleanField(default=False)
    # Credit worked out when the extra was removed in the middle of a period (applied to the next renewal).
    credit_minor = models.PositiveIntegerField(default=0)
    stripe_item_id = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.extra_id} x{self.quantity}"


class SubscriptionExtra(models.Model):
    """An extra bought on ONE card of a workspace that is on a subscription plan which does not include it (Professional).
    price_minor is the price when it was bought, per `interval`. It is charged in full for the current period when bought and
    renews with the plan. cancelled_at is set when the owner removes it; it then runs to ends_at (the end of the paid period)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    subscription = models.ForeignKey(Subscription, on_delete=models.CASCADE, related_name="extras")
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="subscription_extras")
    extra = models.ForeignKey(Extra, on_delete=models.PROTECT, related_name="subscription_extras")
    price_minor = models.PositiveIntegerField()
    currency = models.CharField(max_length=3, default="QAR")
    interval = models.CharField(max_length=5, default="year")
    started_at = models.DateTimeField()
    ends_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    stripe_item_id = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def is_live(self, now=None):
        from django.utils import timezone

        now = now or timezone.now()
        return self.started_at <= now and (self.ends_at is None or self.ends_at > now)

    def __str__(self):
        return f"{self.extra_id} on {self.card_id}"
