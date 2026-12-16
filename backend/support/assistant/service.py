"""Builds the answer of the assistant, keeps the log and the staff statistics. The server never runs an action: it only names it."""
from datetime import timedelta

from django.core.cache import cache
from django.db.models import Count, Max, Q
from django.utils import timezone

from ilaf.utils import iso

from . import engine, textnorm, ui
from .kb import BY_ID
from .links import ACTION_IDS, ACTIONS, LINKS
from .viewer import Viewer

MAX_TEXT = 400
RETENTION_DAYS = 180
MISS_TTL = 30 * 60
INTENT_TITLES = {
    "intent_greeting": "greeting", "intent_thanks": "thanks", "intent_bye": "bye", "intent_human": "human",
}
_OFF_WORDS = {"off", "stop", "unsubscribe", "disable", "cancel", "mute", "ايقاف", "الغاء", "وقف", "اطفاء", "اطفي", "لا", "بلا", "الغي"}


# ---------------------------------------------------------------- pieces
def _pick(lang, pair):
    return pair[1] if lang == "ar" else pair[0]


def topic_text(topic, lang):
    title, answer, steps = topic["ar" if lang == "ar" else "en"]
    return title, answer, list(steps)


def link_json(key, lang):
    href, en, ar = LINKS[key]
    return {"label": ar if lang == "ar" else en, "href": href}


def action_json(action_id, lang):
    label_en, label_ar, confirm_en, confirm_ar = ACTIONS[action_id]
    return {"id": action_id, "label": label_ar if lang == "ar" else label_en, "confirm": confirm_ar if lang == "ar" else confirm_en}


def quick_json(topic_id, lang):
    title = topic_text(BY_ID[topic_id], lang)[0]
    return {"label": title, "topic": topic_id}


def defaults_for(viewer, exclude=()):
    return [t for t in ui.DEFAULT_QUICK[viewer.group] if t in BY_ID and t not in exclude]


def lock_for(topic, viewer, lang):
    """None when the person can use the feature, else {kind, feature, message, href, plan} naming who or what unlocks it."""
    needs = topic.get("needs") or ()
    if isinstance(needs, str):
        needs = (needs,)
    feature = topic.get("feature")
    for need in needs:
        if need == "enterprise":
            if viewer.enterprise:
                continue
            sentence = topic.get("lock") or {}
            base = sentence.get("ar" if lang == "ar" else "en") or ui.t("lock.enterprise", lang)
            if viewer.signed_in and viewer.kind == "company" and viewer.role == "owner":
                tail = ui.t("lock.enterprise.owner", lang)
            elif viewer.signed_in and viewer.kind == "company" and viewer.role == "admin":
                tail = ui.t("lock.enterprise.admin", lang)
            elif viewer.signed_in and viewer.kind == "company":
                tail = ui.t("lock.enterprise.employee", lang)
            else:
                tail = ui.t("lock.enterprise.personal", lang)
            return {"kind": "plan", "feature": feature or "enterprise", "message": f"{base} {tail}", "href": LINKS["billing"][0]}
        if not viewer.signed_in:
            continue  # a visitor has no role or workspace to check: the general answer is shown
        if need == "company" and viewer.kind != "company":
            return {"kind": "role", "feature": feature or "company", "message": ui.t("lock.company", lang), "href": LINKS["home"][0]}
        if need == "manager" and viewer.role == "employee":
            return {"kind": "role", "feature": feature or "manager", "message": ui.t("lock.manager", lang), "href": LINKS["cards"][0]}
        if need == "owner" and viewer.role in ("admin", "employee"):
            return {"kind": "role", "feature": feature or "owner", "message": ui.t("lock.owner", lang), "href": LINKS["cards"][0]}
    roles = topic.get("roles")
    if roles and viewer.signed_in and viewer.role and viewer.role not in roles:
        return {"kind": "role", "feature": feature or "role", "message": ui.t("lock.manager", lang), "href": LINKS["cards"][0]}
    return None


def _allowed_actions(topic_actions, viewer, norm_words):
    out = []
    for action_id in topic_actions:
        if action_id not in ACTION_IDS:
            continue
        if action_id in ("reset_password_email", "weekly_report_off", "weekly_report_on", "open_billing_portal") and not viewer.signed_in:
            continue
        if action_id == "resend_verification" and (not viewer.signed_in or viewer.email_verified):
            continue
        if action_id == "open_billing_portal" and viewer.role != "owner":
            continue
        out.append(action_id)
    if "weekly_report_off" in out and "weekly_report_on" in out:
        if norm_words & _OFF_WORDS:
            out.remove("weekly_report_on")
        elif norm_words & {"on", "enable", "start", "تفعيل", "شغل", "افعل", "فعل"}:
            out.remove("weekly_report_off")
    return out


def _with_human(actions, ticket=True):
    for action_id in ("talk_to_human",) + (("open_ticket",) if ticket else ()):
        if action_id not in actions:
            actions.append(action_id)
    return actions


def _miss_count(key, matched):
    if not key:
        return 0
    if matched:
        cache.delete(key)
        return 0
    count = int(cache.get(key) or 0) + 1
    cache.set(key, count, MISS_TTL)
    return count


# ---------------------------------------------------------------- the answer
def respond(text, lang, viewer, path="", topic_id=None, miss_key=""):
    """The whole answer as a dict (without the log id). Returns (data, log) where log = {topic, matched, handoff}."""
    lang = "ar" if lang == "ar" else "en"
    norm = textnorm.normalise(text)
    words = set(norm.split())
    index = engine.default_index()
    angry = engine.detect_angry(text or "", norm)
    result = {"intent": None, "kind": "none", "topic": None, "candidates": []}
    if topic_id and topic_id in BY_ID:
        result.update(kind="topic", topic=topic_id)
    else:
        result = engine.analyse(index, text or "", path or "")
        angry = result["angry"]
    out = {
        "topic": None, "matched": False, "title": "", "answer": "", "steps": [], "links": [], "locked": None, "actions": [],
        "quick_replies": [], "handoff": False,
    }
    action_ids = []

    if result["intent"]:
        name = result["intent"]
        out["topic"] = f"intent_{name}"
        out["matched"] = True
        out["title"] = ui.t(f"{name}.title", lang)
        out["answer"] = ui.t(f"{name}.answer", lang)
        out["quick_replies"] = [quick_json(t, lang) for t in defaults_for(viewer)]
        if name == "human":
            out["handoff"] = True
            action_ids = _with_human([])
        _miss_count(miss_key, True)
    elif result["kind"] == "topic":
        topic = BY_ID[result["topic"]]
        title, answer, steps = topic_text(topic, lang)
        lock = lock_for(topic, viewer, lang)
        out.update(topic=topic["id"], matched=True, title=title)
        links = list(topic["links"])
        if lock:
            out["locked"] = {"feature": lock["feature"], "message": lock["message"], "href": lock["href"]}
            if lock["kind"] == "plan":
                out["answer"] = f"{lock['message']}\n\n{answer}"
                links = ["billing"]
            else:
                alt = topic.get("alt")
                alt_text = (alt or {}).get(lang) if alt else None
                out["answer"] = f"{lock['message']}\n\n{alt_text or ui.t('alt', lang)}"
                links = ["cards"]
        else:
            out["answer"], out["steps"] = answer, steps
            if topic["id"] == "email_not_verified" and viewer.signed_in and viewer.email_verified:
                out["answer"] = f"{ui.t('verified', lang)}\n\n{answer}"
            action_ids = _allowed_actions(topic["actions"], viewer, words)
        out["links"] = [link_json(k, lang) for k in links]
        related = [r for r in topic["related"] if r in BY_ID and r != topic["id"]]
        for filler in defaults_for(viewer, exclude=[topic["id"], *related]):
            if len(related) >= 4:
                break
            if len(related) < 2:
                related.append(filler)
        out["quick_replies"] = [quick_json(r, lang) for r in related[:4]]
        if topic.get("sensitive"):
            out["handoff"] = True
            out["answer"] = f"{out['answer']}\n\n{ui.t('sensitive', lang)}"
            action_ids = _with_human(action_ids)
        _miss_count(miss_key, True)
    elif result["kind"] == "ambiguous":
        out["matched"] = True
        out["title"] = ui.t("ambiguous.title", lang)
        out["answer"] = ui.t("ambiguous.answer", lang)
        out["quick_replies"] = [quick_json(tid, lang) for tid, _ in result["candidates"][:3] if tid in BY_ID]
        if len(out["quick_replies"]) < 2:
            out["quick_replies"] += [quick_json(t, lang) for t in defaults_for(viewer)][: 2 - len(out["quick_replies"])]
        _miss_count(miss_key, True)
    else:
        misses = _miss_count(miss_key, False)
        out["handoff"] = True
        if result["kind"] == "suggest" and result["topic"] in BY_ID:
            guess = result["topic"]
            title = topic_text(BY_ID[guess], lang)[0]
            out["title"] = ui.t("suggest.title", lang)
            out["answer"] = ui.t("suggest.answer", lang, title=title)
            quick = [guess] + defaults_for(viewer, exclude=[guess])
        else:
            out["title"] = ui.t("miss.title", lang)
            out["answer"] = ui.t("miss.answer", lang)
            quick = defaults_for(viewer)
        if misses >= 2:
            out["answer"] = f"{out['answer']}\n\n{ui.t('miss.again', lang)}"
        out["quick_replies"] = [quick_json(t, lang) for t in quick[:4]]
        action_ids = _with_human([], ticket=True)

    if angry:
        out["handoff"] = True
        if not out["answer"].startswith(("I am sorry", "نأسف")):
            out["answer"] = f"{ui.t('sorry', lang)} {out['answer']}"
        action_ids = _with_human(action_ids)
    # a visitor cannot run actions that need a session; they are dropped, never faked
    action_ids = [a for a in dict.fromkeys(action_ids) if a in ACTION_IDS]
    out["actions"] = [action_json(a, lang) for a in action_ids]
    return out


# ---------------------------------------------------------------- the log
def log_row(data, text, lang, viewer, user, session_hash):
    from support.models import BotLog

    topic = data["topic"] or ""
    return BotLog.objects.create(
        text=textnorm.mask_personal(text, 300), language="ar" if lang == "ar" else "en", role=viewer.role,
        plan_kind=viewer.plan_kind, topic=topic, matched=bool(data["matched"]), handoff=bool(data["handoff"]),
        session_hash="" if user is not None else session_hash, user=user,
    )


def prune(now=None, days=RETENTION_DAYS):
    from support.models import BotLog

    now = now or timezone.now()
    deleted, _ = BotLog.objects.filter(created_at__lt=now - timedelta(days=days)).delete()
    return deleted


def topic_title(topic_id):
    topic = BY_ID.get(topic_id)
    if topic:
        return topic["en"][0]
    name = INTENT_TITLES.get(topic_id)
    if name:
        return ui.t(f"{name}.title", "en")
    return topic_id


def stats(days=30, now=None):
    """What staff see: totals, the busiest topics and the questions nobody could answer."""
    from support.models import BotLog

    now = now or timezone.now()
    rows = BotLog.objects.filter(created_at__gte=now - timedelta(days=days))
    agg = rows.aggregate(
        n_asked=Count("id"), n_matched=Count("id", filter=Q(matched=True)), n_unmatched=Count("id", filter=Q(matched=False)),
        n_handed_off=Count("id", filter=Q(handoff=True)), n_helpful=Count("id", filter=Q(helpful=True)), n_not_helpful=Count("id", filter=Q(helpful=False)),
    )
    totals = {key: agg[f"n_{key}"] for key in ("asked", "matched", "unmatched", "handed_off", "helpful", "not_helpful")}
    topics = []
    per_topic = rows.exclude(topic="").values("topic").annotate(
        count=Count("id"), n_helpful=Count("id", filter=Q(helpful=True)), n_not=Count("id", filter=Q(helpful=False)),
    ).order_by("-count", "topic")
    for row in per_topic[:100]:
        topics.append({
            "topic": row["topic"], "title": topic_title(row["topic"]), "count": row["count"], "helpful": row["n_helpful"], "not_helpful": row["n_not"],
        })
    unanswered = []
    per_text = rows.filter(matched=False).exclude(text="").values("text").annotate(count=Count("id"), last_at=Max("created_at")).order_by("-count", "-last_at")
    for row in per_text[:100]:
        unanswered.append({"text": row["text"], "count": row["count"], "last_at": iso(row["last_at"])})
    return {"totals": totals, "topics": topics, "unanswered": unanswered}
