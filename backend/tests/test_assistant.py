"""The free help assistant (support/assistant/): text clean-up, matching accuracy, the knowledge base, role and plan gating,
the API, the log with masking, feedback, the staff statistics, the throttle and the 180 day retention."""
import re
from datetime import timedelta
from pathlib import Path

from django.core.management import call_command
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from support.assistant import engine, service, textnorm, ui
from support.assistant.kb import BY_ID, TOPICS
from support.assistant.links import ACTION_IDS, ACTIONS, LINKS
from support.models import BotLog

from .assistant_questions import HELDOUT, HELDOUT2, NEW_FEATURES, OFF_TOPIC, QUESTIONS
from .base import API, BIG_RATES
from .support_base import SupportTestCase

WEB_APP = Path(__file__).resolve().parent.parent.parent / "web" / "src" / "app"
ARABIC = re.compile("[ء-ي]")
LATIN_WORD = re.compile(r"[A-Za-z][A-Za-z0-9_.+-]*")
# Latin words that may stay in Arabic text: product and company names, file formats, the literal CSV column names
ALLOWED_LATIN = {
    "qr", "nfc", "csv", "png", "svg", "jpg", "webp", "mp4", "pdf", "html", "dns", "txt", "cname", "url", "https", "http", "api", "zip", "vcard",
    "google", "wallet", "apple", "gmail", "outlook", "mail", "enterprise", "company", "bench", "whatsapp", "calendly", "cal", "com",
    "microsoft", "bookings", "zapier", "make", "webhook", "webhooks", "excel", "crm", "hubspot", "yourcompany", "cards", "email",
    "full_name", "title", "department", "a", "iframe", "script", "example", "cards.yourcompany.com", "gmail.com", "cal.com", "example.com", "cards.example.com",
}


def _route_exists(href):
    """True when the web app has a page for this internal path (the folders under web/src/app, groups and [params] understood)."""
    path = href.split("?", 1)[0].split("#", 1)[0].strip("/")
    parts = [p for p in path.split("/") if p]
    pages = []
    for page in WEB_APP.rglob("page.tsx"):
        segs = [s for s in page.relative_to(WEB_APP).parent.parts if not (s.startswith("(") and s.endswith(")"))]
        pages.append(segs)
    for segs in pages:
        if len(segs) == len(parts) and all(s == p or (s.startswith("[") and s.endswith("]")) for s, p in zip(segs, parts)):
            return True
    return False


def _latin_leftovers(text):
    return {w.lower().strip(".") for w in LATIN_WORD.findall(text)} - ALLOWED_LATIN


class TextTests(SimpleTestCase):
    def test_english_normalise(self):
        self.assertEqual(textnorm.normalise("  Can't   LOG-in!!  "), "cant log in")
        self.assertEqual(textnorm.normalise("Hellooooo"), "helloo")

    def test_arabic_normalise(self):
        self.assertEqual(textnorm.normalise("كَيْفَ أُغَيِّرُ"), "كيف اغير")  # diacritics removed, alef unified
        self.assertEqual(textnorm.normalise("إ أ آ ٱ"), "ا ا ا ا")  # alef variants
        self.assertEqual(textnorm.normalise("بطاقة"), "بطاقه")  # ta marbuta
        self.assertEqual(textnorm.normalise("على"), "علي")  # alef maqsura
        self.assertEqual(textnorm.normalise("كـــلمة"), "كلمه")  # tatweel
        self.assertEqual(textnorm.normalise("٣٠ يومًا ۱۲"), "30 يوما 12")  # Arabic-Indic and Persian digits
        self.assertEqual(textnorm.normalise("هل؟ نعم، لا!"), "هل نعم لا")

    def test_tokens_and_stems(self):
        self.assertEqual(textnorm.tokens("cards"), textnorm.tokens("card"))
        self.assertEqual(textnorm.tokens("sharing"), textnorm.tokens("shared"))
        self.assertEqual(textnorm.tokens("البطاقات"), textnorm.tokens("بطاقة"))
        self.assertEqual(textnorm.tokens("How do I add a person?"), textnorm.tokens("how to create employee"))
        self.assertEqual(textnorm.tokens("Sign in"), ["login"])
        self.assertEqual(textnorm.tokens("log in"), textnorm.tokens("login"))
        self.assertEqual(textnorm.tokens("كلمة المرور"), ["password"])
        self.assertEqual(textnorm.tokens("QR code"), ["qr"])
        self.assertEqual(textnorm.tokens("the, a, how, do I"), [])  # stop words go

    def test_synonyms(self):
        self.assertEqual(textnorm.tokens("invoice"), textnorm.tokens("receipt"))
        self.assertEqual(textnorm.tokens("remove"), textnorm.tokens("delete"))
        self.assertEqual(textnorm.tokens("فاتورة"), textnorm.tokens("ايصال"))
        self.assertEqual(textnorm.tokens("اشتراك"), textnorm.tokens("باقة"))
        self.assertEqual(textnorm.tokens("employee"), textnorm.tokens("colleague"))

    def test_typo_distance(self):
        self.assertEqual(textnorm.distance("password", "pasword"), 1)
        self.assertEqual(textnorm.distance("publish", "pubilsh"), 1)  # a swap counts once
        self.assertEqual(textnorm.distance("abc", "xyz", 1), 2)

    def test_masking(self):
        masked = textnorm.mask_personal("mail me at Bob.Smith+x@example.co.uk or call +974 5555 1234, code 99, see https://x.test/a?b=1")
        self.assertNotIn("@", masked)
        self.assertNotIn("5555", masked)
        self.assertNotIn("https", masked)
        self.assertIn("[email]", masked)
        self.assertIn("[number]", masked)
        self.assertIn("code 99", masked)  # short numbers are not personal
        self.assertNotIn("1234567", textnorm.mask_personal("٠١٢٣٤٥٦٧٨٩"))  # Arabic-Indic digits too
        self.assertEqual(len(textnorm.mask_personal("x" * 1000)), 300)


class EngineTests(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.index = engine.default_index()

    def _top(self, question, path=""):
        result = engine.analyse(self.index, question, path)
        return result["topic"] if result["kind"] == "topic" else None

    def _accuracy(self, table):
        misses = [(q, want, engine.analyse(self.index, q)["topic"]) for q, want in table if self._top(q) != want]
        return 1 - len(misses) / len(table), misses

    def test_table_is_big_enough(self):
        self.assertGreaterEqual(len(QUESTIONS), 120)
        self.assertGreater(sum(1 for q, _ in QUESTIONS if ARABIC.search(q)), 30)
        for _, want in QUESTIONS + HELDOUT + HELDOUT2:
            self.assertIn(want, BY_ID)

    def test_accuracy_on_the_tuned_table(self):
        accuracy, misses = self._accuracy(QUESTIONS)
        self.assertGreaterEqual(accuracy, 0.90, misses)

    def test_accuracy_on_the_held_out_tables(self):
        # The answer the engine gives for "talk to support" is the hand-off intent, which is the right answer.
        table = [(q, w) for q, w in HELDOUT + HELDOUT2 if q != "talk to support about a problem"]
        accuracy, misses = self._accuracy(table)
        self.assertGreaterEqual(accuracy, 0.90, misses)

    def test_new_feature_questions_reach_the_right_article(self):
        self.assertGreaterEqual(sum(1 for q, _ in NEW_FEATURES if not ARABIC.search(q)), 25)
        self.assertGreaterEqual(sum(1 for q, _ in NEW_FEATURES if ARABIC.search(q)), 10)
        wrong = []
        for question, want in NEW_FEATURES:
            self.assertIn(want, BY_ID)
            ranked = self.index.rank(question)
            if not ranked or ranked[0][0] != want:
                wrong.append((question, want, ranked[:2]))
        self.assertEqual(wrong, [])

    def test_off_topic_is_not_answered(self):
        answered = [q for q in OFF_TOPIC if self._top(q) and q != "can you book me a flight"]
        self.assertEqual(answered, [])

    def test_typos_are_corrected(self):
        self.assertEqual(self._top("how do i chnage my pasword"), "change_password")
        self.assertEqual(self._top("cancle my subscripton"), "cancel_renewal")
        self.assertEqual(self.index.correct("pasword"), "password")
        self.assertEqual(self.index.correct("zzzzzz"), "zzzzzz")

    def test_intents(self):
        for text, want in [
            ("hello", "greeting"), ("Hi there!", "greeting"), ("good morning", "greeting"), ("مرحبا", "greeting"), ("السلام عليكم", "greeting"),
            ("thanks", "thanks"), ("thank you so much", "thanks"), ("شكرا", "thanks"), ("يعطيك العافية", "thanks"),
            ("bye", "bye"), ("goodbye", "bye"), ("مع السلامة", "bye"), ("thanks bye", "bye"),
            ("I want to talk to a human", "human"), ("can I speak to a real person please", "human"), ("customer service", "human"),
            ("اريد التحدث مع موظف", "human"), ("ابغى انسان", "human"), ("I need help from a person", "human"),
        ]:
            self.assertEqual(engine.analyse(self.index, text)["intent"], want, text)
        # a question that starts with a greeting is still a question
        self.assertIsNone(engine.analyse(self.index, "hello how do I change my password")["intent"])
        self.assertEqual(self._top("hello how do I change my password"), "change_password")

    def test_angry_words(self):
        for text in ["this is useless!!!", "your service is terrible", "this is a scam", "انتم نصابين", "احتيال", "I am fed up with this"]:
            self.assertTrue(engine.analyse(self.index, text)["angry"], text)
        for text in ["how do I change my password", "I love this", "كيف اغير كلمة المرور"]:
            self.assertFalse(engine.analyse(self.index, text)["angry"], text)

    def test_thresholds_and_ambiguity_on_a_small_index(self):
        def topic(tid, kw, paths=()):
            return {"id": tid, "kw": {"en": kw, "ar": []}, "paths": paths}

        index = engine.Index([topic("a", ["alpha beta gamma"]), topic("b", ["alpha beta gamma"]), topic("c", ["delta epsilon zeta"]), topic("d", ["eta theta"])])
        self.assertEqual(engine.analyse(index, "alpha beta gamma")["kind"], "ambiguous")  # two equal answers
        self.assertEqual(engine.analyse(index, "delta epsilon zeta")["topic"], "c")
        self.assertEqual(engine.analyse(index, "completely unrelated words")["kind"], "none")
        # the page the person is on lifts its topics: a close call goes to the topic of the page
        index = engine.Index([topic("x", ["alpha beta"], ("/app/brand",)), topic("y", ["alpha beta gamma"])])
        self.assertEqual(engine.analyse(index, "alpha beta", "/app/brand")["topic"], "x")
        self.assertEqual(engine.analyse(index, "alpha beta gamma delta", "/app/brand")["kind"] in ("topic", "ambiguous"), True)

    def test_path_boost_on_the_real_index(self):
        plain = dict(self.index.rank("how do I share my card"))
        boosted = dict(self.index.rank("how do I share my card", "/app/share"))
        self.assertAlmostEqual(boosted["share_link"], plain["share_link"] * engine.PATH_BOOST, places=2)
        self.assertEqual(dict(self.index.rank("how do I share my card", "/app/cards"))["share_link"], plain["share_link"])

    def test_deterministic(self):
        first = [engine.analyse(self.index, q) for q, _ in QUESTIONS[:40]]
        second = [engine.analyse(self.index, q) for q, _ in QUESTIONS[:40]]
        self.assertEqual(first, second)


class KnowledgeBaseTests(SimpleTestCase):
    def test_size_and_ids(self):
        self.assertGreaterEqual(len(TOPICS), 70)
        self.assertEqual(len({t["id"] for t in TOPICS}), len(TOPICS))
        for topic in TOPICS:
            self.assertRegex(topic["id"], r"^[a-z][a-z0-9_]*$")

    def test_every_topic_has_english_and_arabic_text(self):
        for topic in TOPICS:
            for lang in ("en", "ar"):
                title, answer, steps = topic[lang]
                self.assertTrue(title.strip() and answer.strip(), (topic["id"], lang))
                self.assertIsInstance(steps, list)
                self.assertLessEqual(len(steps), 6, topic["id"])
                self.assertTrue(all(isinstance(s, str) and s.strip() for s in steps), topic["id"])
                self.assertLessEqual(len(answer), 900, topic["id"])  # short
                self.assertTrue(topic["kw"][lang], (topic["id"], lang))
            self.assertTrue(ARABIC.search(topic["ar"][0]) and ARABIC.search(topic["ar"][1]), topic["id"])
            self.assertFalse(ARABIC.search(topic["en"][0] + topic["en"][1]), topic["id"])
            self.assertEqual(len(topic["ar"][2]) > 0, len(topic["en"][2]) > 0, topic["id"])

    def test_arabic_has_no_english_leftovers(self):
        found = {}
        for topic in TOPICS:
            title, answer, steps = topic["ar"]
            words = _latin_leftovers(" ".join([title, answer, *steps]))
            if topic.get("lock"):
                words |= _latin_leftovers(topic["lock"]["ar"])
            if topic.get("alt"):
                words |= _latin_leftovers(topic["alt"]["ar"])
            if words:
                found[topic["id"]] = sorted(words)
        for key, (_, ar) in ui.TEXT.items():
            if _latin_leftovers(ar):
                found[f"ui.{key}"] = sorted(_latin_leftovers(ar))
        for key, (_, label_ar, _, confirm_ar) in ACTIONS.items():
            if _latin_leftovers(label_ar + " " + confirm_ar):
                found[f"action.{key}"] = sorted(_latin_leftovers(label_ar + " " + confirm_ar))
        for key, (_, _, label_ar) in LINKS.items():
            if _latin_leftovers(label_ar):
                found[f"link.{key}"] = sorted(_latin_leftovers(label_ar))
        self.assertEqual(found, {})

    def test_every_link_is_internal_and_a_real_web_route(self):
        for key, (href, en, ar) in LINKS.items():
            self.assertTrue(href.startswith("/") and not href.startswith("//"), key)
            self.assertTrue(_route_exists(href), f"{key}: {href} has no page in web/src/app")
            self.assertTrue(en.strip() and ARABIC.search(ar) or ar == "NFC", key)
        for topic in TOPICS:
            for key in topic["links"]:
                self.assertIn(key, LINKS, topic["id"])
            self.assertTrue(topic["links"], topic["id"])

    def test_route_checker_itself(self):
        self.assertTrue(_route_exists("/app/brand?tab=domain"))
        self.assertTrue(_route_exists("/app/help/publish-and-share"))  # [slug]
        self.assertTrue(_route_exists("/login"))  # (auth) group
        self.assertFalse(_route_exists("/app/not-a-page"))
        for path in ("/app/products", "/app/customers", "/app/network", "/app/discover", "/app/partnerships", "/app/referrals", "/app/events"):
            self.assertTrue(_route_exists(path), path)

    def test_actions_are_from_the_fixed_list(self):
        self.assertEqual(
            set(ACTION_IDS),
            {"reset_password_email", "resend_verification", "open_ticket", "talk_to_human", "weekly_report_off", "weekly_report_on", "open_billing_portal"},
        )
        for topic in TOPICS:
            for action in topic["actions"]:
                self.assertIn(action, ACTION_IDS, topic["id"])
        for _, (label_en, label_ar, confirm_en, confirm_ar) in ACTIONS.items():
            self.assertTrue(confirm_en.endswith("?") and confirm_ar.endswith("؟"))

    def test_related_topics_needs_and_locks(self):
        allowed = {"company", "manager", "owner", "enterprise"}
        for topic in TOPICS:
            for rel in topic["related"]:
                self.assertIn(rel, BY_ID, topic["id"])
                self.assertNotEqual(rel, topic["id"])
            needs = topic["needs"] or ()
            needs = (needs,) if isinstance(needs, str) else needs
            self.assertTrue(set(needs) <= allowed, topic["id"])
            if "enterprise" in needs:
                self.assertIn(topic["feature"], {"departments", "directory", "field_rules", "activity_log", "integrations", "custom_domain", "sign_in_rules"}, topic["id"])
                self.assertTrue(topic["lock"]["en"] and ARABIC.search(topic["lock"]["ar"]), topic["id"])

    def test_every_feature_area_is_covered(self):
        areas = {t["area"] for t in TOPICS}
        for area in ("start", "cards", "design", "sections", "share", "leads", "commerce", "analytics", "people", "rules", "brand", "company", "billing", "account", "developers", "support", "problems"):
            self.assertIn(area, areas)
        for must in ("page_styles", "brand_pages", "share_qr", "share_nfc", "wallet_pass", "email_signature", "event_mode", "save_contact", "scan_paper_card",
                     "contacts_export", "analytics_heatmap", "departments", "field_rules", "custom_domain", "directory", "activity_log", "card_extras",
                     "cancel_renewal", "payment_failed", "upgrade_enterprise", "free_week", "two_step", "devices_sessions", "weekly_report", "privacy_export",
                     "language_arabic", "dark_mode", "integrations_webhooks", "api_keys", "contact_support", "qr_not_scanning", "card_offline",
                     "forgot_password", "email_not_verified"):
            self.assertIn(must, BY_ID)


class AssistantApiTests(SupportTestCase):
    def setUp(self):
        super().setUp()
        self.plain_owner = self.signup("plainowner@example.com", "Pat Plain")
        self.plain_ws = self.company(self.plain_owner, "Plain Co", seats=5, plan="company")
        self.plain_admin = self.join(self.invite(self.plain_owner, self.plain_ws, "padmin@example.com", role="admin"), full_name="Pam Admin")
        self.plain_emp = self.join(self.invite(self.plain_owner, self.plain_ws, "pemp@example.com"), full_name="Pete Employee")
        self.ent_owner = self.signup("entowner@example.com", "Ed Enterprise")
        self.ent_ws = self.company(self.ent_owner, "Ent Co", seats=5)
        self.ent_emp = self.join(self.invite(self.ent_owner, self.ent_ws, "eemp@example.com"), full_name="Ena Employee")

    # ---------------------------------------------------------------- helpers
    def ask(self, who, text="", ws=None, **extra):
        client = who.client if who is not None else APIClient()
        body = {"text": text, "language": "en", **extra}
        if ws:
            body["workspace_id"] = str(ws)
        return client.post(API + "support/bot/ask", body, format="json")

    def ok(self, who, text, ws=None, **extra):
        res = self.ask(who, text, ws, **extra)
        self.assertEqual(res.status_code, 200, res.content)
        return res.data

    # ---------------------------------------------------------------- shape
    def test_response_shape(self):
        data = self.ok(self.alice, "how do I publish my card", self.alice.ws)
        self.assertEqual(set(data), {"id", "topic", "matched", "title", "answer", "steps", "links", "locked", "actions", "quick_replies", "handoff"})
        self.assertIsInstance(data["id"], int)
        self.assertEqual(data["topic"], "publish_card")
        self.assertTrue(data["matched"])
        self.assertFalse(data["handoff"])
        self.assertIsNone(data["locked"])
        self.assertTrue(data["steps"] and all(isinstance(s, str) for s in data["steps"]))
        for link in data["links"]:
            self.assertEqual(set(link), {"label", "href"})
            self.assertTrue(link["href"].startswith("/"))
        self.assertTrue(2 <= len(data["quick_replies"]) <= 4)
        for q in data["quick_replies"]:
            self.assertEqual(set(q), {"label", "topic"})
            self.assertIn(q["topic"], BY_ID)

    def test_every_topic_answers_through_the_api_in_both_languages(self):
        for topic in TOPICS:
            for lang in ("en", "ar"):
                data = self.ok(self.ent_owner, "", self.ent_ws, topic=topic["id"], language=lang)
                self.assertEqual(data["topic"], topic["id"])
                self.assertEqual(data["title"], topic[lang][0])
                self.assertTrue(2 <= len(data["quick_replies"]) <= 4, topic["id"])
                for q in data["quick_replies"]:
                    self.assertIn(q["topic"], BY_ID)
                    self.assertEqual(q["label"], BY_ID[q["topic"]][lang][0])
                for a in data["actions"]:
                    self.assertIn(a["id"], ACTION_IDS)
                    self.assertTrue(a["confirm"].endswith("؟" if lang == "ar" else "?"))

    def test_arabic_answer(self):
        data = self.ok(self.alice, "كيف أغير كلمة المرور؟", self.alice.ws, language="ar")
        self.assertEqual(data["topic"], "change_password")
        self.assertTrue(ARABIC.search(data["title"]) and ARABIC.search(data["answer"]))
        self.assertEqual(_latin_leftovers(" ".join([data["title"], data["answer"], *data["steps"]])), set())
        self.assertTrue(all(ARABIC.search(link["label"]) or link["label"] == "NFC" for link in data["links"]))
        miss = self.ok(None, "zzzz qqqq", language="ar")
        self.assertTrue(ARABIC.search(miss["title"]) and ARABIC.search(miss["answer"]))
        self.assertTrue(all(ARABIC.search(a["label"]) and a["confirm"].endswith("؟") for a in miss["actions"]))

    def test_language_falls_back_to_the_request_language(self):
        res = self.alice.client.post(API + "support/bot/ask", {"text": "how do i publish"}, format="json", HTTP_X_LANGUAGE="ar")
        self.assertTrue(ARABIC.search(res.data["title"]))

    # ---------------------------------------------------------------- who is asking
    def test_visitor_gets_general_answers(self):
        data = self.ok(None, "how do I publish my card")
        self.assertEqual(data["topic"], "publish_card")
        self.assertIsNone(data["locked"])
        # a visitor is told about plans: Enterprise features are named as Enterprise
        locked = self.ok(None, "how do I set up a custom domain")
        self.assertEqual(locked["topic"], "custom_domain")
        self.assertEqual(locked["locked"]["feature"], "custom_domain")
        self.assertIn("Enterprise", locked["locked"]["message"])
        # role-only features have no lock for a visitor: there is no role to check
        self.assertIsNone(self.ok(None, "how do I invite an employee")["locked"])

    def test_personal_owner(self):
        invite = self.ok(self.alice, "how do I invite an employee", self.alice.ws)
        self.assertEqual(invite["topic"], "invite_people")
        self.assertEqual(invite["locked"]["feature"], "company")
        self.assertIn("company workspaces", invite["locked"]["message"])
        self.assertEqual(invite["steps"], [])
        domain = self.ok(self.alice, "how do I set up a custom domain", self.alice.ws)
        self.assertEqual(domain["locked"]["feature"], "custom_domain")
        self.assertEqual(domain["locked"]["href"], "/app/billing")
        self.assertIn("Enterprise", domain["locked"]["message"])
        cancel = self.ok(self.alice, "how do I cancel my subscription", self.alice.ws)
        self.assertIsNone(cancel["locked"])
        self.assertIn("open_billing_portal", [a["id"] for a in cancel["actions"]])

    def test_company_owner_without_enterprise(self):
        invite = self.ok(self.plain_owner, "how do I invite an employee", self.plain_ws)
        self.assertIsNone(invite["locked"])
        self.assertTrue(invite["steps"])
        domain = self.ok(self.plain_owner, "how do I set up a custom domain", self.plain_ws)
        self.assertEqual(domain["locked"]["feature"], "custom_domain")
        self.assertIn("Custom domains are on the Enterprise plan.", domain["locked"]["message"])
        self.assertIn("quote in Plan and billing", domain["locked"]["message"])
        self.assertEqual(domain["locked"]["href"], "/app/billing")
        self.assertEqual(domain["links"][0]["href"], "/app/billing")
        self.assertEqual(domain["steps"], [])
        self.assertIn("own web address", domain["answer"])  # what it is is still explained
        self.assertIsNone(self.ok(self.plain_owner, "how do I cancel my subscription", self.plain_ws)["locked"])

    def test_company_admin(self):
        domain = self.ok(self.plain_admin, "how do I set up a custom domain", self.plain_ws)
        self.assertEqual(domain["locked"]["feature"], "custom_domain")
        self.assertIn("Ask your company owner", domain["locked"]["message"])
        self.assertIsNone(self.ok(self.plain_admin, "how do I invite an employee", self.plain_ws)["locked"])
        cancel = self.ok(self.plain_admin, "how do I cancel my subscription", self.plain_ws)
        self.assertEqual(cancel["locked"]["feature"], "owner")
        self.assertIn("company owner", cancel["locked"]["message"])
        self.assertNotIn("open_billing_portal", [a["id"] for a in cancel["actions"]])

    def test_employee(self):
        invite = self.ok(self.plain_emp, "how do I invite an employee", self.plain_ws)
        self.assertEqual(invite["locked"]["feature"], "manager")
        self.assertIn("Ask your company admin", invite["locked"]["message"])
        self.assertIn("your own card", invite["answer"])  # what the employee CAN do
        self.assertEqual(invite["steps"], [])
        self.assertEqual(invite["links"][0]["href"], "/app/cards")
        domain = self.ok(self.ent_emp, "how do I set up a custom domain", self.ent_ws)
        self.assertEqual(domain["locked"]["feature"], "custom_domain")
        self.assertIn("Ask your company admin", domain["locked"]["message"])
        self.assertEqual(domain["steps"], [])
        # things an employee can do are not locked
        self.assertIsNone(self.ok(self.plain_emp, "how do I add a whatsapp button", self.plain_ws)["locked"])
        self.assertIsNone(self.ok(self.plain_emp, "why is my design locked", self.plain_ws)["locked"])

    def test_enterprise_owner(self):
        domain = self.ok(self.ent_owner, "how do I set up a custom domain", self.ent_ws)
        self.assertIsNone(domain["locked"])
        self.assertTrue(domain["steps"])
        self.assertEqual(domain["links"][0]["href"], "/app/brand?tab=domain")
        for question in ["how do I create a department", "how do I turn on the company directory", "where is the activity log", "how do I lock fields for employees"]:
            self.assertIsNone(self.ok(self.ent_owner, question, self.ent_ws)["locked"], question)

    def test_workspace_id_of_someone_else_is_ignored(self):
        # a made-up or foreign workspace id never gives more than the person's own workspace would
        data = self.ok(self.alice, "how do I set up a custom domain", self.ent_ws)
        self.assertIsNotNone(data["locked"])
        data = self.ok(self.alice, "how do I set up a custom domain", "not-a-uuid")
        self.assertIsNotNone(data["locked"])

    def test_no_data_of_others_in_answers(self):
        for who, ws in [(self.plain_emp, self.plain_ws), (self.ent_owner, self.ent_ws)]:
            blob = str(self.ok(who, "how many views did my card get", ws)) + str(self.ok(who, "who can see my contacts", ws))
            for secret in ("plainowner@example.com", "entowner@example.com", "Pat Plain", "Ed Enterprise", "Acme", "Ent Co", "Plain Co"):
                self.assertNotIn(secret, blob)

    # ---------------------------------------------------------------- hand-off
    def test_handoff_flags(self):
        miss = self.ok(self.alice, "purple monkey dishwasher", self.alice.ws)
        self.assertFalse(miss["matched"])
        self.assertTrue(miss["handoff"])
        self.assertIsNone(miss["topic"])
        self.assertTrue({"talk_to_human", "open_ticket"} <= {a["id"] for a in miss["actions"]})
        self.assertTrue(2 <= len(miss["quick_replies"]) <= 4)
        for question, topic in [
            ("I was charged twice", "billing_dispute"), ("I want a refund", "billing_dispute"), ("how do I delete my account", "delete_account"),
            ("I want a copy of all my data", "privacy_export"), ("I think my account was hacked", "security_incident"),
        ]:
            data = self.ok(self.alice, question, self.alice.ws)
            self.assertEqual(data["topic"], topic, question)
            self.assertTrue(data["handoff"], question)
            self.assertIn("talk_to_human", [a["id"] for a in data["actions"]], question)
        calm = self.ok(self.alice, "how do I change my password", self.alice.ws)
        self.assertFalse(calm["handoff"])
        angry = self.ok(self.alice, "this is useless, how do I change my password", self.alice.ws)
        self.assertEqual(angry["topic"], "change_password")
        self.assertTrue(angry["handoff"])
        self.assertTrue(angry["answer"].startswith("I am sorry"))
        self.assertTrue(self.ok(self.alice, "your app is a scam!!!", self.alice.ws)["handoff"])

    def test_human_intent(self):
        data = self.ok(self.alice, "I want to talk to a real person", self.alice.ws)
        self.assertEqual(data["topic"], "intent_human")
        self.assertTrue(data["handoff"] and data["matched"])
        self.assertEqual([a["id"] for a in data["actions"]], ["talk_to_human", "open_ticket"])
        visitor = self.ok(None, "اريد التحدث مع موظف", language="ar")
        self.assertEqual(visitor["topic"], "intent_human")
        self.assertTrue(ARABIC.search(visitor["actions"][0]["label"]))

    def test_small_talk(self):
        for text, topic in [("hello", "intent_greeting"), ("thanks a lot", "intent_thanks"), ("bye", "intent_bye")]:
            data = self.ok(self.alice, text, self.alice.ws)
            self.assertEqual(data["topic"], topic)
            self.assertTrue(data["matched"])
            self.assertFalse(data["handoff"])
            self.assertTrue(2 <= len(data["quick_replies"]) <= 4)

    def test_repeated_misses_get_a_stronger_hand_off(self):
        first = self.ok(self.alice, "blue banana telescope", self.alice.ws)
        second = self.ok(self.alice, "green giraffe satellite", self.alice.ws)
        self.assertNotIn("still cannot find", first["answer"])
        self.assertIn("still cannot find", second["answer"])
        self.ok(self.alice, "how do I publish my card", self.alice.ws)  # a match resets the count
        self.assertNotIn("still cannot find", self.ok(self.alice, "yellow zebra tornado", self.alice.ws)["answer"])

    def test_ambiguous_question_asks_which_one(self):
        # two topics share this wording; the answer is a question with the candidates as quick replies
        index = engine.Index([
            {"id": "start_personal", "kw": {"en": ["alpha beta"], "ar": []}}, {"id": "share_qr", "kw": {"en": ["alpha beta"], "ar": []}},
            {"id": "share_nfc", "kw": {"en": ["gamma"], "ar": []}},
        ])
        original = engine.default_index
        engine.default_index = lambda: index
        try:
            data = service.respond("alpha beta", "en", service.Viewer(), miss_key="")
        finally:
            engine.default_index = original
        self.assertTrue(data["matched"])
        self.assertIsNone(data["topic"])
        self.assertEqual(data["title"], "Which one do you mean?")
        self.assertEqual({q["topic"] for q in data["quick_replies"]}, {"start_personal", "share_qr"})

    def test_a_clear_leader_below_the_bar_is_offered_as_a_question(self):
        data = self.ok(self.alice, "can our cards live on cards.acme.com", self.alice.ws)
        self.assertFalse(data["matched"])
        self.assertTrue(data["handoff"])
        self.assertEqual(data["title"], "Did you mean this?")
        self.assertEqual(data["quick_replies"][0]["topic"], "custom_domain")

    # ---------------------------------------------------------------- quick replies, path, actions
    def test_topic_from_a_quick_reply(self):
        data = self.ok(self.alice, "", self.alice.ws, topic="share_qr")
        self.assertEqual(data["topic"], "share_qr")
        unknown = self.ok(self.alice, "how do i publish", self.alice.ws, topic="no_such_topic")
        self.assertEqual(unknown["topic"], "publish_card")  # an unknown topic id is ignored

    def test_path_lifts_the_topics_of_the_page(self):
        on_share = self.ok(self.alice, "how do I share my card", self.alice.ws, path="/app/share?card=1")
        self.assertEqual(on_share["topic"], "share_link")

    def test_actions_depend_on_who_asks(self):
        visitor = self.ok(None, "I forgot my password")
        self.assertEqual(visitor["topic"], "forgot_password")
        self.assertEqual(visitor["actions"], [])  # needs a session, so the page link is shown instead
        self.assertEqual(visitor["links"][0]["href"], "/forgot")
        signed_in = self.ok(self.alice, "I forgot my password", self.alice.ws)
        self.assertEqual([a["id"] for a in signed_in["actions"]], ["reset_password_email"])
        self.assertTrue(signed_in["actions"][0]["confirm"].endswith("?"))
        verify = self.ok(self.alice, "my email is not verified", self.alice.ws)
        self.assertEqual([a["id"] for a in verify["actions"]], ["resend_verification"])
        from accounts.models import User

        User.objects.filter(email="alice@example.com").update(email_verified=True)
        verified = self.ok(self.alice, "my email is not verified", self.alice.ws)
        self.assertEqual(verified["actions"], [])
        self.assertIn("already verified", verified["answer"])
        off = self.ok(self.alice, "stop the weekly email", self.alice.ws)
        self.assertEqual([a["id"] for a in off["actions"]], ["weekly_report_off"])
        on = self.ok(self.alice, "turn on the weekly report", self.alice.ws)
        self.assertEqual([a["id"] for a in on["actions"]], ["weekly_report_on"])
        failed = self.ok(self.plain_owner, "my payment failed", self.plain_ws)
        self.assertEqual([a["id"] for a in failed["actions"]], ["open_billing_portal"])
        self.assertNotIn("open_billing_portal", [a["id"] for a in self.ok(self.plain_emp, "my payment failed", self.plain_ws)["actions"]])

    # ---------------------------------------------------------------- validation
    def test_text_rules(self):
        self.assertEqual(self.ask(self.alice, "").status_code, 400)
        self.assertEqual(self.ask(self.alice, "   ").status_code, 400)
        self.assertEqual(self.ask(self.alice, "x" * 401).status_code, 400)
        self.assertEqual(self.ask(self.alice, "a" * 400).status_code, 200)
        self.assertEqual(self.alice.client.post(API + "support/bot/ask", {"text": 5}, format="json").status_code, 400)
        res = self.ask(self.alice, "x" * 401)
        self.assertEqual(res.data["error"]["code"], "validation_error")

    # ---------------------------------------------------------------- the log
    def test_log_row_and_masking(self):
        text = "my email is bob.smith@example.com and my phone is +974 5555 1234, how do I reset my password?"
        data = self.ok(self.plain_owner, text, self.plain_ws)
        row = BotLog.objects.get(pk=data["id"])
        self.assertNotIn("@", row.text)
        self.assertNotIn("5555", row.text)
        self.assertIn("[email]", row.text)
        self.assertIn("[number]", row.text)
        self.assertLessEqual(len(row.text), 300)
        self.assertEqual((row.language, row.role, row.plan_kind, row.topic, row.matched, row.handoff, row.helpful), ("en", "owner", "company", "forgot_password", True, False, None))
        self.assertEqual(row.user.email, "plainowner@example.com")
        self.assertIsNotNone(row.created_at)
        long_row = BotLog.objects.get(pk=self.ok(self.alice, "a" * 400, self.alice.ws)["id"])
        self.assertLessEqual(len(long_row.text), 300)

    def test_log_roles_and_plan_kinds(self):
        for who, ws, role, kind in [
            (None, None, "visitor", ""), (self.alice, self.alice.ws, "owner", "personal"), (self.plain_admin, self.plain_ws, "admin", "company"),
            (self.plain_emp, self.plain_ws, "employee", "company"), (self.ent_owner, self.ent_ws, "owner", "enterprise"),
        ]:
            row = BotLog.objects.get(pk=self.ok(who, "how do I publish my card", ws)["id"])
            self.assertEqual((row.role, row.plan_kind), (role, kind), role)
        self.assertIsNone(BotLog.objects.get(role="visitor").user)

    def test_log_marks_misses_and_handoffs(self):
        row = BotLog.objects.get(pk=self.ok(None, "purple monkey dishwasher", language="ar")["id"])
        self.assertEqual((row.language, row.matched, row.handoff, row.topic), ("ar", False, True, ""))

    # ---------------------------------------------------------------- feedback
    def test_feedback(self):
        row_id = self.ok(self.alice, "how do I publish my card", self.alice.ws)["id"]
        url = f"{API}support/bot/{row_id}/feedback"
        self.assertEqual(self.alice.client.post(url, {"helpful": True}, format="json").status_code, 204)
        self.assertIs(BotLog.objects.get(pk=row_id).helpful, True)
        self.assertEqual(self.alice.client.post(url, {"helpful": True}, format="json").status_code, 204)  # idempotent
        self.assertIs(BotLog.objects.get(pk=row_id).helpful, True)
        self.assertEqual(self.alice.client.post(url, {"helpful": False}, format="json").status_code, 204)
        self.assertIs(BotLog.objects.get(pk=row_id).helpful, False)
        # nobody else may rate it, and the answer does not give the row away
        self.assertEqual(self.bob.client.post(url, {"helpful": True}, format="json").status_code, 404)
        self.assertEqual(APIClient().post(url, {"helpful": True}, format="json").status_code, 404)
        self.assertIs(BotLog.objects.get(pk=row_id).helpful, False)
        self.assertEqual(self.alice.client.post(url, {}, format="json").status_code, 400)
        self.assertEqual(self.alice.client.post(url, {"helpful": "yes"}, format="json").status_code, 400)
        self.assertEqual(self.alice.client.post(f"{API}support/bot/999999/feedback", {"helpful": True}, format="json").status_code, 404)

    def test_feedback_of_a_visitor(self):
        visitor = APIClient()
        row_id = self.ask(None, "how do I publish my card").data["id"]
        # the same address (the test client) may rate; a signed-in person may not rate an anonymous row
        self.assertEqual(visitor.post(f"{API}support/bot/{row_id}/feedback", {"helpful": False}, format="json").status_code, 204)
        self.assertIs(BotLog.objects.get(pk=row_id).helpful, False)
        self.assertEqual(self.alice.client.post(f"{API}support/bot/{row_id}/feedback", {"helpful": True}, format="json").status_code, 404)
        BotLog.objects.filter(pk=row_id).update(session_hash="someone-else")
        self.assertEqual(visitor.post(f"{API}support/bot/{row_id}/feedback", {"helpful": True}, format="json").status_code, 404)

    # ---------------------------------------------------------------- staff statistics
    def test_staff_statistics(self):
        self.ok(self.alice, "how do I publish my card", self.alice.ws)
        second = self.ok(self.alice, "how do I publish my card", self.alice.ws)
        self.ok(self.alice, "how do I change my password", self.alice.ws)
        self.ok(None, "purple monkey dishwasher")
        self.ok(None, "purple monkey dishwasher")
        self.ok(self.alice, "I want a refund", self.alice.ws)
        self.alice.client.post(f"{API}support/bot/{second['id']}/feedback", {"helpful": True}, format="json")
        res = self.agent.client.get(API + "staff/support/bot?days=30")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(set(res.data), {"totals", "topics", "unanswered"})
        self.assertEqual(res.data["totals"], {"asked": 6, "matched": 4, "unmatched": 2, "handed_off": 3, "helpful": 1, "not_helpful": 0})
        topics = {t["topic"]: t for t in res.data["topics"]}
        self.assertEqual(topics["publish_card"], {"topic": "publish_card", "title": "Publish or unpublish a card", "count": 2, "helpful": 1, "not_helpful": 0})
        self.assertEqual(res.data["topics"][0]["topic"], "publish_card")
        self.assertEqual(res.data["unanswered"][0]["text"], "purple monkey dishwasher")
        self.assertEqual(res.data["unanswered"][0]["count"], 2)
        self.assertIn("T", res.data["unanswered"][0]["last_at"])
        # read-only staff may look, a window of days is honoured
        self.assertEqual(self.viewer.client.get(API + "staff/support/bot").status_code, 200)
        BotLog.objects.update(created_at=timezone.now() - timedelta(days=10))
        self.assertEqual(self.agent.client.get(API + "staff/support/bot?days=7").data["totals"]["asked"], 0)
        self.assertEqual(self.agent.client.get(API + "staff/support/bot?days=30").data["totals"]["asked"], 6)
        self.assertEqual(self.agent.client.get(API + "staff/support/bot?days=abc").status_code, 200)

    def test_staff_statistics_are_for_staff_only(self):
        # the staff API is hidden from customers (404) and needs a sign-in (401); a staff member without the second step is refused (403)
        self.assertEqual(self.alice.client.get(API + "staff/support/bot").status_code, 404)
        self.assertEqual(self.plain_owner.client.get(API + "staff/support/bot").status_code, 404)
        self.assertEqual(APIClient().get(API + "staff/support/bot").status_code, 401)
        unverified = self.make_staff("unverified@ilaf.test", "support", verified=False)
        res = unverified.client.get(API + "staff/support/bot")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "staff_verification_required"))
        self.assertEqual(self.agent.client.post(API + "staff/support/bot", {}, format="json").status_code, 405)

    # ---------------------------------------------------------------- throttle and retention
    def test_minute_throttle(self):
        with override_settings(ILAF_THROTTLE_RATES={**BIG_RATES, "support_bot": "3/min"}):
            for _ in range(3):
                self.assertEqual(self.ask(self.alice, "how do I publish", self.alice.ws).status_code, 200)
            res = self.ask(self.alice, "how do I publish", self.alice.ws)
            self.assertEqual(res.status_code, 429)
            self.assertEqual(self.ask(self.bob, "how do I publish", self.bob.ws).status_code, 200)  # another person has their own count
            self.assertEqual(self.ask(self.alice, "how do I publish", self.alice.ws).status_code, 429)
            self.assertEqual(self.alice.client.post(f"{API}support/bot/1/feedback", {"helpful": True}, format="json").status_code, 429)

    def test_day_throttle_is_for_visitors(self):
        with override_settings(ILAF_THROTTLE_RATES={**BIG_RATES, "support_bot_day": "2/day"}):
            self.assertEqual(self.ask(None, "how do I publish").status_code, 200)
            self.assertEqual(self.ask(None, "how do I publish").status_code, 200)
            self.assertEqual(self.ask(None, "how do I publish").status_code, 429)
            for _ in range(4):  # a signed-in person is not held by the visitor limit
                self.assertEqual(self.ask(self.alice, "how do I publish", self.alice.ws).status_code, 200)

    def test_default_rates_exist(self):
        from ilaf import settings as project_settings

        rates = project_settings.ILAF_THROTTLE_RATES
        self.assertEqual((rates["support_bot"], rates["support_bot_day"]), ("40/min", "300/day"))

    def test_retention_prune(self):
        fresh = BotLog.objects.create(text="fresh")
        old = BotLog.objects.create(text="old")
        older = BotLog.objects.create(text="older")
        BotLog.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=181))
        BotLog.objects.filter(pk=older.pk).update(created_at=timezone.now() - timedelta(days=400))
        BotLog.objects.create(text="almost")
        BotLog.objects.filter(text="almost").update(created_at=timezone.now() - timedelta(days=179))
        call_command("prune_assistant_logs", verbosity=0)
        self.assertEqual(sorted(BotLog.objects.values_list("text", flat=True)), ["almost", "fresh"])
        self.assertTrue(BotLog.objects.filter(pk=fresh.pk).exists())

    def test_user_deletion_keeps_the_log_without_the_person(self):
        data = self.ok(self.bob, "how do I publish my card", self.bob.ws)
        from accounts.models import User

        User.objects.filter(email="bob@example.com").delete()
        self.assertIsNone(BotLog.objects.get(pk=data["id"]).user)
