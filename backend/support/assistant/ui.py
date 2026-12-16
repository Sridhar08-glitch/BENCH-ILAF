"""The fixed sentences of the assistant (greeting, hand-off, locks) in English and Arabic.
The Arabic uses the words the web app shows (web/src/lib/i18n/ar). Product names (Enterprise, QR, NFC) stay in Latin letters."""

# key -> (English, Arabic)
TEXT = {
    "greeting.title": ("Hello", "مرحبًا"),
    "greeting.answer": (
        "Hi! I can answer questions about your cards, sharing, your team and billing. Ask me, or pick one below.",
        "مرحبًا! يمكنني الإجابة عن أسئلتك حول البطاقات والمشاركة والفريق والفوترة. اسألني أو اختر من الأسفل.",
    ),
    "thanks.title": ("You are welcome", "على الرحب والسعة"),
    "thanks.answer": ("Glad to help. Ask me anything else, or pick one below.", "يسعدني ذلك. اسألني عن أي شيء آخر أو اختر من الأسفل."),
    "bye.title": ("Goodbye", "إلى اللقاء"),
    "bye.answer": ("Goodbye! Press Chat with us any time you need me.", "إلى اللقاء! اضغط تحدث معنا في أي وقت تحتاجني فيه."),
    "human.title": ("Talk to a person", "التحدث مع شخص"),
    "human.answer": (
        "Of course. I can start a chat with our team. If nobody is online, send a message and we answer by email.",
        "بالتأكيد. يمكنني بدء محادثة مع فريقنا. إن لم يكن أحد متصلًا فأرسل رسالة وسنرد عبر البريد الإلكتروني.",
    ),
    "miss.title": ("I am not sure about that", "لست متأكدًا من ذلك"),
    "miss.answer": (
        "I could not find an answer to that. Try other words, pick a topic below, or talk to a person.",
        "لم أجد إجابة عن ذلك. جرّب كلمات أخرى أو اختر موضوعًا من الأسفل أو تحدث مع شخص.",
    ),
    "miss.again": (
        "I still cannot find it. A person can help you better.",
        "ما زلت لا أجد الإجابة. يستطيع شخص من فريقنا مساعدتك بشكل أفضل.",
    ),
    "suggest.title": ("Did you mean this?", "هل تقصد هذا؟"),
    "suggest.answer": ("I am not sure. Did you mean “{title}”? Pick it below, or talk to a person.", "لست متأكدًا. هل تقصد «{title}»؟ اخترها من الأسفل أو تحدث مع شخص."),
    "ambiguous.title": ("Which one do you mean?", "أي واحد تقصد؟"),
    "ambiguous.answer": ("I found a few answers that could fit. Pick one:", "وجدت عدة إجابات قد تناسب سؤالك. اختر واحدة:"),
    "sorry": ("I am sorry about this.", "نأسف لذلك."),
    "sensitive": (
        "This is best handled by a person, so I can pass you to our team.",
        "الأفضل أن يتولى هذا شخص من فريقنا، ويمكنني تحويلك إليه.",
    ),
    "verified": ("Your email is already verified.", "بريدك الإلكتروني متحقق منه بالفعل."),
    "alt": (
        "You can still work on your own card in Cards.",
        "يمكنك مع ذلك العمل على بطاقتك من البطاقات.",
    ),
    "lock.company": (
        "This is for company workspaces, and you are in a personal workspace. Create a company from the workspace menu to use it.",
        "هذه الميزة لمساحات الشركات، وأنت في مساحة شخصية. أنشئ شركة من قائمة مساحة العمل لتستخدمها.",
    ),
    "lock.manager": (
        "Only company owners and admins can do this. Ask your company admin.",
        "هذا متاح للمالك والمسؤول فقط. اطلب من مسؤول شركتك.",
    ),
    "lock.owner": (
        "Only the company owner can do this. Ask your company owner.",
        "هذا متاح لمالك الشركة فقط. اطلب من مالك شركتك.",
    ),
    "lock.enterprise": ("This is part of the Enterprise plan.", "هذه الميزة ضمن باقة Enterprise."),
    "lock.enterprise.owner": (
        "You can ask for a quote in Plan and billing.",
        "يمكنك طلب عرض سعر من الاشتراك والفوترة.",
    ),
    "lock.enterprise.admin": (
        "Ask your company owner to request a quote in Plan and billing.",
        "اطلب من مالك شركتك أن يطلب عرض سعر من الاشتراك والفوترة.",
    ),
    "lock.enterprise.employee": ("Ask your company owner about it.", "اسأل مالك شركتك عن ذلك."),
    "lock.enterprise.personal": (
        "Enterprise is for company workspaces. You can read about the plans in Plan and billing.",
        "Enterprise لمساحات الشركات. يمكنك قراءة تفاصيل الاشتراكات في الاشتراك والفوترة.",
    ),
}

# The first questions offered when nothing matched and after a greeting, by who is asking: (topic ids)
DEFAULT_QUICK = {
    "manager": ("invite_people", "brand_overview", "plans_overview", "contact_support"),
    "employee": ("edit_card", "share_qr", "design_locked", "contact_support"),
    "personal": ("create_card", "share_qr", "card_extras", "contact_support"),
    "visitor": ("start_personal", "plans_overview", "forgot_password", "contact_support"),
}


def t(key, lang, **values):
    en, ar = TEXT[key]
    text = ar if lang == "ar" else en
    return text.format(**values) if values else text
