"""The "Trending now" row of the dashboard home (network/trending-home): open to every signed-in person, same rules as Discover."""
from network.models import CardListing, TrendingEntry
from network.trending_home import clear_cache

from .base import API
from .network_base import LISTING, NetworkCase


class TrendingHomeTests(NetworkCase):
    def setUp(self):
        super().setUp()
        clear_cache()

    def rank(self, p, rank, period="week"):
        TrendingEntry.objects.create(card_id=p.card, period=period, score=100 - rank, rank=rank)
        clear_cache()

    def trial(self, email):
        """A signed-up person on the free week: no plan, no plan features."""
        p = self.signup(email, email.split("@")[0].title())
        data = self.published_card(p, name="Trial Person")
        p.card = data["id"]
        return p

    def test_a_trial_user_without_plan_features_sees_the_same_cards_as_a_paying_user(self):
        a = self.person("a@x.test")
        b = self.person("b@x.test")
        self.list_card(a)
        self.list_card(b, city="Lusail")
        self.rank(a, 1)
        self.rank(b, 2)
        paying = self.person("c@x.test")
        trial = self.trial("trial@x.test")
        self.assertEqual(trial.client.get(API + "discover").status_code, 403)  # Discover itself still needs the plan feature
        res_trial = trial.client.get(API + "network/trending-home")
        res_paying = paying.client.get(API + "network/trending-home")
        self.assertEqual(res_trial.status_code, 200, res_trial.content)
        self.assertEqual(res_paying.status_code, 200, res_paying.content)
        ids = [r["card_id"] for r in res_trial.data["results"]]
        self.assertEqual(ids, [a.card, b.card])
        self.assertEqual(ids, [r["card_id"] for r in res_paying.data["results"]])
        first = res_trial.data["results"][0]
        self.assertEqual(first["rank"], 1)
        self.assertEqual(first["city"], "Doha")
        self.assertEqual(first["industry"], "technology")
        self.assertTrue(first["public_url"])
        for key in ("name", "title", "company", "photo_url", "slug"):
            self.assertIn(key, first)
        self.assertNotIn("email", first)

    def test_404_while_the_switch_is_off(self):
        a = self.person("a@x.test")
        self.switch("off")
        self.assertEqual(a.client.get(API + "network/trending-home").status_code, 404)

    def test_hidden_unlisted_and_unpublished_cards_never_appear(self):
        a = self.person("a@x.test")
        b = self.person("b@x.test")
        c = self.person("c@x.test")
        viewer = self.person("v@x.test")
        self.list_card(a)
        self.list_card(b)
        self.list_card(c)
        self.rank(a, 1)
        self.rank(b, 2)
        self.rank(c, 3)
        CardListing.objects.filter(card_id=a.card).update(state="hidden")  # hidden by staff
        self.assertEqual(b.client.post(f"{API}cards/{b.card}/unpublish").status_code, 200)  # back to draft
        self.list_card(c, listed=False)  # switched off by its owner
        res = viewer.client.get(API + "network/trending-home")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["results"], [])

    def test_blocked_people_and_your_own_card_are_left_out(self):
        a = self.person("a@x.test")
        b = self.person("b@x.test")
        viewer = self.person("v@x.test")
        self.list_card(a)
        self.list_card(b)
        self.list_card(viewer)
        self.rank(a, 1)
        self.rank(viewer, 2)
        self.rank(b, 3)
        self.assertEqual(viewer.client.post(API + "network/blocks", {"user_id": a.uid}, format="json").status_code, 201)
        res = viewer.client.get(API + "network/trending-home")
        self.assertEqual([r["card_id"] for r in res.data["results"]], [b.card])
        # the blocked person does not see the viewer either
        res = a.client.get(API + "network/trending-home")
        self.assertEqual([r["card_id"] for r in res.data["results"]], [b.card])

    def test_the_row_is_empty_without_a_trending_table(self):
        a = self.person("a@x.test")
        self.list_card(a)
        res = a.client.get(API + "network/trending-home")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, {"results": [], "period": "week"})
