"""Selling and booking inside a card: products a visitor can order, the owner's booking hours and the bookings taken.

These models are loaded from the end of cards/models.py so they live in the `cards` app next to Card. Orders
themselves live in the `orders` app.
"""
import secrets
import uuid

from django.db import models

from designs.models import PrivateStorage

# ISO 4217 currency of a workspace country, for the default currency of a new product. QAR when the country is unknown.
COUNTRY_CURRENCIES = {
    "QA": "QAR", "AE": "AED", "SA": "SAR", "KW": "KWD", "BH": "BHD", "OM": "OMR", "EG": "EGP", "JO": "JOD",
    "LB": "LBP", "IQ": "IQD", "MA": "MAD", "TN": "TND", "DZ": "DZD", "TR": "TRY", "IN": "INR", "PK": "PKR",
    "GB": "GBP", "US": "USD", "CA": "CAD", "AU": "AUD", "CH": "CHF", "SE": "SEK", "NO": "NOK", "DK": "DKK",
    "DE": "EUR", "FR": "EUR", "ES": "EUR", "IT": "EUR", "NL": "EUR", "BE": "EUR", "AT": "EUR", "IE": "EUR",
    "PT": "EUR", "FI": "EUR", "GR": "EUR", "LU": "EUR", "MT": "EUR", "CY": "EUR",
}
DEFAULT_CURRENCY = "QAR"
MAX_PRODUCTS_PER_CARD = 60
SLOT_MINUTES = (15, 30, 45, 60)
MIN_DAYS_AHEAD, MAX_DAYS_AHEAD = 7, 90
MAX_BUFFER_MINUTES = 60
DEFAULT_TIMEZONE = "Asia/Qatar"


def product_file_name(instance, filename):
    """Where a digital product's file lives inside the PRIVATE folder: a random name, never the buyer-facing name or extension."""
    return f"product-files/{instance.card_id}/{secrets.token_hex(16)}"


def default_currency(workspace):
    return COUNTRY_CURRENCIES.get((getattr(workspace, "country", None) or "").upper(), DEFAULT_CURRENCY)


class Product(models.Model):
    """Something a visitor can put in the cart: a dish, an item for sale, a listing, a service."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="products")
    # The products section this item is shown in (a card may have up to three). Kept as a plain id so a section
    # can be removed without taking its products along; the editor re-attaches orphans to another section.
    section_id = models.UUIDField(null=True, blank=True)
    title = models.CharField(max_length=80)
    description = models.CharField(max_length=300, blank=True, default="")
    price = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    currency = models.CharField(max_length=3, default=DEFAULT_CURRENCY)
    image = models.ImageField(upload_to="products/", blank=True, null=True)
    badge = models.CharField(max_length=20, blank=True, default="")
    # The group the shop shows this item under ("Drinks", "Shoes"); empty for items from before categories.
    category = models.CharField(max_length=40, blank=True, default="")
    # Free details drawn by the section (beds, baths, size for listings; tags for a menu).
    meta = models.JSONField(default=dict, blank=True)
    # Up to six dietary or highlight tags of a menu item, from the fixed list in orders/venue.py (vegan, halal, spicy, chef_special ...).
    tags = models.JSONField(default=list, blank=True)
    on = models.BooleanField(default=True)
    order = models.PositiveIntegerField(default=0)
    # Null means unlimited; a number is reduced by every order and the item sells out at zero.
    stock = models.PositiveIntegerField(null=True, blank=True)
    # The details popup: a long text, the choices (colour, size, text) with their own price change and stock, the allowed
    # quantity per order and an optional stock-keeping code. The pictures are ProductImage rows (the first one is the cover).
    long_description = models.TextField(blank=True, default="")
    # [{"name", "type": "colour|size|text", "values": [{"label", "hex"?, "price_delta", "stock", "image_id"}]}], checked in cards.product_details.
    options = models.JSONField(default=list, blank=True)
    min_qty = models.PositiveSmallIntegerField(default=1)
    max_qty = models.PositiveSmallIntegerField(null=True, blank=True)
    sku = models.CharField(max_length=40, blank=True, default="")
    # What is sold: a physical item (the default), a digital file the owner releases after payment, a free download (a lead
    # magnet, delivered at once) or a membership of `duration_days` days (access to the card's members-only posts).
    KINDS = [("physical", "physical"), ("digital", "digital"), ("free_download", "free download"), ("membership", "membership")]
    kind = models.CharField(max_length=14, choices=KINDS, default="physical")
    # The one file of a digital or free product. It lives in the private folder and is served only through a download link.
    file = models.FileField(upload_to=product_file_name, storage=PrivateStorage(), max_length=200, blank=True, null=True)
    file_name = models.CharField(max_length=120, blank=True, default="")  # shown to the buyer
    file_type = models.CharField(max_length=120, blank=True, default="")  # a safe content type from our own allow-list
    file_size = models.PositiveIntegerField(default=0)
    duration_days = models.PositiveSmallIntegerField(null=True, blank=True)  # membership only
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["order", "created_at"]
        indexes = [models.Index(fields=["card", "order"], name="cards_produ_card_id_5b0d1e_idx")]

    def __str__(self):
        return self.title


class ProductImage(models.Model):
    """One picture of a product (up to six). The one with the lowest order is the cover."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="images")
    image = models.ImageField(upload_to="products/")
    order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["order", "created_at"]


def default_weekly():
    return []


class BookingSettings(models.Model):
    """When a card takes bookings: the weekly windows, slot length and how far ahead a visitor may book."""

    card = models.OneToOneField("cards.Card", on_delete=models.CASCADE, related_name="booking_settings")
    enabled = models.BooleanField(default=False)
    timezone = models.CharField(max_length=64, default=DEFAULT_TIMEZONE)
    slot_minutes = models.PositiveSmallIntegerField(default=30)
    buffer_minutes = models.PositiveSmallIntegerField(default=0)
    days_ahead = models.PositiveSmallIntegerField(default=14)
    # [{"d": 0..6 (Monday 0 to Sunday 6, like the hours section), "from": "HH:MM", "to": "HH:MM"}, ...]; several windows per day allowed.
    weekly = models.JSONField(default=default_weekly, blank=True)
    location_note = models.CharField(max_length=120, blank=True, default="")
    meet_link = models.URLField(max_length=500, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Booking settings of {self.card_id}"


class Booking(models.Model):
    """One appointment a visitor asked for. Times are stored in UTC; the card's timezone shows them."""

    STATUSES = [("requested", "requested"), ("confirmed", "confirmed"), ("cancelled", "cancelled"), ("done", "done")]
    ACTIVE_STATUSES = ("requested", "confirmed")

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="bookings")
    start_at = models.DateTimeField()
    end_at = models.DateTimeField()
    name = models.CharField(max_length=120)
    email = models.EmailField()
    phone = models.CharField(max_length=40, blank=True, default="")
    note = models.CharField(max_length=500, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUSES, default="requested")
    consented_at = models.DateTimeField(null=True, blank=True)
    # Snapshot at creation of the card holder's "share my new contacts with the company" switch (see workspaces/sharing.py).
    shared_with_company = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["start_at"]
        indexes = [
            models.Index(fields=["card", "start_at"], name="cards_booki_card_id_9f2c47_idx"),
            models.Index(fields=["card", "created_at"], name="cards_booki_card_id_3e81aa_idx"),
        ]

    def __str__(self):
        return f"{self.name} at {self.start_at:%Y-%m-%d %H:%M}"


class StoreSettings(models.Model):
    """How a card's shop takes orders: delivery fee, least order, pickup only, a note at checkout and a "closed" switch.
    No row means the old behaviour (no fee, no minimum, open). Money is a decimal in the order's currency, like a product price."""

    card = models.OneToOneField("cards.Card", on_delete=models.CASCADE, related_name="store_settings")
    delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    min_order = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    pickup_only = models.BooleanField(default=False)
    checkout_note = models.CharField(max_length=200, blank=True, default="")
    closed = models.BooleanField(default=False)
    closed_message = models.CharField(max_length=200, blank=True, default="")
    # Up to 6 Instagram post addresses (normalised) shown on the public card as plain embeds; no Instagram credentials involved.
    instagram_posts = models.JSONField(default=list, blank=True)
    # Restaurant and cafe mode (orders/venue.py). "shop" behaves exactly as before; "restaurant" adds order types, tables and a kitchen.
    VENUE_MODES = [("shop", "shop"), ("restaurant", "restaurant or cafe")]
    venue_mode = models.CharField(max_length=12, choices=VENUE_MODES, default="shop")
    dine_in_enabled = models.BooleanField(default=False)
    pickup_enabled = models.BooleanField(default=True)
    delivery_enabled = models.BooleanField(default=True)
    # Visitors may order from the table QR code (false: the QR menu can be read, the staff take the order).
    table_ordering = models.BooleanField(default=True)
    call_waiter_enabled = models.BooleanField(default=False)
    prep_time_minutes = models.PositiveSmallIntegerField(default=0)
    service_note = models.CharField(max_length=200, blank=True, default="")
    # Refuse dine-in and pickup orders while the card's opening hours say it is closed.
    enforce_hours = models.BooleanField(default=False)
    # When the owner last had the kitchen board open (the order e-mail for dine-in tickets pauses while it is).
    kitchen_seen_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Store settings of {self.card_id}"


TABLE_NAME_MAX = 20
MAX_TABLES_PER_CARD = 200
TABLE_CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"


def new_table_code():
    return "".join(secrets.choice(TABLE_CODE_ALPHABET) for _ in range(8))


class Table(models.Model):
    """A table of a restaurant card. Its QR code opens the card's menu with `?table=<code>`; the code is random, so tables cannot be guessed."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="tables")
    name = models.CharField(max_length=TABLE_NAME_MAX)
    code = models.CharField(max_length=12, default=new_table_code)
    order = models.PositiveIntegerField(default=0)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["order", "created_at"]
        constraints = [models.UniqueConstraint(fields=["card", "code"], name="cards_table_card_code_uniq")]

    def __str__(self):
        return self.name


class TableRequest(models.Model):
    """A diner asked for the waiter or the bill from the table QR menu. No personal data: only which table and what."""

    KINDS = [("call_waiter", "call the waiter"), ("bill", "bring the bill")]
    STATUSES = [("open", "open"), ("done", "done")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="table_requests")
    table = models.ForeignKey(Table, null=True, on_delete=models.SET_NULL, related_name="requests")
    table_name = models.CharField(max_length=TABLE_NAME_MAX, blank=True, default="")
    kind = models.CharField(max_length=12, choices=KINDS)
    status = models.CharField(max_length=6, choices=STATUSES, default="open")
    created_at = models.DateTimeField(auto_now_add=True)
    handled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at"]
        indexes = [models.Index(fields=["card", "status"], name="cards_tabreq_card_status_idx")]


class TicketCounter(models.Model):
    """The last ticket number given on one day of one card. One row per card and local day, raised with an UPDATE so two orders at the
    same moment never get the same number."""

    card = models.ForeignKey("cards.Card", on_delete=models.CASCADE, related_name="ticket_counters")
    day = models.DateField()
    last = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["card", "day"], name="cards_ticket_card_day_uniq")]
