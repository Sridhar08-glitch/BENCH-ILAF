"""Arabic texts of the e-mail alerts (new lead, view milestone, busy day). Merged into the main catalogue by `locale_ar.py`."""


def _forms(one, two, few, many, other):
    return {"one": one, "two": two, "few": few, "many": many, "other": other}


TEXTS = {
    "Only an owner or admin of a company can ask for all company leads.": "يمكن لمالك الشركة أو مسؤولها فقط طلب تنبيهات كل عملاء الشركة المحتملين.",
    "Made a design template": "أنشأ قالب تصميم",
    "Changed a design template": "عدّل قالب تصميم",
    "Deleted a design template": "حذف قالب تصميم",
    "Applied a design template to everyone it is for": "طبّق قالب تصميم على كل من يخصهم",
    "Your company controls the look of your card.": "شركتك هي التي تتحكم في مظهر بطاقتك.",
    "Enter a template name.": "أدخل اسم القالب.",
    "You already have a template with this name.": "لديك قالب بهذا الاسم بالفعل.",
    "Choose none, company or department.": "اختر بدون أو الشركة أو قسمًا.",
    "Choose a department.": "اختر قسمًا.",
    "Choose a department of this company.": "اختر قسمًا من هذه الشركة.",
    "Choose who the template is for before you lock it.": "اختر لمن القالب قبل أن تقفله.",
    "Another template is already set for this group. Change that one first.": "هناك قالب آخر مخصص لهذه المجموعة. غيّر ذلك القالب أولًا.",
    "You can keep up to 20 templates.": "يمكنك الاحتفاظ بما يصل إلى 20 قالبًا.",
    "Choose a card of this company.": "اختر بطاقة من هذه الشركة.",
    "a contact form": "نموذج التواصل",
    "a meeting request": "طلب اجتماع",
    "a scanned card": "بطاقة ممسوحة",
    "an event": "فعالية",
    "your card": "بطاقتك",
    "You get this because the alert is on. Unsubscribe in one click: {url}": "تصلك هذه الرسالة لأن التنبيه مفعّل. إلغاء الاشتراك بنقرة واحدة: {url}",
    "Change your alerts: {url}": "غيّر تنبيهاتك: {url}",
    "New lead on {card}": "عميل محتمل جديد على {card}",
    "You have a new lead": "لديك عميل محتمل جديد",
    "{name} got in touch through {via} on {card}.": "تواصل معك {name} عبر {via} على {card}.",
    "{card} reached {n} views": "وصلت {card} إلى {n} مشاهدة",
    "{card} has now been viewed {n} times.": "تمت مشاهدة {card} الآن {n} مرة.",
    "A new milestone": "إنجاز جديد",
    "{card} had a busy day: {n} views": "يوم حافل لـ {card}: {n} مشاهدة",
    "{card} was viewed {n} times yesterday, much more than usual.": "تمت مشاهدة {card} {n} مرة أمس، أكثر بكثير من المعتاد.",
    "More views than usual": "مشاهدات أكثر من المعتاد",
}

PLURALS = {
    "{n} new lead on {card}": _forms(
        "عميل محتمل جديد على {card}", "عميلان محتملان جدد على {card}", "{n} عملاء محتملين جدد على {card}",
        "{n} عميلًا محتملًا جديدًا على {card}", "{n} عميل محتمل جديد على {card}",
    ),
    "You have {n} new lead": _forms(
        "لديك عميل محتمل جديد", "لديك عميلان محتملان جديدان", "لديك {n} عملاء محتملين جدد",
        "لديك {n} عميلًا محتملًا جديدًا", "لديك {n} عميل محتمل جديد",
    ),
    "{n} new lead came in on {card}.": _forms(
        "وصل عميل محتمل جديد على {card}.", "وصل عميلان محتملان جديدان على {card}.", "وصل {n} عملاء محتملين جدد على {card}.",
        "وصل {n} عميلًا محتملًا جديدًا على {card}.", "وصل {n} عميل محتمل جديد على {card}.",
    ),
}

PATTERNS = []
