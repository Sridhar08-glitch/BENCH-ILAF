"""Ask for the right business contact in your own words, and a ready introduction message.

"I'm looking for a company that provides corporate interior design in Qatar" becomes an industry, a country, a city and a few
keywords, and the listed cards are ranked against them. It is rules and word lists, not an AI model: it runs here, sends nothing
outside and only reads cards whose owners chose to be listed (the same opt-in as Discover and the suggestions).

`parse` and `score` are pure functions; `ask` reads the listings. English and Arabic.
"""
import re

from ilaf.countries import COUNTRIES
from ilaf.i18n import language_or_default, tr
from support.assistant.textnorm import normalise

from . import discover, services
from .models import CardListing

LIMIT = 10
POOL = 600
MAX_KEYWORDS = 6
MAX_INTRO = 300  # the length of a connection note
POINTS = {"industry": 3, "city": 2, "country": 1, "keyword": 2}
KEYWORD_CAP = 3  # keyword hits beyond this add nothing, so a long text card cannot outrank a better match

# Words that carry no meaning for the search (already normalised: lower case, Arabic letters made uniform).
STOP = set(normalise(w) for w in """
a an the i im i'm we our my me you your is are be to of for in on at by with from and or that which who whom this these those
looking look searching search find need needs want wants require requires seek seeking company companies business businesses
provides provide providing provider providers offers offer offering services service firm firms someone anyone any some good best
top please can could would should there here near around based located
""".split()) | set(normalise(w) for w in """
ابحث ابحثعن ابغى ابي اريد احتاج نبحث نريد شركه شركات مؤسسه مؤسسات يقدم تقدم تقدم خدمات خدمه في من الى علي على عن مع او و التي الذي
الذين هذا هذه ذلك افضل اي احد شخص يوجد قريب
""".split())

# industry slug -> words that point to it (normalised, whole words or two-word phrases).
INDUSTRY_WORDS = {
    "technology": "software app apps website web tech technology it cloud cyber ai digital saas developer development برمجه تقنيه تكنولوجيا تطبيقات موقع",
    "finance": "finance financial bank banking accounting accountant audit investment insurance loan تمويل مالي بنك محاسبه محاسب تدقيق استثمار تامين",
    "healthcare": "health healthcare medical clinic hospital pharmacy dental doctor صحه طبي عياده مستشفي صيدليه طبيب",
    "real-estate": "real estate property properties realty broker landlord عقار عقارات عقاري سمسار",
    "retail": "retail shop store shops stores wholesale تجزئه متجر محل",
    "hospitality": "hotel hotels restaurant restaurants catering cafe tourism travel فندق مطعم ضيافه سياحه سفر",
    "media": "media advertising agency publishing video production printing photography اعلام اعلان اعلانات انتاج طباعه تصوير",
    "education": "education school training academy tutor university course تعليم مدرسه تدريب اكاديميه جامعه",
    "construction": "construction contractor contracting builder building civil supplier suppliers materials engineering mep hvac steel cement انشاءات مقاول مقاولات بناء مواد هندسه توريد مورد",
    "logistics": "logistics shipping freight transport transportation delivery warehouse cargo شحن نقل توصيل مستودع لوجستيات",
    "energy": "energy oil gas solar power petroleum طاقه نفط غاز شمسيه",
    "legal": "legal law lawyer lawyers attorney notary قانوني قانون محامي محاماه",
    "consulting": "consultant consultants consulting advisory advisor strategy management استشاري استشارات مستشار ادارة",
    "marketing": "marketing agency branding seo social campaign campaigns pr تسويق علامه حملات",
    "government": "government ministry municipality public sector حكومه وزاره بلديه",
    "nonprofit": "nonprofit charity foundation ngo volunteer خيري جمعيه مؤسسه خيريه",
    "manufacturing": "manufacturing factory manufacturer production industrial تصنيع مصنع صناعي",
    "creative": "design designer interior interiors architecture architect graphic creative art studio decor تصميم مصمم ديكور معماري هندسه داخليه فن",
    "sports": "sports fitness gym coach training club رياضه لياقه نادي مدرب",
}
_WORD_TO_INDUSTRY = {}
for _slug, _words in INDUSTRY_WORDS.items():
    for _w in _words.split():
        _WORD_TO_INDUSTRY.setdefault(normalise(_w), _slug)
# Two-word phrases the single-word table cannot see ("real estate", "interior design").
_PHRASE_TO_INDUSTRY = {"real estate": "real-estate", "interior design": "creative", "social media": "marketing", "هندسه داخليه": "creative", "تصميم داخلي": "creative"}


def _country_table():
    table = {}
    for code, names in COUNTRIES.items():
        for name in (names["en"], names["ar"]):
            table[normalise(name)] = code
    for alias, code in (("uk", "GB"), ("usa", "US"), ("uae", "AE"), ("emirates", "AE"), ("ksa", "SA"), ("saudi", "SA"), ("الامارات", "AE"), ("السعوديه", "SA")):
        table[normalise(alias)] = code
    return table


_COUNTRIES = _country_table()


def _phrase_in(text, phrase):
    return re.search(rf"(?<![0-9a-zء-ي]){re.escape(phrase)}(?![0-9a-zء-ي])", text) is not None


def parse(text, cities=()):
    """Read a request. Returns {"industry", "country", "city", "keywords"}; `cities` are the known city names (any case)."""
    plain = normalise(text or "")[:300]
    industry = ""
    for phrase, slug in _PHRASE_TO_INDUSTRY.items():
        if _phrase_in(plain, normalise(phrase)):
            industry = slug
            break
    country = ""
    consumed = set()
    for name in sorted(_COUNTRIES, key=len, reverse=True):  # "saudi arabia" before "saudi"
        if name and _phrase_in(plain, name):
            country = _COUNTRIES[name]
            consumed.update(name.split())
            break
    city = ""
    for name in sorted({normalise(c) for c in cities if c}, key=len, reverse=True):
        if name and _phrase_in(plain, name):
            city = name
            consumed.update(name.split())
            break
    words = [w for w in plain.split() if w]
    if not industry:
        for w in words:
            if w in _WORD_TO_INDUSTRY:
                industry = _WORD_TO_INDUSTRY[w]
                break
    keywords = []
    for w in words:
        if w in STOP or w in consumed or len(w) < 3 or w.isdigit() or w in keywords:
            continue
        keywords.append(w)
    return {"industry": industry, "country": country, "city": city, "keywords": keywords[:MAX_KEYWORDS]}


def score(parsed, listing):
    """(points, reasons, matched keywords) for one listing against a parsed request. Pure."""
    reasons, matched = [], []
    if parsed["industry"] and (listing.industry or "") == parsed["industry"]:
        reasons.append("industry")
    if parsed["city"] and normalise(listing.city or "") == parsed["city"]:
        reasons.append("city")
    if parsed["country"] and (listing.country or "").upper() == parsed["country"]:
        reasons.append("country")
    text = listing.search_text or ""
    for w in parsed["keywords"]:
        if w in text:
            matched.append(w)
    points = sum(POINTS[r] for r in reasons) + POINTS["keyword"] * min(len(matched), KEYWORD_CAP)
    if matched:
        reasons.append("keyword")
    return points, reasons, matched


def ask(user, request, text, limit=LIMIT):
    """The listed cards that fit the request, best first: {"parsed", "results"}. Each result carries `score`, `reasons` and `matched`."""
    qs = discover.eligible_listings().exclude(card__owner=user)
    hidden = services.hidden_user_ids(user)
    if hidden:
        qs = qs.exclude(card__owner_id__in=hidden)
    cities = list(qs.exclude(city="").values_list("city", flat=True).distinct()[:500])
    parsed = parse(text, cities)
    has_content = bool(parsed["industry"] or parsed["keywords"])
    if not (has_content or parsed["country"] or parsed["city"]):
        return {"parsed": parsed, "results": []}
    if parsed["country"]:
        qs = qs.filter(country=parsed["country"])
    if parsed["city"]:
        qs = qs.filter(city__iexact=next((c for c in cities if normalise(c) == parsed["city"]), parsed["city"]))
    rows = list(qs.select_related("card__workspace", "card__owner").order_by("id")[:POOL])
    scored = []
    for row in rows:
        points, reasons, matched = score(parsed, row)
        # With something to look for, a card must match it: a country or city alone is not an answer, and when an industry was
        # understood a single stray keyword is not enough (two keywords, or the industry itself, are).
        if has_content:
            fits = ("industry" in reasons or len(matched) >= 2) if parsed["industry"] else bool(matched)
            if not fits:
                continue
        if points > 0:
            scored.append((row, points, reasons, matched))
    scored.sort(key=lambda r: (-r[1], r[0].card.name or "", r[0].pk))
    chosen, seen = [], set()
    for row, points, reasons, matched in scored:
        if row.card.owner_id in seen:
            continue
        seen.add(row.card.owner_id)
        chosen.append((row, points, reasons, matched))
        if len(chosen) >= limit:
            break
    status = services.network_status(user, [r.card.owner_id for r, *_ in chosen])
    results = [
        {**discover.result_json(row, request, status.get(row.card.owner_id, "none"), None), "score": points, "reasons": reasons, "matched": matched}
        for row, points, reasons, matched in chosen
    ]
    return {"parsed": parsed, "results": results}


# ---------------------------------------------------------------- the introduction
def draft_intro(user, target_card, mine=None):
    """A short, polite first message from `user` to the owner of `target_card`, in the user's language. `mine` is the user's own card
    (their listed card, else their first one) and gives the name, role and company. Returns the text."""
    lang = language_or_default(user.language)
    name = (mine.name if mine and mine.name else user.full_name or user.email.split("@")[0]).strip()
    role = " ".join(x for x in (mine.title if mine else "", ("@ " + mine.company) if mine and mine.company else "") if x).strip()
    first = (target_card.name or "").split(" ")[0] or tr(lang, "there")
    opening = tr(lang, "Hello {first}, I am {name}{role}.", first=first, name=name, role=(", " + role) if role else "")
    listing = CardListing.objects.filter(card=target_card).first()
    topic = (listing.headline if listing and listing.headline else "") or target_card.company or ""
    if topic:
        reason = tr(lang, "I came across your profile on BENCH and your work in {topic} looks relevant to what I do.", topic=topic)
    else:
        reason = tr(lang, "I came across your profile on BENCH and would like to connect.")
    close = tr(lang, "Would you be open to a short chat? Thank you.")
    text = "\n\n".join([opening, reason, close])
    if len(text) > MAX_INTRO:  # a connection note holds 300 characters: use the short reason, then cut at a space
        text = "\n\n".join([opening, tr(lang, "I came across your profile on BENCH and would like to connect."), close])
    if len(text) > MAX_INTRO:
        text = text[:MAX_INTRO].rsplit(" ", 1)[0]
    return text
