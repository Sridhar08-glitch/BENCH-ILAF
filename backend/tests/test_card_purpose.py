"""Who a card is for (individual, home business) and the home-business starter kits."""
from cards.models import Card
from cards.starter import kits

from .base import API, ApiTestCase


class PurposeTests(ApiTestCase):
    def test_a_card_is_for_an_individual_unless_said_otherwise(self):
        person = self.signup()
        card = self.make_card(person)
        self.assertEqual((card["purpose"], card["label"]), ("individual", ""))

    def test_a_home_business_card_says_so_and_gets_a_business_label(self):
        person = self.signup()
        card = self.make_card(person, purpose="home_business")
        self.assertEqual((card["purpose"], card["label"]), ("home_business", "Business"))
        self.assertEqual(Card.objects.get(pk=card["id"]).purpose, "home_business")

    def test_an_unknown_purpose_is_refused(self):
        person = self.signup()
        res = person.client.post(f"{API}workspaces/{person.ws}/cards", {"name": "A", "purpose": "spaceship"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("purpose", res.data["error"]["fields"])

    def test_the_purpose_cannot_be_changed_by_editing_the_card(self):
        person = self.signup()
        card = self.make_card(person)
        res = person.client.patch(f"{API}cards/{card['id']}", {"purpose": "home_business"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["purpose"], "individual")

    def test_a_company_card_ignores_the_purpose(self):
        owner = self.signup()
        ws = self.company(owner)
        card = self.make_card(owner, ws=ws, purpose="home_business")
        self.assertEqual((card["purpose"], card["label"]), ("individual", ""))

    def test_a_card_bought_new_keeps_the_purpose_chosen_before_paying(self):
        person = self.signup()
        res = person.client.post(f"{API}workspaces/{person.ws}/card-purchases", {"extras": [], "name": "Shop", "purpose": "home_business"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        card = Card.objects.get(pk=res.data["card_id"])
        self.assertEqual((card.purpose, card.label), ("home_business", "Business"))


class BusinessKitTests(ApiTestCase):
    def test_the_packaged_business_kits_are_all_valid(self):
        self.assertEqual(kits.kit_errors(), [])
        self.assertEqual(sorted(kits.all_business()), ["beauty", "crafts", "home-kitchen", "photography", "tailoring", "tutoring"])

    def test_list_and_preview(self):
        person = self.signup()
        res = person.client.get(f"{API}starter/business")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data["kits"]), 6)
        self.assertTrue(all(k["key"] and k["cover_url"] for k in res.data["kits"]))
        one = person.client.get(f"{API}starter/business/beauty/")
        self.assertEqual(one.status_code, 200)
        self.assertEqual((one.data["key"], one.data["top"]), ("beauty", 0))
        self.assertEqual(person.client.get(f"{API}starter/business/nope").status_code, 404)

    def test_a_business_kit_fills_a_paid_card(self):
        person = self.signup()
        self.buy(person, "business")
        card = self.make_card(person, purpose="home_business")
        res = person.client.post(f"{API}cards/{card['id']}/starter", {"business": "tailoring"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["applied"]["products"], 3)
        self.assertEqual(res.data["card"]["name"], "Maryam Tailoring")
        self.assertEqual(res.data["card"]["purpose"], "home_business")

    def test_a_card_without_the_extras_gets_the_words_and_links_only(self):
        person = self.signup()
        card = self.make_card(person, purpose="home_business")
        res = person.client.post(f"{API}cards/{card['id']}/starter", {"business": "beauty"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data["applied"]["text"])
        self.assertIn("products", res.data["skipped"])

    def test_an_unknown_business_kit_is_not_found(self):
        person = self.signup()
        card = self.make_card(person)
        res = person.client.post(f"{API}cards/{card['id']}/starter", {"business": "nope"}, format="json")
        self.assertEqual(res.status_code, 404)
