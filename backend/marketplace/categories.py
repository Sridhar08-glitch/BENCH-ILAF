"""The fixed list of shop categories, with the English and Arabic names (the web app shows its own copy of these words)."""
CATEGORIES = [
    ("food", "Food", "طعام"),
    ("restaurants_cafes", "Restaurants and cafes", "مطاعم ومقاهي"),
    ("sweets_bakery", "Sweets and bakery", "حلويات ومخبوزات"),
    ("fashion", "Fashion", "أزياء"),
    ("beauty_care", "Beauty and care", "جمال وعناية"),
    ("home_decor", "Home and decor", "منزل وديكور"),
    ("crafts_handmade", "Crafts and handmade", "حرف ومصنوعات يدوية"),
    ("gifts_flowers", "Gifts and flowers", "هدايا وورود"),
    ("electronics", "Electronics", "إلكترونيات"),
    ("kids", "Kids", "أطفال"),
    ("health_wellness", "Health and wellness", "صحة وعافية"),
    ("services", "Services", "خدمات"),
    ("digital_products", "Digital products", "منتجات رقمية"),
    ("other", "Other", "أخرى"),
]
KEYS = [key for key, _en, _ar in CATEGORIES]


def labels():
    return [{"key": key, "en": en, "ar": ar} for key, en, ar in CATEGORIES]
