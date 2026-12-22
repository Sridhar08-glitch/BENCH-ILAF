"""The public business directory: same opt-in rules as Discover, no private fields, behind the `public_directory` switch."""
import json

from rest_framework.test import APIClient

from cards.models import Card
from network.models import CardListing
from staff import flags
from staff.models import FeatureFlag
from workspaces.models import Workspace

from .base import API
from .network_base import NetworkCase

URL = API + "public/directory"
PRIVATE = ("email", "phone", "headline", "tags", "user_id", "card_id", "owner")


class PublicDirectoryTests(NetworkCase):
    def setUp(self):
        super().setUp()
        self.set_directory("everyone")
        self.anon = APIClient()
        self.ada = self.person("ada@x.test", "Ada Lovelace")
        self.omar = self.person("omar@x.test", "Omar Hassan")
        self.list_card(self.ada, industry="technology", city="Doha")
        self.list_card(self.omar, industry="finance", city="Lusail")

    def set_directory(self, state):
        FeatureFlag.objects.update_or_create(key="public_directory", defaults={"state": state, "rollout_percent": 100, "company_ids": []})
        flags.clear_cache()

    def names(self, **params):
        res = self.anon.get(URL, params)
        self.assertEqual(res.status_code, 200, res.content)
        return [r["name"] for r in res.data["results"]]

    def test_off_by_default_and_404_while_off(self):
        FeatureFlag.objects.filter(key="public_directory").delete()
        flags.clear_cache()
        self.assertFalse(flags.flag_enabled("public_directory"))
        self.assertEqual(self.anon.get(URL).status_code, 404)
        self.set_directory("off")
        self.assertEqual(self.anon.get(URL).status_code, 404)

    def test_works_without_sign_in_and_without_the_network_switch(self):
        self.switch("off")
        self.assertEqual(self.names(), ["Ada Lovelace", "Omar Hassan"])

    def test_only_opted_in_cards_show(self):
        quiet = self.person("quiet@x.test", "Quiet Person")
        self.assertNotIn("Quiet Person", self.names())
        self.list_card(quiet)
        self.assertIn("Quiet Person", self.names())
        self.list_card(quiet, listed=False)
        self.assertNotIn("Quiet Person", self.names())

    def test_unpublished_paused_hidden_and_banned_are_out(self):
        CardListing.objects.filter(card_id=self.ada.card).update(paused=True)
        self.assertEqual(self.names(), ["Omar Hassan"])
        CardListing.objects.filter(card_id=self.ada.card).update(paused=False)
        self.assertEqual(len(self.names()), 2)
        CardListing.objects.filter(card_id=self.ada.card).update(state="hidden")
        self.assertEqual(self.names(), ["Omar Hassan"])
        CardListing.objects.filter(card_id=self.ada.card).update(state="ok")
        self.omar.client.post(f"{API}cards/{self.omar.card}/unpublish")
        self.assertEqual(self.names(), ["Ada Lovelace"])
        self.ada.user_obj.network_banned = True
        self.ada.user_obj.save()
        self.assertEqual(self.names(), [])

    def test_company_cards_follow_the_company_setting(self):
        owner = self.signup("owner@acme.test", "Olivia Owner")
        ws = self.company(owner, "Acme Ltd")
        owner.client.patch(f"{API}workspaces/{ws}", {"network_discover": True}, format="json")
        member = self.invite(owner, ws, "eve@acme.test", full_name="Eve Employee")
        eve = self.join(member, full_name="Eve Employee")
        eve.client.post(f"{API}cards/{member['card_id']}/publish")
        eve.client.put(f"{API}cards/{member['card_id']}/listing", {"listed": True, "industry": "retail"}, format="json")
        self.assertIn("Eve Employee", self.names())
        Workspace.objects.filter(pk=ws).update(network_discover=False)
        self.assertNotIn("Eve Employee", self.names())
        Card.objects.filter(pk=self.ada.card).update(is_company=True)
        self.assertNotIn("Ada Lovelace", self.names())

    def test_no_private_fields_in_the_json(self):
        body = json.dumps(self.anon.get(URL).data)
        for secret in ("ada@x.test", "omar@x.test", "Builds friendly software", "saas"):
            self.assertNotIn(secret, body)
        row = self.anon.get(URL).data["results"][0]
        self.assertEqual(set(row), {"name", "title", "company", "city", "country", "industry", "photo_url", "slug", "public_url"})
        for key in PRIVATE:
            self.assertNotIn(key, row)

    def test_filters_and_search(self):
        self.assertEqual(self.names(industry="finance"), ["Omar Hassan"])
        self.assertEqual(self.names(city="doha"), ["Ada Lovelace"])
        self.assertEqual(self.names(country="QA"), ["Ada Lovelace", "Omar Hassan"])
        self.assertEqual(self.names(q="omar"), ["Omar Hassan"])
        self.assertEqual(self.names(q="nobody"), [])

    def test_pagination_is_24_and_page_is_clamped(self):
        for i in range(25):
            self.list_card(self.person(f"p{i}@x.test", f"Person {i:02d}"))
        res = self.anon.get(URL)
        self.assertEqual((len(res.data["results"]), res.data["page_size"], res.data["total"], res.data["has_more"]), (24, 24, 27, True))
        res2 = self.anon.get(URL, {"page": 2})
        self.assertEqual((len(res2.data["results"]), res2.data["has_more"]), (3, False))
        self.assertEqual(self.anon.get(URL, {"page": "x", "page_size": 500}).data["page_size"], 24)

    def test_facets_count_industries_and_cities(self):
        self.list_card(self.person("z@x.test", "Zed"), industry="technology", city="doha")
        facets = self.anon.get(URL).data["facets"]
        self.assertEqual(facets["industries"], [{"industry": "technology", "count": 2}, {"industry": "finance", "count": 1}])
        self.assertEqual(facets["cities"][0]["count"], 2)
        self.assertEqual({c["city"].lower() for c in facets["cities"]}, {"doha", "lusail"})
        self.assertEqual(self.anon.get(URL, {"industry": "finance"}).data["facets"]["cities"], [{"city": "Lusail", "count": 1}])

    def test_combos_list_every_industry_and_city_in_one_call_when_asked(self):
        self.list_card(self.person("z@x.test", "Zed"), industry="technology", city=" Doha ")
        self.assertNotIn("combos", self.anon.get(URL).data["facets"])
        res = self.anon.get(URL, {"combos": "1", "industry": "finance"})
        combos = res.data["facets"]["combos"]  # not narrowed by the industry filter
        self.assertEqual({(c["industry"], c["city"].lower()) for c in combos}, {("technology", "doha"), ("finance", "lusail")})
        self.assertEqual(next(c["count"] for c in combos if c["industry"] == "technology"), 2)

    def test_response_can_be_cached(self):
        self.assertIn("max-age=300", self.anon.get(URL)["Cache-Control"])
