"""The plan set (minor units, QAR). One list used by `manage.py seed_plans` and by the data migration billing/0012.

Sold today: professional, starter, team (and enterprise by quote only). free is the 7-day trial. The rest are RETIRED: not listed,
not sold to new customers, still working for customers who have them until their period ends (nothing is deleted).
Prices are editable by staff in Billing > Plans afterwards; seed_plans never overwrites an existing row unless --reset is given.
"""
from .features import NEW_PLAN_KEYS

ALL = "all"
RETIRED_CODES = ("personal", "business", "company", "growth", "card")

PLANS = [
    {
        # Not sold: a personal workspace gets it for 7 days when it first publishes (billing.services.ensure_trial). It includes
        # nothing paid; an account without any subscription row behaves the same.
        "code": "free", "name": "Free", "name_ar": "مجاني", "kind": "personal", "interval": "month",
        "price_minor": 0, "currency": "QAR", "max_cards": 1, "per_seat": False, "min_seats": 1,
        "features": ["1 digital card for 7 days", "QR code and NFC link", "50 faces, 50 below-card layouts, 50 animations"],
        "features_ar": ["بطاقة رقمية واحدة لمدة 7 أيام", "رمز QR ورابط NFC", "وجوه وتصاميم أسفل البطاقة وحركات متنوعة"],
        "feature_keys": NEW_PLAN_KEYS["free"], "included_extras": [], "allow_extras": False, "sort_order": 0,
    },
    {
        "code": "professional", "name": "Professional", "name_ar": "احترافي", "kind": "personal", "interval": "year",
        "price_minor": 19000, "price_month_minor": 1900, "price_year_minor": 19000,
        "extra_card_month_minor": 1000, "extra_card_year_minor": 10000,
        "currency": "QAR", "max_cards": 1, "per_seat": False, "min_seats": 1, "max_seats": None,
        "features": [
            "One digital card with QR code and NFC link", "Events and registrations", "Full analytics", "People network",
            "Webhooks and API keys", "Add only the extras you need, one card at a time", "Extra cards when you need them",
        ],
        "features_ar": [
            "بطاقة رقمية واحدة مع رمز QR ورابط NFC", "الفعاليات والتسجيلات", "إحصاءات كاملة", "شبكة الأشخاص",
            "الويب هوك ومفاتيح API", "أضف الإضافات التي تحتاجها فقط، لكل بطاقة على حدة", "بطاقات إضافية عند الحاجة",
        ],
        "feature_keys": NEW_PLAN_KEYS["professional"], "included_extras": [], "allow_extras": True, "sort_order": 1,
    },
    {
        "code": "starter", "name": "Starter", "name_ar": "البداية", "kind": "personal", "interval": "year",
        "price_minor": 50000, "price_month_minor": 5000, "price_year_minor": 50000,
        "extra_card_month_minor": 2500, "extra_card_year_minor": 25000,
        "currency": "QAR", "max_cards": 1, "per_seat": False, "min_seats": 1, "max_seats": None,
        "features": [
            "One digital card with QR code and NFC link", "Every extra included", "Home business store and orders",
            "Events and registrations", "Full analytics", "People network", "Extra cards when you need them",
        ],
        "features_ar": [
            "بطاقة رقمية واحدة مع رمز QR ورابط NFC", "جميع الإضافات مشمولة", "متجر منزلي وطلبات",
            "الفعاليات والتسجيلات", "إحصاءات كاملة", "شبكة الأشخاص", "بطاقات إضافية عند الحاجة",
        ],
        "feature_keys": NEW_PLAN_KEYS["starter"], "included_extras": ALL, "allow_extras": False, "sort_order": 2,
    },
    {
        # Per seat: each seat is one card. 5 to 50 seats; more is Enterprise.
        "code": "team", "name": "Team", "name_ar": "الفريق", "kind": "company", "interval": "year",
        "price_minor": 35000, "price_month_minor": 3500, "price_year_minor": 35000,
        "extra_card_month_minor": None, "extra_card_year_minor": None,
        "currency": "QAR", "max_cards": 1, "per_seat": True, "min_seats": 5, "max_seats": 50,
        "features": [
            "One card per team member (5 to 50 seats)", "Every extra included", "Locked brand design", "Team management and CSV import",
            "Store, events and full analytics", "People network", "Webhooks and API keys",
        ],
        "features_ar": [
            "بطاقة لكل عضو في الفريق (من 5 إلى 50 مقعدًا)", "جميع الإضافات مشمولة", "تصميم ثابت بهوية الشركة",
            "إدارة الفريق واستيراد ملف CSV", "المتجر والفعاليات والإحصاءات الكاملة", "شبكة الأشخاص", "الويب هوك ومفاتيح API",
        ],
        "feature_keys": NEW_PLAN_KEYS["team"], "included_extras": ALL, "allow_extras": False, "sort_order": 3,
    },
    {
        # Sold by quote only: no list price. Staff set the seats and the price per customer (billing.enterprise); the customer
        # accepts and pays, and the plan renews like the others. It includes every feature.
        "code": "enterprise", "name": "Enterprise", "name_ar": "المؤسسات", "kind": "company", "interval": "year",
        "price_minor": 0, "price_month_minor": None, "price_year_minor": None,
        "currency": "QAR", "max_cards": 1, "per_seat": True, "min_seats": 1, "max_seats": None,
        "features": [
            "Everything in Team", "Suggested connections and partnership proposals", "Departments, teams and the company directory",
            "Field rules and approvals", "Activity log", "Webhooks, API keys and CRM connectors", "Custom domain and sign-in rules",
        ],
        "features_ar": [
            "كل ما في باقة الفريق", "اقتراحات التواصل ومقترحات الشراكة", "الإدارات والفرق ودليل الشركة", "قواعد الحقول والموافقات",
            "سجل النشاط", "الويب هوك ومفاتيح API وربط أنظمة CRM", "نطاق خاص وقواعد تسجيل الدخول",
        ],
        "feature_keys": NEW_PLAN_KEYS["enterprise"], "included_extras": ALL, "allow_extras": False, "sort_order": 4,
    },
    # ---- retired: not sold and not listed; existing customers keep them until their period ends.
    {
        "code": "personal", "name": "Personal", "name_ar": "شخصي", "kind": "personal", "interval": "year",
        "price_minor": 4900, "price_year_minor": 4900, "currency": "QAR", "max_cards": 1, "per_seat": False, "min_seats": 1,
        "features": ["1 digital card", "QR code and NFC link", "Contact saving and leads", "Basic analytics"],
        "features_ar": ["بطاقة رقمية واحدة", "رمز QR ورابط NFC", "حفظ جهات الاتصال والعملاء المحتملين", "إحصاءات أساسية"],
        "active": False, "sort_order": 10,
    },
    {
        "code": "business", "name": "Business", "name_ar": "أعمال", "kind": "personal", "interval": "year",
        "price_minor": 9900, "price_year_minor": 9900, "currency": "QAR", "max_cards": 5, "per_seat": False, "min_seats": 1,
        "features": ["5 digital cards", "Everything in Personal", "Full analytics"],
        "features_ar": ["عدة بطاقات رقمية", "كل ما في الباقة الشخصية", "إحصاءات كاملة"],
        "active": False, "sort_order": 11,
    },
    {
        "code": "company", "name": "Company", "name_ar": "شركة", "kind": "company", "interval": "year",
        "price_minor": 3900, "monthly_price_minor": 490, "price_month_minor": 490, "price_year_minor": 3900,
        "currency": "QAR", "max_cards": 1, "per_seat": True, "min_seats": 5,
        "features": ["One card per team member", "Locked brand design", "Team management and CSV import", "Company-wide analytics and leads"],
        "features_ar": ["بطاقة لكل عضو في الفريق", "تصميم ثابت بهوية الشركة", "إدارة الفريق واستيراد ملف CSV", "إحصاءات وعملاء محتملون على مستوى الشركة"],
        "active": False, "sort_order": 12,
    },
    {
        "code": "growth", "name": "Growth", "name_ar": "النمو", "kind": "company", "interval": "month",
        "price_minor": 10000, "price_month_minor": 10000, "currency": "QAR", "max_cards": 1, "per_seat": True, "min_seats": 1,
        "features": ["Everything in Professional", "Suggested connections", "Partnership proposals", "Advanced analytics"],
        "features_ar": ["كل ما في الباقة الاحترافية", "اقتراحات التواصل", "مقترحات الشراكة", "إحصاءات متقدمة"],
        "active": False, "sort_order": 13, "feature_keys": NEW_PLAN_KEYS["growth"],
    },
]
