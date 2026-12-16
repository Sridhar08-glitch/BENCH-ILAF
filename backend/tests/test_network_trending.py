"""The people network, part 2: the hourly Trending table (scores, the 3-visitor minimum, the per-day cap, connections, ranks, replacement)."""
from datetime import timedelta
from io import StringIO

from django.core.management import call_command
from django.utils import timezone

from analytics.models import Event
from network import discover
from network.models import CardListing, TrendingEntry

from .base import API
from .network_base import NetworkCase


class TrendingCase(NetworkCase):
    def setUp(self):
        super().setUp()
        self.viewer = self.person("viewer@x.test", "Vera Viewer")
        self.a = self.person("a@x.test", "Alpha")
        self.b = self.person("b@x.test", "Bravo")
        self.c = self.person("c@x.test", "Charlie")
        for p in (self.a, self.b, self.c):
            self.list_card(p)

    def event(self, p, kind="view", visitor="v1", days_ago=0, source="link"):
        e = Event.objects.create(card_id=p.card, type=kind, visitor_hash=visitor, source=source)
        if days_ago:
            Event.objects.filter(pk=e.pk).update(created_at=timezone.now() - timedelta(days=days_ago, hours=1))
        return e

    def visits(self, p, n, **kw):
        for i in range(n):
            self.event(p, visitor=f"{p.card[:4]}-{i}", **kw)

    def refresh(self):
        return discover.refresh()

    def entry(self, p, period="week"):
        return TrendingEntry.objects.filter(card_id=p.card, period=period).first()


class ScoreTests(TrendingCase):
    def test_a_card_needs_three_different_visitors(self):
        self.visits(self.a, 2)
        self.visits(self.b, 3)
        self.refresh()
        self.assertIsNone(self.entry(self.a))
        self.assertEqual(self.entry(self.b).rank, 1)
        self.assertEqual(self.entry(self.b).score, 3)

    def test_weights_views_one_saves_three_clicks_half(self):
        for i in range(3):
            self.event(self.a, "view", f"a{i}")
        self.event(self.a, "save", "a0")
        self.event(self.a, "link_click", "a1")
        self.refresh()
        self.assertEqual(self.entry(self.a).score, 3 + 3 + 0.5)

    def test_taps_count_like_views(self):
        for i in range(3):
            self.event(self.a, "tap", f"a{i}")
        self.refresh()
        self.assertEqual(self.entry(self.a).score, 3)

    def test_one_visitor_counts_once_per_day_and_per_kind(self):
        for i in range(2):
            self.event(self.a, "view", f"o{i}")
        for _ in range(40):
            self.event(self.a, "view", "spam")
            self.event(self.a, "save", "spam")
            self.event(self.a, "link_click", "spam")
        self.refresh()
        # two visitors with one view each, and the spammer's one day: 1 + 3 + 0.5, whatever the number of reloads
        self.assertEqual(self.entry(self.a).score, 2 + 4.5)

    def test_the_same_hash_on_another_day_counts_again(self):
        for i in range(3):
            self.event(self.a, "view", f"a{i}")
        self.event(self.a, "view", "a0", days_ago=2)
        self.refresh()
        self.assertEqual(self.entry(self.a).score, 4)

    def test_the_window_is_seven_days_for_week_and_thirty_for_month(self):
        for i in range(3):
            self.event(self.a, "view", f"a{i}", days_ago=10)
        self.refresh()
        self.assertIsNone(self.entry(self.a, "week"))
        self.assertEqual(self.entry(self.a, "month").score, 3)
        for i in range(3):
            self.event(self.b, "view", f"b{i}", days_ago=40)
        self.refresh()
        self.assertIsNone(self.entry(self.b, "month"))

    def test_events_without_a_visitor_and_rolled_up_rows_are_ignored(self):
        for i in range(5):
            self.event(self.a, "view", "")
        Event.objects.create(card_id=self.a.card, type="view", visitor_hash="", weight=50, rolled=True)
        self.refresh()
        self.assertIsNone(self.entry(self.a))

    def test_accepted_connections_add_five_points_each_up_to_five(self):
        self.visits(self.a, 3)
        others = [self.person(f"o{i}@x.test", f"Other {i}") for i in range(7)]
        for other in others[:2]:
            self.befriend(other, self.a)
        self.refresh()
        self.assertEqual(self.entry(self.a).score, 3 + 10)
        for other in others[2:]:
            self.befriend(other, self.a)
        self.refresh()
        self.assertEqual(self.entry(self.a).score, 3 + 25)  # seven connections, five count

    def test_connections_alone_do_not_make_a_card_eligible(self):
        friend = self.person("friend@x.test")
        self.befriend(friend, self.a)
        self.refresh()
        self.assertIsNone(self.entry(self.a))

    def test_a_pending_or_declined_request_scores_nothing(self):
        self.visits(self.a, 3)
        friend = self.person("friend@x.test")
        self.connect(friend, self.a)
        self.refresh()
        self.assertEqual(self.entry(self.a).score, 3)


class RankTests(TrendingCase):
    def test_ranks_follow_the_score_and_start_at_one(self):
        self.visits(self.a, 3)
        self.visits(self.b, 5)
        self.visits(self.c, 4)
        written = self.refresh()
        self.assertEqual(written, {"week": 3, "month": 3})
        self.assertEqual([self.entry(p).rank for p in (self.b, self.c, self.a)], [1, 2, 3])

    def test_the_table_is_replaced_not_added_to(self):
        self.visits(self.a, 3)
        self.refresh()
        self.refresh()
        self.assertEqual(TrendingEntry.objects.filter(period="week").count(), 1)
        TrendingEntry.objects.filter(period="week").update(rank=9)
        self.refresh()
        self.assertEqual(self.entry(self.a).rank, 1)
        Event.objects.filter(card_id=self.a.card).delete()
        self.refresh()
        self.assertEqual(TrendingEntry.objects.count(), 0)

    def test_unlisted_hidden_banned_and_unpublished_cards_are_not_ranked(self):
        for p in (self.a, self.b, self.c):
            self.visits(p, 3)
        self.a.client.put(f"{API}cards/{self.a.card}/listing", {"listed": False}, format="json")
        CardListing.objects.filter(card_id=self.b.card).update(state="hidden")
        self.c.user_obj.network_banned = True
        self.c.user_obj.save()
        self.refresh()
        self.assertEqual(TrendingEntry.objects.count(), 0)

    def test_a_card_whose_plan_is_not_live_is_marked_paused_and_dropped(self):
        from billing.models import Subscription

        self.visits(self.a, 3)
        Subscription.objects.filter(workspace_id=self.a.ws).update(status="cancelled")
        from billing.entitlements import card_is_live
        from cards.models import Card

        if card_is_live(Card.objects.get(pk=self.a.card)):
            self.skipTest("the trial of this set-up does not end with the subscription")
        self.refresh()
        self.assertTrue(CardListing.objects.get(card_id=self.a.card).paused)
        self.assertIsNone(self.entry(self.a))

    def test_the_command_runs_and_prunes_old_events(self):
        from network.models import NetworkEvent

        self.visits(self.a, 3)
        old = NetworkEvent.objects.create(user=self.a.user_obj, type="request", payload={})
        NetworkEvent.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=4))
        fresh = NetworkEvent.objects.create(user=self.a.user_obj, type="request", payload={})
        out = StringIO()
        call_command("refresh_trending", stdout=out)
        self.assertIn("1 cards this week", out.getvalue())
        self.assertFalse(NetworkEvent.objects.filter(pk=old.pk).exists())
        self.assertTrue(NetworkEvent.objects.filter(pk=fresh.pk).exists())

    def test_trending_tab_lists_ranked_cards_and_other_tabs_show_the_rank(self):
        self.visits(self.a, 3)
        self.visits(self.b, 5)
        self.refresh()
        res = self.viewer.client.get(API + "discover", {"tab": "trending", "period": "week"})
        self.assertEqual([(r["card_id"], r["trending_rank"]) for r in res.data["results"]], [(self.b.card, 1), (self.a.card, 2)])
        self.assertEqual(res.data["total"], 2)
        alll = {r["card_id"]: r["trending_rank"] for r in self.viewer.client.get(API + "discover").data["results"]}
        self.assertEqual(alll, {self.a.card: 2, self.b.card: 1, self.c.card: None})
        month = self.viewer.client.get(API + "discover", {"tab": "trending", "period": "month", "industry": "legal"})
        self.assertEqual(month.data["results"], [])

    def test_the_trending_tab_respects_blocks_and_filters(self):
        self.visits(self.a, 3)
        self.visits(self.b, 4)
        self.refresh()
        self.viewer.client.post(API + "network/blocks", {"user_id": self.b.uid}, format="json")
        res = self.viewer.client.get(API + "discover", {"tab": "trending"})
        self.assertEqual([r["card_id"] for r in res.data["results"]], [self.a.card])
