"""Suggested connections: the pure scoring function, and the endpoint's exclusions and gating."""
from django.test import SimpleTestCase

from network import discover, suggest
from network.models import Block, TrendingEntry

from .base import API
from .network_base import NetworkCase


class ScoreTests(SimpleTestCase):
    mine = {"industry": "technology", "city": "Doha", "country": "QA"}

    def test_points_and_reasons(self):
        self.assertEqual(suggest.score(self.mine, {"industry": "technology", "city": "Doha", "country": "QA"}, True), (7, ["same_industry", "same_city", "same_country", "trending"]))
        self.assertEqual(suggest.score(self.mine, {"industry": "technology", "city": "Dubai", "country": "AE"}), (3, ["same_industry"]))
        self.assertEqual(suggest.score(self.mine, {"industry": "finance", "city": "Doha", "country": "QA"}), (3, ["same_city", "same_country"]))
        self.assertEqual(suggest.score(self.mine, {"industry": "finance", "city": "Lusail", "country": "QA"}), (1, ["same_country"]))
        self.assertEqual(suggest.score(self.mine, {"industry": "finance", "city": "Paris", "country": "FR"}, True), (1, ["trending"]))
        self.assertEqual(suggest.score(self.mine, {"industry": "finance", "city": "Paris", "country": "FR"}), (0, []))

    def test_matching_ignores_case_and_blanks(self):
        self.assertEqual(suggest.score(self.mine, {"industry": "TECHNOLOGY", "city": " doha ", "country": "qa"})[0], 6)
        self.assertEqual(suggest.score({"industry": "", "city": "", "country": ""}, {"industry": "", "city": "", "country": ""}), (0, []))

    def test_rank_orders_limits_and_drops_zero(self):
        cands = [
            ("c", {"industry": "finance", "city": "Doha", "country": "QA"}, False),   # 3
            ("a", {"industry": "technology", "city": "Doha", "country": "QA"}, False),  # 6
            ("z", {"industry": "x", "city": "y", "country": "FR"}, False),            # 0
            ("b", {"industry": "technology", "city": "Doha", "country": "QA"}, False),  # 6, ties on key
        ]
        got = suggest.rank(self.mine, cands)
        self.assertEqual([k for k, _, _ in got], ["a", "b", "c"])
        self.assertEqual(len(suggest.rank(self.mine, cands, limit=2)), 2)

    def test_default_limit_is_ten(self):
        cands = [(str(i), {"industry": "technology", "city": "", "country": ""}, False) for i in range(25)]
        self.assertEqual(len(suggest.rank(self.mine, cands)), 10)


class SuggestionsApiTests(NetworkCase):
    def setUp(self):
        super().setUp()
        self.me = self.person("me@x.test", "Me")
        self.list_card(self.me)  # technology, Doha, QA

    def ids(self, p=None):
        res = (p or self.me).client.get(f"{API}network/suggestions")
        self.assertEqual(res.status_code, 200, res.content)
        return [r["card_id"] for r in res.data["results"]], res.data["results"]

    def test_ranks_by_rules_and_explains(self):
        same = self.person("same@x.test", "Same")
        self.list_card(same)
        city = self.person("city@x.test", "City")
        self.list_card(city, industry="finance")
        far = self.person("far@x.test", "Far")
        self.list_card(far, industry="finance", city="Paris", country="FR")
        ids, rows = self.ids()
        self.assertEqual(ids, [same.card, city.card])  # "far" scores nothing
        self.assertEqual(rows[0]["reasons"], ["same_industry", "same_city", "same_country"])
        self.assertEqual(rows[0]["score"], 6)
        self.assertEqual(rows[1]["reasons"], ["same_city", "same_country"])
        self.assertNotIn("email", rows[0])

    def test_trending_adds_a_point(self):
        far = self.person("far@x.test", "Far")
        self.list_card(far, industry="finance", city="Paris", country="FR")
        TrendingEntry.objects.create(card_id=far.card, period="week", score=9, rank=1)
        ids, rows = self.ids()
        self.assertEqual((ids, rows[0]["reasons"]), ([far.card], ["trending"]))

    def test_excludes_self_connections_pending_blocked_and_unlisted(self):
        friend = self.person("friend@x.test", "Friend")
        self.list_card(friend)
        self.befriend(self.me, friend)
        asked = self.person("asked@x.test", "Asked")
        self.list_card(asked)
        self.connect(self.me, asked)
        asking = self.person("asking@x.test", "Asking")
        self.list_card(asking)
        self.connect(asking, self.me)
        blocked = self.person("blocked@x.test", "Blocked")
        self.list_card(blocked)
        Block.objects.create(blocker=self.me.user_obj, blocked=blocked.user_obj)
        blocker = self.person("blocker@x.test", "Blocker")
        self.list_card(blocker)
        Block.objects.create(blocker=blocker.user_obj, blocked=self.me.user_obj)
        hidden = self.person("hidden@x.test", "Hidden")
        self.list_card(hidden, listed=False)
        banned = self.person("banned@x.test", "Banned")
        self.list_card(banned)
        banned.user_obj.network_banned = True
        banned.user_obj.save(update_fields=["network_banned"])
        ok = self.person("ok@x.test", "Ok")
        self.list_card(ok)
        ids, _ = self.ids()
        self.assertEqual(ids, [ok.card])

    def test_uses_the_same_eligibility_as_discover(self):
        paused = self.person("paused@x.test", "Paused")
        self.list_card(paused)
        from network.models import CardListing

        CardListing.objects.filter(card_id=paused.card).update(paused=True)
        hidden = self.person("staffhidden@x.test", "Staff")
        self.list_card(hidden)
        CardListing.objects.filter(card_id=hidden.card).update(state="hidden")
        ids, _ = self.ids()
        self.assertEqual(ids, [])
        self.assertEqual(
            set(discover.eligible_listings().values_list("card_id", flat=True)), {self.me.user_obj.cards.first().id}
        )

    def test_at_most_ten(self):
        for i in range(12):
            self.list_card(self.person(f"p{i}@x.test", f"P{i}"))
        ids, _ = self.ids()
        self.assertEqual(len(ids), 10)

    def test_gate(self):
        self.switch("off")
        self.assertEqual(self.me.client.get(f"{API}network/suggestions").status_code, 404)
        self.switch("everyone")
        self.me.user_obj.network_banned = True
        self.me.user_obj.save(update_fields=["network_banned"])
        self.assertEqual(self.me.client.get(f"{API}network/suggestions").status_code, 403)
