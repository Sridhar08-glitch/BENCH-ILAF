"""Text clean-up for the help assistant: English and Arabic, no libraries, no network. Pure functions.

normalise()  lower-case, Arabic letters made uniform, digits made Western, punctuation removed
tokens()     normalise, join common phrases ("sign in" -> "login"), split, drop stop words, stem, map synonyms
The same functions run on the questions and on the keywords of the knowledge base, so both sides always agree.
"""
import re

_DIACRITICS = re.compile("[ؐ-ًؚ-ٰٟۖ-ۭـ]")
_LETTERS = str.maketrans({
    "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ة": "ه", "ى": "ي", "ؤ": "و", "ئ": "ي", "ک": "ك", "ی": "ي", "گ": "ك", "پ": "ب",
    "چ": "ج", "ڤ": "ف",
})
_DIGITS = str.maketrans({**{chr(0x660 + i): str(i) for i in range(10)}, **{chr(0x6F0 + i): str(i) for i in range(10)}})
_NOT_WORD = re.compile(r"[^0-9a-zء-ي]+")
_REPEAT = re.compile(r"(.)\1{2,}")

# Phrases joined into one canonical word before the text is split. Left side is already normalised.
PHRASES = [
    # English
    (r"\b(log in|sign in|signin|login|logon|log on|logged in|logged into|signed in|signed into)\b", "login"),
    (r"\bbrand new\b", "new"),
    (r"\b(phone|mobile|cell|telephone) numbers?\b", "phone"),
    (r"\b(log out|sign out|signout|logout)\b", "logout"),
    (r"\b(sign up|signup|register|registration|create an account|create account|new account)\b", "register"),
    (r"\be ?mail\b", "email"),
    (r"\b(two step|2 step|2step|two factor|2 factor|2fa|twofactor|mfa|authenticator|authentication app|verification code)\b", "twostep"),
    (r"\b(qr ?codes?|qr|q r)\b", "qr"),
    (r"\bpass ?words?\b", "password"),
    (r"\b(whats ?app|watsapp|whatsap)\b", "whatsapp"),
    (r"\b(v ?cards?|contact file)\b", "vcard"),
    (r"\b(dark mode|night mode|dark theme|dark)\b", "darkmode"),
    (r"\b(right to left|rtl)\b", "rtl"),
    (r"\b(wallet pass|google wallet|apple wallet|apple pay wallet)\b", "wallet"),
    (r"\b(web ?hooks?)\b", "webhook"),
    (r"\b(api keys?)\b", "apikey"),
    (r"\bdont\b", "not"),
    (r"\b(can t|cant|cannot|can not|unable to|not able to)\b", "cannot"),
    (r"\b(wont|won t|doesn t|doesnt|isn t|isnt|didn t|didnt|aren t|arent|not working|not work)\b", "notwork"),
    (r"\b(how much|pricing|prices|price|cost|costs|fees?|expensive|cheap)\b", "price"),
    # Arabic
    (r"تسجيل الدخول|تسجيل دخول|الدخول الى الحساب|دخول الحساب|ادخل الى حسابي|لوجن|لوقن", "login"),
    (r"تسجيل الخروج|تسجيل خروج", "logout"),
    (r"انشاء حساب|حساب جديد|تسجيل حساب|اشتراك جديد في الموقع", "register"),
    (r"كلمه المرور|كلمه السر|كلمات المرور|الرقم السري|رمز الدخول|باسورد|الباسورد", "password"),
    (r"التحقق بخطوتين|التحقق الثنائي|التحقق الثنائيه|خطوتين|المصادقه الثنائيه|المصادقه بخطوتين|التحقق على خطوتين", "twostep"),
    (r"رمز qr|كيو ار|كيو آر|الكيو ار|باركود|رمز الاستجابه السريعه", "qr"),
    (r"الوضع الداكن|الوضع الليلي|وضع ليلي|وضع داكن|وضع مظلم|ثيم داكن|الثيم الداكن|دارك مود|الوضع المظلم|المظلم", "darkmode"),
    (r"من اليمين الى اليسار|اتجاه الكتابه", "rtl"),
    (r"واتس اب|واتساب|وتساب|الواتس", "whatsapp"),
    (r"جهات الاتصال|جهه الاتصال|جهه اتصال|جهات اتصال|جهات اتصالي", "contacts"),
    (r"ويب هوك|ويبهوك", "webhook"),
    (r"مفتاح api|مفاتيح api|مفتاح الربط|مفاتيح الربط", "apikey"),
    (r"محفظه جوجل|محفظه قوقل|محفظه ابل|بطاقه المحفظه|المحفظه الرقميه|المحفظه", "wallet"),
    (r"اضافات|اضافاتي|اضافتي", "extra"),
    (r"لا يعمل|لا تعمل|ما يشتغل|ما تشتغل|لا يشتغل|لا تشتغل|مو شغال|ما اشتغل|معطل|تعطل|لاتعمل|لايعمل", "notwork"),
    (r"لا استطيع|لا اقدر|ما اقدر|ما اعرف|لا يمكنني|ما اقدر|مش قادر|لم استطع|ما قدرت|لا يمكن", "cannot"),
    (r"كم سعر|كم تكلف|كم يكلف|كم التكلفه|كم الاسعار|سعر|اسعار|الاسعار|تكلفه|التكلفه|رسوم|بكم|كم ثمن|كم يبلغ", "price"),
]
_AR_BEFORE = "(?<![ء-ي])(?:وال|بال|كال|فال|لل|ال|و|ب|ل|ف)?"
_AR_AFTER = "(?:ها|هم|كم|نا|ي|ك|ه|ات)?(?![ء-ي])"


def _compile(pattern):
    if re.search("[ء-ي]", pattern):
        return re.compile(_AR_BEFORE + "(?:" + pattern + ")" + _AR_AFTER)
    return re.compile(pattern)


_PHRASES = [(_compile(p), r) for p, r in PHRASES]

_STOP_EN = set("""a an the i me my mine we our us you your yours he she it its they them their is are am was were be been being
do does did done have has had having will would shall should can could may might must to of in on at by for from with about as
into onto than then so if or and but not no yes this that these those there here what which whom whose when where why how
please pls plz hi hello hey thanks thank want wanna need needs like just also very really some any more most one
get gets got let lets tell know ok okay kindly still again already now today way thing things
wish able possible yet too just around out up down over under off per via etc""".split())
# words that carry meaning in a question and must stay even though they look small
_KEEP_EN = {"not", "no"}

_STOP_AR = set("""كيف ماذا ما هل اين متى لماذا لما من في على الى عن مع هذا هذه ذلك تلك انا انت نحن هو هي هم لي لك له لها لنا عندي
عندنا اريد ارغب ابغي ابغى ابي اود ممكن لو سمحت ارجو يمكن يمكنني استطيع اقدر كل او ان اذا ثم قد لقد كان كانت يكون تكون
وش ايش شلون ليش وين شو هاي هاد هذي هذا ده دي اللي الذي التي الى حول عند بعد قبل بين فقط جدا ايضا كذلك هنا هناك
اني انه انها اننا يا ايها مساعده مساعدة ساعدني ساعدوني اخبرني قل لي لو سمحت""".split())
_STOP_AR = {w for w in _STOP_AR}

_AR_PREFIXES = ("وال", "بال", "كال", "فال", "لل", "ال")
_AR_SUFFIXES = ("ات", "ون", "ين", "ان", "تي", "تك", "تها", "تهم", "ها", "هم", "هن", "كم", "نا", "ني", "ي", "ه", "ك")


def normalise(text):
    """Lower-case, Arabic letters unified, Arabic-Indic digits made Western, diacritics and punctuation removed."""
    text = str(text or "").lower().translate(_DIGITS)
    text = _DIACRITICS.sub("", text).translate(_LETTERS)
    text = text.replace("'", "").replace("’", "").replace("`", "")
    text = _NOT_WORD.sub(" ", text)
    text = _REPEAT.sub(lambda m: m.group(1) * 2, text)
    return " ".join(text.split())


def _is_arabic(word):
    return bool(word) and "ء" <= word[0] <= "ي"


def stem_ar(word):
    """A light Arabic stemmer: the article and a few prefixes, a few endings. Never shorter than three letters."""
    if len(word) <= 3:
        return word
    for p in _AR_PREFIXES:
        if word.startswith(p) and len(word) - len(p) >= 3:
            word = word[len(p):]
            break
    else:
        if word.startswith("و") and len(word) >= 5:
            word = word[1:]
    for s in _AR_SUFFIXES:
        if word.endswith(s) and len(word) - len(s) >= 3:
            word = word[: -len(s)]
            break
    # "ال" can follow a one-letter prefix (بالبطاقة was handled; ولل too). A final pass for "ل" + "ال".
    return word


def stem_en(word):
    """A light English stemmer that only has to make "cards", "card", "sharing" and "shared" agree."""
    if len(word) <= 3 or not word.isalpha():
        return word
    if word.endswith("ies") and len(word) > 4:
        word = word[:-3] + "y"
    elif word.endswith("sses"):
        word = word[:-2]
    elif word.endswith("ing") and len(word) > 5:
        word = word[:-3]
    elif word.endswith("ed") and len(word) > 4:
        word = word[:-2]
    elif word.endswith("es") and len(word) > 4 and (word[-3] in "sxz" or word.endswith(("ches", "shes"))):
        word = word[:-2]
    elif word.endswith("s") and not word.endswith(("ss", "us", "is")) and len(word) > 3:
        word = word[:-1]
    if word.endswith("y") and len(word) > 4:
        word = word[:-1] + "i"
    if word.endswith("e") and len(word) > 3:
        word = word[:-1]
    if len(word) > 3 and word[-1] == word[-2] and word[-1] not in "lsz":
        word = word[:-1]
    return word


def stem(word):
    return stem_ar(word) if _is_arabic(word) else stem_en(word)


# Words that mean the same thing for this product. Left side is written naturally and run through the same clean-up.
SYNONYM_GROUPS = [
    # English
    ["invoice", "receipt", "bill", "billing"],
    ["payment", "pay", "paid", "charge", "charged"],
    ["person", "people", "member", "employee", "colleague", "teammate", "user", "worker", "staff"],
    ["add", "create", "make", "new", "setup", "put", "place", "insert", "attach"],
    ["video", "clip", "footage", "movie"],
    ["customer", "client"],
    ["remove", "delete", "erase", "drop", "kick"],
    ["change", "edit", "update", "modify", "alter", "rename"],
    ["photo", "picture", "image", "pic", "avatar", "pfp"],
    ["phone", "mobile", "cell", "telephone"],
    ["invite", "invitation", "invited"],
    ["link", "url"],
    ["plan", "subscription", "package", "tier"],
    ["cancel", "stop", "unsubscribe"],
    ["problem", "issue", "error", "fail", "broken", "bug", "wrong", "trouble"],
    ["statistic", "analytics", "stats", "insight", "metric"],
    ["colour", "color"],
    ["centre", "center"],
    ["font", "typeface", "lettering"],
    ["offline", "paused"],
    ["publish", "published"],
    ["forgot", "forgotten", "lost", "forget"],
    ["turn", "switch", "toggle"],
    ["hide", "conceal"],
    ["enterprise", "enterprize"],
    ["export", "download"],
    ["scan", "scanning", "scanned", "scanner"],
    ["shop", "store", "product", "item", "sell", "selling"],
    ["appointment", "booking", "reservation", "reserve", "meeting", "schedule"],
    # Arabic
    ["فاتوره", "فواتير", "ايصال", "فوترة"],
    ["دفع", "سداد", "ادفع", "يدفع", "خصم", "دفعه"],
    ["شخص", "اشخاص", "عضو", "اعضاء", "موظف", "موظفين", "زميل", "زملاء", "فريق", "مستخدم"],
    ["اضافه", "اضف", "انشاء", "انشئ", "اعمل", "جديد", "اضيف", "احط", "ضع", "حط", "اضع", "ادرج"],
    ["حذف", "ازاله", "ازل", "احذف", "شيل", "امسح"],
    ["تغيير", "تعديل", "عدل", "غير", "تحديث", "حدث", "اغير", "اعدل"],
    ["صوره", "صور", "صورتي", "الصوره", "تصوير"],
    ["هاتف", "جوال", "موبايل", "تلفون"],
    ["دعوه", "دعوات", "ادعو", "ادعي"],
    ["رابط", "لينك", "وصله", "عنوان"],
    ["اشتراك", "باقه", "خطه", "اشتراكات", "باقات"],
    ["الغاء", "ايقاف", "وقف", "الغي"],
    ["مشكله", "خطا", "عطل", "فشل", "خلل", "مشاكل", "اخطاء"],
    ["احصائيات", "تحليلات", "احصاءات", "احصاء", "تحليل", "اداء"],
    ["لون", "الوان", "الوانها"],
    ["نشر", "انشر", "منشور", "انشرها"],
    ["نسيت", "ضاعت", "فقدت", "ضاع", "نسيان"],
    ["تفعيل", "فعل", "شغل", "تشغيل", "افعل", "اشغل"],
    ["اطفاء", "اطفي"],
    ["بطاقه", "كرت", "كارد", "كروت", "بطاقتي", "بطاقات"],
    ["عميل", "عملاء", "ليد", "زبون", "زبائن", "جهه"],
    ["حجز", "حجوزات", "موعد", "مواعيد", "احجز"],
    ["متجر", "منتج", "منتجات", "بيع"],
    ["تصدير", "صدر", "اصدر", "تنزيل", "نزل", "انزل", "تحميل", "حمل"],
    ["مسح", "امسح", "سكان", "سكانر"],
    ["مشاركه", "شارك", "اشارك", "مشاركتها"],
    ["زياره", "مشاهده", "مشاهدات", "زيارات", "زوار", "زائر"],
]


def _build_synonyms():
    out = {}
    for group in SYNONYM_GROUPS:
        words = []
        for w in group:
            s = stem(normalise(w).split()[0]) if normalise(w) else ""
            if s:
                words.append(s)
        if not words:
            continue
        head = words[0]
        for s in words:
            out.setdefault(s, head)
    return out


SYNONYMS = _build_synonyms()


def _stopwords():
    en = {normalise(w) for w in _STOP_EN}
    ar = {normalise(w) for w in _STOP_AR}
    return (en | ar) - _KEEP_EN


STOPWORDS = _stopwords()


def phrase_join(text):
    for pattern, repl in _PHRASES:
        text = pattern.sub(repl, text)
    return text


def tokens(text, synonyms=True):
    """The meaningful, stemmed words of a text as a list (order kept, repeats kept)."""
    text = phrase_join(normalise(text))
    out = []
    for word in text.split():
        if word in STOPWORDS:
            continue
        if word.isdigit() and len(word) < 3:
            continue
        s = stem(word)
        if s in STOPWORDS:
            continue
        if synonyms:
            s = SYNONYMS.get(s, s)
        out.append(s)
    return out


def distance(a, b, limit=3):
    """Edit distance with swaps of neighbouring letters counted as one change. Gives limit+1 when it is bigger."""
    if a == b:
        return 0
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev2 = None
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i] + [0] * len(b)
        for j, cb in enumerate(b, 1):
            cost = 0 if ca == cb else 1
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
            if prev2 is not None and i > 1 and j > 1 and ca == b[j - 2] and a[i - 2] == cb:
                cur[j] = min(cur[j], prev2[j - 2] + 1)
        prev2, prev = prev, cur
    return min(prev[-1], limit + 1)


def mask_personal(text, limit=300):
    """What may be kept of a question: e-mail addresses, web addresses and long runs of digits are replaced, the rest is trimmed."""
    text = " ".join(str(text or "").split())
    text = re.sub(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", "[email]", text)
    text = re.sub(r"(?:https?://|www\.)\S+", "[link]", text)
    text = text.translate(_DIGITS)
    text = re.sub(r"(?:\d[ \-().+]?){5,}", lambda m: "[number]" + (" " if m.group(0).endswith(" ") else ""), text)
    return text[:limit].strip()
