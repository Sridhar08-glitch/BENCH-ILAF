"""The extras catalogue: the temporary placeholder prices and limits, and the seed that creates them.

Prices are QAR per card per year in minor units and are PLACEHOLDERS: staff set the real ones in the staff Catalogue page.
`seed()` only creates rows that do not exist, so prices staff edited are never overwritten (`reset=True` restores the defaults).
"""

CARD_PLAN_CODE = "card"  # the workspace plan a personal workspace sits on when it buys cards one by one
BASE_EXTRA_CODE = "card"

# code, name_en, name_ar, kind, price_minor, limit_value, limit_unit, description_en, description_ar
SEED = [
    ("card", "Card", "البطاقة", "base", 4900, 12, "buttons",
     "QR, NFC, links, contact save, leads, 50 faces, hours and map", "رمز QR وNFC وروابط وحفظ جهة الاتصال والعملاء و50 تصميمًا وساعات العمل والخريطة"),
    ("video", "Video", "فيديو", "section", 3000, 1, "videos", "Video section", "قسم الفيديو"),
    ("video_pack", "More videos", "مزيد من الفيديوهات", "limit_pack", 2000, 4, "videos", "4 more videos", "4 فيديوهات إضافية"),
    ("products", "Products", "المنتجات", "section", 6000, 5, "products", "Shop section and orders", "قسم المتجر والطلبات"),
    ("products_pack", "More products", "مزيد من المنتجات", "limit_pack", 4000, 20, "products", "20 more products", "20 منتجًا إضافيًا"),
    ("booking", "Booking", "الحجز", "section", 4000, 1, "bookings", "Booking page and bookings", "صفحة الحجز والحجوزات"),
    ("gallery", "Gallery", "معرض الصور", "section", 2000, 12, "photos", "Photo gallery", "معرض الصور"),
    ("event", "Events", "الفعاليات", "section", 2000, 1, "events", "Event section", "قسم الفعالية"),
    ("team", "Team section", "قسم الفريق", "section", 2000, 6, "people", "Team members on the card", "أعضاء الفريق على البطاقة"),
    ("page_styles", "Page styles", "أنماط الصفحة", "feature", 2500, None, "", "All page styles", "جميع أنماط الصفحة"),
    ("analytics", "Full analytics", "التحليلات الكاملة", "feature", 3000, None, "", "Full analytics", "التحليلات الكاملة"),
    ("no_footer", "Remove footer", "إزالة التذييل", "feature", 4000, None, "", "Hide the powered-by line", "إخفاء سطر \"مدعوم من\""),
]


def seed(reset=False):
    """Create the placeholder extras and the workspace plan that carries per-card purchases. Returns (created, updated)."""
    from .models import Extra, Plan

    created = updated = 0
    for order, (code, name_en, name_ar, kind, price, limit, unit, desc_en, desc_ar) in enumerate(SEED, start=1):
        defaults = {
            "name_en": name_en, "name_ar": name_ar, "description_en": desc_en, "description_ar": desc_ar, "kind": kind,
            "price_minor": price, "price_year_minor": price, "price_month_minor": round(price / 10), "currency": "QAR", "interval": "year", "limit_value": limit, "limit_unit": unit,
            "applies_to": "personal", "active": True, "sort_order": order,
        }
        if reset:
            _, was_created = Extra.objects.update_or_create(code=code, defaults=defaults)
        else:
            _, was_created = Extra.objects.get_or_create(code=code, defaults=defaults)
        created += was_created
        updated += (not was_created) and reset
    Plan.objects.get_or_create(
        code=CARD_PLAN_CODE,
        defaults={
            "name": "Card", "kind": "personal", "interval": "year", "price_minor": dict((r[0], r[4]) for r in SEED)["card"],
            "currency": "QAR", "max_cards": 1000, "per_seat": False, "min_seats": 1, "active": True, "sort_order": 14,
            "price_year_minor": dict((r[0], r[4]) for r in SEED)["card"],
            "features": ["One digital card with its own renewal date", "Add extras to this card only"],
        },
    )
    return created, updated
