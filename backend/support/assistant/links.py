"""The web screens the assistant may point to and the safe actions the web app may offer.

LINKS: key -> (href, English label, Arabic label). The labels are the words the web app shows (see web/src/lib/i18n).
ACTIONS: the fixed list of action ids. The server never runs them: the web app runs them with the person's own session
against the existing endpoints, after asking the `confirm` question."""

LINKS = {
    "home": ("/app", "Home", "الرئيسية"),
    "cards": ("/app/cards", "Cards", "البطاقات"),
    "share": ("/app/share", "Share", "مشاركة"),
    "share_nfc": ("/app/share/nfc", "NFC", "NFC"),
    "share_wallet": ("/app/share/wallet", "Wallet pass", "بطاقة المحفظة"),
    "share_signature": ("/app/share/signature", "Email signature", "توقيع البريد الإلكتروني"),
    "share_event": ("/app/share/event", "Event mode", "وضع الفعاليات"),
    "share_embed": ("/app/share/embed", "Embed", "تضمين"),
    "contacts": ("/app/contacts", "Contacts", "جهات الاتصال"),
    "scan": ("/app/contacts/scan", "Scan a paper card", "مسح بطاقة ورقية"),
    "orders": ("/app/orders", "Orders", "الطلبات"),
    "products": ("/app/products", "Products", "المنتجات"),
    "customers": ("/app/customers", "Customers", "العملاء"),
    "network": ("/app/network", "Network", "الشبكة"),
    "discover": ("/app/discover", "Discover", "اكتشف"),
    "partnerships": ("/app/partnerships", "Partnerships", "الشراكات"),
    "referrals": ("/app/referrals", "Referrals", "الإحالات"),
    "bookings": ("/app/bookings", "Bookings", "الحجوزات"),
    "analytics": ("/app/analytics", "Analytics", "التحليلات"),
    "people": ("/app/people", "People", "الأشخاص"),
    "invite": ("/app/people?invite=1", "Invite people", "دعوة أشخاص"),
    "departments": ("/app/people?view=departments", "Departments", "الأقسام"),
    "brand": ("/app/brand", "Brand center", "مركز الهوية"),
    "brand_look": ("/app/brand?tab=look", "Look", "المظهر"),
    "brand_domain": ("/app/brand?tab=domain", "Domain", "النطاق"),
    "brand_rules": ("/app/brand?tab=rules", "Rules and approvals", "القواعد والموافقات"),
    "brand_templates": ("/app/brand?tab=templates", "Templates and requests", "القوالب والطلبات"),
    "directory": ("/app/directory", "Directory", "الدليل"),
    "activity": ("/app/activity", "Activity", "النشاط"),
    "billing": ("/app/billing", "Plan and billing", "الاشتراك والفوترة"),
    "settings": ("/app/settings", "Settings", "الإعدادات"),
    "settings_company": ("/app/settings/company", "Company trust", "ثقة الشركة"),
    "settings_signin": ("/app/settings/sign-in", "Sign-in methods", "طرق تسجيل الدخول"),
    "settings_security": ("/app/settings/security", "Security", "الأمان"),
    "settings_devices": ("/app/settings/devices", "Signed-in devices", "الأجهزة المسجّل دخولها"),
    "settings_notifications": ("/app/settings/notifications", "Weekly report", "التقرير الأسبوعي"),
    "settings_privacy": ("/app/settings/privacy", "Privacy and data", "الخصوصية والبيانات"),
    "settings_integrations": ("/app/settings/integrations", "Integrations", "التكاملات"),
    "settings_developers": ("/app/settings/developers", "Developers", "المطورون"),
    "help": ("/app/help", "Help centre", "مركز المساعدة"),
    "support": ("/app/support", "Support", "الدعم"),
    "support_new": ("/app/support/new", "New request", "طلب جديد"),
    "login": ("/login", "Sign in", "تسجيل الدخول"),
    "forgot": ("/forgot", "Forgot password", "نسيت كلمة المرور"),
    "register": ("/register", "Create account", "إنشاء حساب"),
    "contact": ("/contact", "Contact us", "تواصل معنا"),
}

# id -> (English label, Arabic label, English question, Arabic question)
ACTIONS = {
    "reset_password_email": (
        "Email me a reset link", "أرسل لي رابط إعادة التعيين",
        "Send a password reset link to your email address?", "هل تريد إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني؟",
    ),
    "resend_verification": (
        "Resend the verification email", "أعد إرسال رسالة التحقق",
        "Send the verification email again?", "هل تريد إرسال رسالة التحقق مرة أخرى؟",
    ),
    "open_ticket": (
        "Send a message to support", "أرسل رسالة إلى الدعم",
        "Open a support request now?", "هل تريد فتح طلب دعم الآن؟",
    ),
    "talk_to_human": (
        "Talk to a person", "تحدث مع شخص",
        "Start a chat with our team?", "هل تريد بدء محادثة مع فريقنا؟",
    ),
    "weekly_report_off": (
        "Turn off the weekly report", "إيقاف التقرير الأسبوعي",
        "Turn off the weekly report emails?", "هل تريد إيقاف رسائل التقرير الأسبوعي؟",
    ),
    "weekly_report_on": (
        "Turn on the weekly report", "تفعيل التقرير الأسبوعي",
        "Turn on the weekly report emails?", "هل تريد تفعيل رسائل التقرير الأسبوعي؟",
    ),
    "open_billing_portal": (
        "Open Manage billing", "افتح إدارة الفوترة",
        "Open the billing portal to manage your card and renewal?", "هل تريد فتح بوابة الفوترة لإدارة بطاقتك والتجديد؟",
    ),
}
ACTION_IDS = tuple(ACTIONS)
