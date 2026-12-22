"""Arabic texts of the contact follow-up reminders and the contact organising messages. Merged into the main catalogue by `locale_ar.py`."""


def _forms(one, two, few, many, other):
    return {"one": one, "two": two, "few": few, "many": many, "other": other}


TEXTS = {
    "A contact": "جهة اتصال",
    " and {n} more": " و{n} آخرين",
    "Time to follow up": "حان وقت المتابعة",
    "Open my contacts": "افتح جهات اتصالي",
    "Use a date such as 2026-12-27.": "استخدم تاريخًا مثل 2026-12-27.",
    "Choose a date in the next ten years.": "اختر تاريخًا خلال السنوات العشر القادمة.",
    "Send a status, an assignee, a category or a follow-up date.": "أرسل حالة أو مسؤولًا أو فئة أو تاريخ متابعة.",
    "Choose the profile to save.": "اختر الملف الشخصي المراد حفظه.",
    "We could not find that profile.": "لم نتمكن من العثور على هذا الملف الشخصي.",
    "That is your own profile.": "هذا ملفك الشخصي.",
    "there": "هناك",
    "Hello {first}, I am {name}{role}.": "مرحبًا {first}، أنا {name}{role}.",
    "I came across your profile on BENCH and your work in {topic} looks relevant to what I do.": "اطلعت على ملفك في BENCH، ويبدو أن عملك في {topic} مرتبط بما أقوم به.",
    "I came across your profile on BENCH and would like to connect.": "اطلعت على ملفك في BENCH وأرغب في التواصل معك.",
    "Would you be open to a short chat? Thank you.": "هل يناسبك حديث قصير؟ شكرًا لك.",
    "Write what you are looking for.": "اكتب ما تبحث عنه.",
    "Keep it under 300 characters.": "اجعله أقل من 300 حرف.",
}

PLURALS = {
    "Follow up with {n} contact today": _forms(
        "تابع مع جهة اتصال واحدة اليوم", "تابع مع جهتي اتصال اليوم", "تابع مع {n} جهات اتصال اليوم",
        "تابع مع {n} جهة اتصال اليوم", "تابع مع {n} جهة اتصال اليوم",
    ),
    "{n} contact is waiting for your follow-up:": _forms(
        "جهة اتصال واحدة تنتظر متابعتك:", "جهتا اتصال تنتظران متابعتك:", "{n} جهات اتصال تنتظر متابعتك:",
        "{n} جهة اتصال تنتظر متابعتك:", "{n} جهة اتصال تنتظر متابعتك:",
    ),
}
