"""The matching engine of the help assistant. Pure and deterministic: the same question always gives the same answer.

How it works
  1. The question is cleaned (textnorm.tokens). Words the knowledge base does not know are matched to the nearest known
     word when they are one or two letters off (typos).
  2. Every topic has keywords (single words or short phrases, English and Arabic together). A keyword counts when all its
     words are in the question. Rarer words are worth more (inverse document frequency); a phrase is worth more than its
     words alone; a keyword that matches only in part gives a small credit.
  3. The best topic must pass a minimum score. When the runner-up is too close the answer is "which one do you mean".
  4. The page the person is on (`path`) lifts the topics that belong to it.
Small intents (hello, thanks, bye, "talk to a person") are answered before the topics are scored.
Nothing here touches the database or the network.
"""
import math
from collections import defaultdict

from . import textnorm

MIN_SCORE = 1.7  # below this nothing matched
SOFT_SCORE = 0.8  # between this and MIN_SCORE a clear leader is offered as a question ("did you mean")
AMBIGUOUS_RATIO = 0.88  # a runner-up this close to the best makes the answer a question
PATH_BOOST = 1.2
CANDIDATES = 4
GENERIC_DF = 12  # a one-word keyword used by this many topics is ignored (it is too general)

GREETING = {
    "hi", "hello", "hey", "hiya", "yo", "morning", "evening", "afternoon", "good", "greetings", "salam", "salaam", "assalam", "alaykum",
    "مرحبا", "اهلا", "هلا", "السلام", "عليكم", "صباح", "مساء", "الخير", "النور", "اهلين", "مرحبتين", "حياك", "حياكم", "يا", "هاي", "هلو",
    "ورحمه", "الله", "وبركاته", "وعليكم", "there", "all", "team", "bench", "support",
}
THANKS = {
    "thanks", "thank", "you", "thx", "ty", "cheers", "great", "perfect", "awesome", "nice", "cool", "good", "ok", "okay", "got", "it", "very", "much",
    "so", "a", "lot", "appreciated", "appreciate", "helpful", "that", "helped", "works", "now", "all", "right",
    "شكرا", "شكرن", "مشكور", "مشكوره", "تسلم", "يعطيك", "العافيه", "ممتاز", "رائع", "جزاك", "الله", "خير", "جميل", "تمام", "ماشي", "اوكي", "مفيد",
    "كثير", "جزيلا", "يسلمو", "يسلموا", "الف", "عافيه", "ساعدني", "ساعدتني", "وصلت", "فهمت",
}
BYE = {
    "bye", "goodbye", "cya", "later", "see", "you", "soon", "good", "night", "take", "care", "that", "is", "all", "thats", "nothing", "else",
    "وداعا", "السلامه", "مع", "الى", "اللقاء", "تصبح", "خير", "باي", "في", "امان", "الله", "لا", "شيء", "اخر", "شكرا",
}
HUMAN_PHRASES = [
    "talk to a human", "talk to human", "talk to a person", "talk to a real person", "talk to someone", "talk to an agent", "talk to a agent",
    "speak to a human", "speak to a person", "speak to someone", "speak to an agent", "speak with a person", "speak with someone",
    "chat with a human", "chat with a person", "chat with someone", "chat with an agent", "chat to a human", "chat to a person",
    "real person", "real human", "live person", "live agent", "human agent", "a human", "an agent", "support agent", "customer service",
    "customer care", "customer support", "representative", "operator", "need a person", "need a human", "need someone",
    "need help from a person", "help from a person", "help from a human", "connect me to", "connect me with", "transfer me",
    "talk to support", "speak to support", "talk to your team", "talk to the team", "talk with support", "get me a human",
    "contact a human", "contact a person", "someone from support", "somebody from support", "human please", "person please",
    "اتكلم مع شخص", "اتحدث مع شخص", "اتكلم مع موظف", "اتحدث مع موظف", "اتواصل مع موظف", "اتواصل مع شخص", "اكلم موظف", "اكلم شخص",
    "اكلم حد", "اتكلم مع حد", "كلم موظف", "موظف خدمه العملاء", "خدمه العملاء", "خدمه عملاء", "ممثل خدمه", "مندوب", "شخص حقيقي",
    "انسان حقيقي", "شخص حقيقي", "اريد انسان", "ابغى انسان", "ابي انسان", "ابغى موظف", "ابي موظف", "اريد موظف", "اريد التحدث مع", "اتحدث مع الدعم",
    "اتكلم مع الدعم", "اكلم الدعم", "كلمني حد", "حد من الدعم", "شخص من الدعم", "فريق الدعم بشريا", "محادثه مع موظف", "محادثه مع شخص",
    "اريد شخص", "ابغى شخص", "ابي شخص", "لا اريد روبوت", "ما ابغى روبوت", "مو روبوت",
]
ANGRY_WORDS = {
    "terrible", "awful", "useless", "worst", "scam", "scammers", "ridiculous", "stupid", "hate", "angry", "furious", "unacceptable",
    "rubbish", "garbage", "sucks", "disgusting", "lawyer", "sue", "complaint", "complain", "fraud", "cheated", "cheat", "stole",
    "liar", "liars", "idiot", "idiots", "pathetic", "nonsense", "crap", "damn", "shit", "wtf", "horrible", "joke", "unprofessional",
    "سيء", "سييء", "سيئه", "زفت", "احتيال", "نصب", "نصابين", "حرامي", "حراميه", "سرقه", "غاضب", "مستاء", "غضبان", "مقرف", "فاشل", "اسوا",
    "لعنه", "حقير", "كذابين", "كذاب", "شكوي", "شكوى", "محامي", "مهزله", "قرف", "تافه", "غبي", "زبالة", "زباله", "احتياليه", "مستفز",
}
ANGRY_PHRASES = ["fed up", "waste of time", "waste of money", "not acceptable", "never again", "worst service", "مو معقول", "ما يصير كذا", "خسارة فيكم", "خساره فيكم", "مضيعه للوقت"]


def _word_in(words, hay):
    return any(w in hay for w in words)


def detect_angry(raw, norm):
    words = set(norm.split())
    if words & {textnorm.normalise(w) for w in ANGRY_WORDS}:
        return True
    padded = f" {norm} "
    if any(f" {textnorm.normalise(p)} " in padded for p in ANGRY_PHRASES):
        return True
    return raw.count("!") >= 3 and len(words) >= 3


_HUMAN = [f" {textnorm.normalise(p)} " for p in HUMAN_PHRASES]
_GREETING = {textnorm.normalise(w) for w in GREETING}
_THANKS = {textnorm.normalise(w) for w in THANKS}
_BYE = {textnorm.normalise(w) for w in BYE}
_GREET_CORE = {textnorm.normalise(w) for w in (
    "hi", "hello", "hey", "hiya", "yo", "morning", "evening", "afternoon", "greetings", "salam", "salaam", "assalam", "مرحبا", "اهلا", "هلا",
    "السلام", "صباح", "مساء", "اهلين", "مرحبتين", "حياك", "حياكم", "هاي", "هلو", "عليكم")}
_THANK_CORE = {textnorm.normalise(w) for w in (
    "thanks", "thank", "thx", "ty", "cheers", "appreciated", "appreciate", "شكرا", "شكرن", "مشكور", "مشكوره", "تسلم", "يعطيك", "العافيه",
    "جزاك", "يسلمو", "يسلموا", "جزيلا")}
_BYE_CORE = {textnorm.normalise(w) for w in (
    "bye", "goodbye", "cya", "later", "وداعا", "باي", "اللقاء", "السلامه", "امان")}


def detect_intent(norm):
    """greeting, thanks, bye or human for a short message or an explicit request, else None."""
    padded = f" {norm} "
    if any(p in padded for p in _HUMAN):
        return "human"
    words = norm.split()
    if not words or len(words) > 7:
        return None
    ws = set(words)
    if ws & _BYE_CORE and ws <= (_BYE | _THANKS | _GREETING):
        return "bye"
    if ws & _THANK_CORE and ws <= (_THANKS | _GREETING | _BYE):
        return "thanks"
    if ws & _GREET_CORE and ws <= (_GREETING | _THANKS):
        return "greeting"
    return None


class Index:
    """The keyword index of the knowledge base."""

    def __init__(self, topics):
        self.topics = {t["id"]: t for t in topics}
        self.entries = {}  # topic id -> [(tuple of tokens, weight, negative)]
        df = defaultdict(set)
        shrunk, single = [], []  # (topic, word): a phrase that stop-word removal left as one word / a keyword written as one word
        for t in topics:
            rows, seen = [], {}
            for lang in ("en", "ar"):
                for raw in t.get("kw", {}).get(lang, []):
                    weight, negative = 1.0, False
                    if raw.startswith("+"):
                        weight, raw = 2.0, raw[1:]
                    elif raw.startswith("~"):
                        negative, raw = True, raw[1:]
                    toks = tuple(dict.fromkeys(textnorm.tokens(raw)))
                    if not toks:
                        continue
                    if len(toks) == 1 and weight == 1.0:
                        (shrunk if len(raw.split()) > 1 else single).append((t["id"], toks[0]))
                    key = (toks, negative)
                    if key in seen:  # the same words written twice: the stronger weight stays
                        pos = seen[key]
                        rows[pos] = (toks, max(rows[pos][1], weight), negative)
                        continue
                    seen[key] = len(rows)
                    rows.append((toks, weight, negative))
                    if not negative:
                        for tok in toks:
                            df[tok].add(t["id"])
            self.entries[t["id"]] = rows
        n = max(len(topics), 1)
        written_single = set(single)
        for tid, word in shrunk:
            if len(df[word]) > 6 and (tid, word) not in written_single:
                self.entries[tid] = [r for r in self.entries[tid] if r[0] != (word,) or r[2]]
        # a single word that half the topics use (card, add, person) says nothing alone: its keyword is dropped
        common = {tok for tok, ids in df.items() if len(ids) >= GENERIC_DF}
        for tid, rows in self.entries.items():
            self.entries[tid] = [r for r in rows if r[2] or len(r[0]) > 1 or r[0][0] not in common or r[1] > 1]
        self.idf = {tok: math.log(1 + n / len(ids)) for tok, ids in df.items()}
        self.df = {tok: len(ids) for tok, ids in df.items()}
        # the words a typo may be corrected to: the words of the index and every member of a synonym group
        self.words_by_len = defaultdict(list)
        for tok in sorted(set(self.idf) | set(textnorm.SYNONYMS)):
            self.words_by_len[len(tok)].append(tok)

    # ------------------------------------------------------------ typos
    def correct(self, word):
        """A known word near an unknown one (one letter off for short words, two for long ones), else the word itself."""
        if word in self.idf or word in textnorm.SYNONYMS or len(word) < 4 or word.isdigit():
            return word
        arabic = textnorm._is_arabic(word)
        if arabic:
            # Arabic clitics: one-letter prefixes (to book = لحجز, I scan = امسح) are taken off when the rest is a known word.
            for cut in range(1, 3):
                rest = word[cut:]
                if len(rest) >= 3 and (rest in self.idf or rest in textnorm.SYNONYMS):
                    return rest
            if len(word) < 5:
                return word
        limit = 1 if len(word) < 8 else 2
        best = None
        for length in range(max(len(word) - limit, 4), len(word) + limit + 1):
            for cand in self.words_by_len.get(length, ()):
                if cand[0] != word[0] and len(word) < 6:
                    continue
                d = textnorm.distance(word, cand, limit)
                if d <= limit:
                    key = (d, -self.df.get(cand, 0), cand)
                    if best is None or key < best[0]:
                        best = (key, cand)
        return best[1] if best else word

    def question_tokens(self, text):
        out = []
        for tok in textnorm.tokens(text):
            fixed = self.correct(tok)
            out.append(textnorm.SYNONYMS.get(fixed, fixed))
        return out

    # ------------------------------------------------------------ scoring
    def score(self, topic_id, qlist, qset, qweight):
        covered, score = set(), 0.0
        rows = self.entries[topic_id]
        negative_hit = False
        matched, partial = [], []
        for toks, weight, negative in rows:
            if negative:
                if set(toks) <= qset:
                    negative_hit = True
                continue
            if set(toks) <= qset:
                matched.append((toks, weight))
            elif len(toks) >= 2 and set(toks) & qset:
                partial.append(toks)
        matched.sort(key=lambda m: (-len(m[0]), -m[1], m[0]))
        for toks, weight in matched:
            fresh = [tok for tok in toks if tok not in covered]
            old = [tok for tok in toks if tok in covered]
            multiplier = 1 + 0.3 * (len(toks) - 1)
            if len(toks) > 1 and _contiguous(toks, qlist):
                multiplier *= 1.25
            score += weight * multiplier * sum(self.idf.get(tok, 0) for tok in fresh)
            score += 0.2 * weight * sum(self.idf.get(tok, 0) for tok in old)
            covered.update(toks)
        seen = set(covered)
        for toks in partial:
            for tok in toks:
                if tok in qset and tok not in seen:
                    score += 0.3 * self.idf.get(tok, 0)
                    seen.add(tok)
        if score and qweight:
            coverage = sum(self.idf.get(tok, 0) for tok in covered & qset) / qweight
            score *= 0.6 + 0.4 * min(coverage, 1.0)
        if negative_hit:
            score *= 0.4
        return score

    def rank(self, text, path=""):
        qlist = self.question_tokens(text)
        qset = set(qlist)
        qweight = sum(self.idf.get(tok, 0) for tok in qset)
        scored = []
        for topic_id, topic in self.topics.items():
            s = self.score(topic_id, qlist, qset, qweight)
            if s > 0 and path and any(path.startswith(p) for p in topic.get("paths", ())):
                s *= PATH_BOOST
            if s > 0:
                scored.append((round(s, 4), topic_id))
        scored.sort(key=lambda r: (-r[0], r[1]))
        return [(tid, s) for s, tid in scored[:CANDIDATES]]


def _contiguous(toks, qlist):
    """True when the keyword's words stand together, in the same order, in the question."""
    n = len(toks)
    return any(tuple(qlist[i:i + n]) == toks for i in range(len(qlist) - n + 1))


def analyse(index, text, path=""):
    """What the engine understood: {intent, angry, kind: topic|ambiguous|none, topic, candidates}."""
    norm = textnorm.normalise(text)
    out = {"intent": None, "angry": detect_angry(str(text or ""), norm), "kind": "none", "topic": None, "candidates": [], "tokens": []}
    out["intent"] = detect_intent(norm)
    if out["intent"]:
        return out
    ranked = index.rank(text, path)
    out["candidates"] = ranked
    out["tokens"] = index.question_tokens(text)
    if not ranked:
        return out
    if ranked[0][1] < MIN_SCORE:
        if ranked[0][1] >= SOFT_SCORE and (len(ranked) < 2 or ranked[0][1] >= 1.6 * ranked[1][1]):
            out["kind"] = "suggest"
            out["topic"] = ranked[0][0]
        return out
    top = ranked[0]
    second = ranked[1] if len(ranked) > 1 and ranked[1][1] >= MIN_SCORE else None
    if second and second[1] >= AMBIGUOUS_RATIO * top[1]:
        out["kind"] = "ambiguous"
        out["candidates"] = [c for c in ranked if c[1] >= MIN_SCORE and c[1] >= AMBIGUOUS_RATIO * top[1] * 0.85][:3]
        return out
    out["kind"] = "topic"
    out["topic"] = top[0]
    return out


_INDEX = None


def default_index():
    global _INDEX
    if _INDEX is None:
        from .kb import TOPICS

        _INDEX = Index(TOPICS)
    return _INDEX


__all__ = ["Index", "analyse", "default_index", "detect_intent", "detect_angry", "MIN_SCORE"]
