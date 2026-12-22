"""Asking for a business contact in plain words, and the introduction draft."""
from django.test import SimpleTestCase

from network import ask

from .base import API
from .network_base import NetworkCase

QUESTION = "I'm looking for a company that provides corporate interior design in Qatar"


class ParseTests(SimpleTestCase):
    def test_understands_industry_country_and_keywords(self):
        parsed = ask.parse(QUESTION, cities=["Doha"])
        self.assertEqual(parsed["industry"], "creative")
        self.assertEqual(parsed["country"], "QA")
        self.assertEqual(parsed["city"], "")
        self.assertIn("corporate", parsed["keywords"])
        self.assertIn("interior", parsed["keywords"])
        self.assertNotIn("looking", parsed["keywords"])
        self.assertNotIn("qatar", parsed["keywords"])

    def test_finds_a_known_city(self):
        parsed = ask.parse("a marketing agency in Doha", cities=["Doha", "Lusail"])
        self.assertEqual((parsed["industry"], parsed["city"]), ("marketing", "doha"))

    def test_arabic(self):
        parsed = ask.parse("ابحث عن شركة مقاولات في قطر")
        self.assertEqual((parsed["industry"], parsed["country"]), ("construction", "QA"))

    def test_empty_and_noise_give_nothing(self):
        parsed = ask.parse("   ")
        self.assertEqual((parsed["industry"], parsed["country"], parsed["keywords"]), ("", "", []))


class AskApiTests(NetworkCase):
    def setUp(self):
        super().setUp()
        self.me = self.person("me@x.test", "Me")
        self.list_card(self.me)
        self.studio = self.person("studio@x.test", "Studio Noor")
        self.list_card(self.studio, industry="creative", headline="Corporate interior design studio", tags=["fit-out"])
        self.tech = self.person("tech@x.test", "Tech Co")
        self.list_card(self.tech)
        self.abroad = self.person("abroad@x.test", "Paris Studio")
        self.list_card(self.abroad, industry="creative", city="Paris", country="FR", headline="Interior design")

    def test_finds_the_right_company_and_says_why(self):
        res = self.me.client.get(f"{API}network/ask", {"q": QUESTION})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual([r["card_id"] for r in res.data["results"]], [self.studio.card])
        row = res.data["results"][0]
        self.assertIn("industry", row["reasons"])
        self.assertIn("country", row["reasons"])
        self.assertIn("interior", row["matched"])
        self.assertNotIn("email", row)
        self.assertEqual(res.data["parsed"]["country"], "QA")

    def test_unlisted_people_are_never_found(self):
        self.list_card(self.studio, listed=False, industry="creative", headline="Corporate interior design studio")
        res = self.me.client.get(f"{API}network/ask", {"q": QUESTION})
        self.assertEqual(res.data["results"], [])

    def test_empty_question_is_refused(self):
        self.assertEqual(self.me.client.get(f"{API}network/ask", {"q": ""}).status_code, 400)

    def test_intro_draft_is_text_and_sends_nothing(self):
        res = self.me.client.post(f"{API}network/intro-draft", {"card_id": self.studio.card}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIn("Studio", res.data["text"])
        self.assertIn("Corporate interior design studio", res.data["text"])

    def test_intro_draft_for_an_unlisted_card_is_not_found(self):
        self.list_card(self.studio, listed=False)
        res = self.me.client.post(f"{API}network/intro-draft", {"card_id": self.studio.card}, format="json")
        self.assertEqual(res.status_code, 404)
