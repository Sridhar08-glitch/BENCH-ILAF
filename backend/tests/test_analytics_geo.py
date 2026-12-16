"""The countries of the analytics overview: all numbers per country, the previous window, sources, devices, the cap of 60, who sees what."""
from datetime import datetime, timedelta, timezone as dt_tz

from django.utils import timezone

from analytics.models import Event
from cards.models import Card

from .base import API
from .ops_base import OpsTestCase
from .test_entitlements import ExtrasCase


def at(days_ago, hour=12):
    base = timezone.now().astimezone(dt_tz.utc).replace(hour=hour, minute=0, second=0, microsecond=0)
    return base - timedelta(days=days_ago)


class GeoCase(OpsTestCase):
    def setUp(self):
        super().setUp()
        self.eve = self.add("eve@example.com", "Eve Employee")
        self.sam = self.add("sam@example.com", "Sam Seller")
        self.cards = {n: Card.objects.get(pk=getattr(self, n).card_id) for n in ("eve", "sam")}

    def ev(self, who, type_="view", country="QA", days_ago=1, **kw):
        e = Event.objects.create(card=self.cards[who], type=type_, country=country, **kw)
        Event.objects.filter(pk=e.pk).update(created_at=at(days_ago))
        return e

    def rows(self, client=None, **params):
        res = (client or self.owner.client).get(self.url("analytics"), {"days": 7, **params})
        self.assertEqual(res.status_code, 200, res.content)
        return res.data["locations"]


class LocationRowTests(GeoCase):
    def test_numbers_per_country(self):
        for i in range(3):
            self.ev("eve", source="qr", device="ios", visitor_hash=f"a{i}")
        self.ev("eve", source="nfc", device="android", visitor_hash="a0")  # same visitor again: one unique
        self.ev("eve", source="link", device="desktop")
        self.ev("eve", "tap")
        self.ev("eve", "save")
        self.ev("eve", "link_click", kind="WhatsApp")
        for _ in range(2):
            self.ev("sam", country="GB", source="email", device="weird", visitor_hash="b")
        rows = {r["country"]: r for r in self.rows()}
        qa = rows["QA"]
        self.assertEqual(
            (qa["count"], qa["unique_visitors"], qa["scans"], qa["taps"], qa["saves"], qa["link_clicks"]),
            (5, 3, 3, 2, 1, 1),  # taps: one NFC view and one tap event
        )
        self.assertEqual(qa["sources"], [{"key": "nfc", "count": 1}, {"key": "qr", "count": 3}, {"key": "link", "count": 1}])
        self.assertEqual(qa["devices"], [{"key": "ios", "count": 3}, {"key": "android", "count": 1}, {"key": "desktop", "count": 1}])
        gb = rows["GB"]
        self.assertEqual((gb["count"], gb["unique_visitors"], gb["scans"], gb["taps"]), (2, 1, 0, 0))
        self.assertEqual(gb["sources"], [{"key": "email", "count": 2}])
        self.assertEqual(gb["devices"], [{"key": "other", "count": 2}])  # an unknown device counts as other
        self.assertEqual([r["country"] for r in self.rows()], ["QA", "GB"])  # most views first

    def test_every_field_is_there_and_totals_match(self):
        self.ev("eve")
        res = self.owner.client.get(self.url("analytics"), {"days": 7})
        row = res.data["locations"][0]
        for key in ("country", "count", "unique_visitors", "scans", "taps", "saves", "link_clicks", "prev_count", "sources", "devices"):
            self.assertIn(key, row)
        self.assertEqual(sum(r["count"] for r in res.data["locations"]), res.data["totals"]["views"])

    def test_previous_window(self):
        for _ in range(2):
            self.ev("eve")
        for _ in range(4):
            self.ev("eve", days_ago=10)  # previous period of 7 days
        self.ev("eve", country="AE")
        rows = {r["country"]: r for r in self.rows()}
        self.assertEqual(rows["QA"]["prev_count"], 4)
        self.assertIsNone(rows["AE"]["prev_count"])  # nothing before: no change to show

    def test_countries_with_only_other_events_are_left_out(self):
        self.ev("eve", "save", country="FR")
        self.assertEqual(self.rows(), [])

    def test_unknown_country_is_a_row(self):
        self.ev("eve", country="unknown")
        self.assertEqual([r["country"] for r in self.rows()], ["unknown"])


class UnknownCountryTests(GeoCase):
    def test_visits_without_a_country_are_counted_apart(self):
        for i in range(3):
            self.ev("eve", country="unknown", source="qr", visitor_hash=f"u{i}")
        self.ev("eve", country="unknown", source="nfc", visitor_hash="u0")
        self.ev("eve", "save", country="unknown")
        self.ev("eve", "link_click", country="unknown", kind="Website")
        self.ev("sam", country="QA")
        data = self.owner.client.get(self.url("analytics"), {"days": 7}).data
        self.assertEqual(
            data["locations_unknown"],
            {"count": 4, "unique_visitors": 3, "scans": 3, "taps": 1, "saves": 1, "link_clicks": 1},
        )
        self.assertEqual([r["country"] for r in data["locations"]], ["unknown", "QA"])  # the list is as before
        # scoping: an employee only counts their own card
        mine = self.eve.client.get(self.url("analytics"), {"days": 7}).data
        self.assertEqual(mine["locations_unknown"]["count"], 4)
        theirs = self.sam.client.get(self.url("analytics"), {"days": 7}).data
        self.assertEqual(theirs["locations_unknown"]["count"], 0)

    def test_all_zero_without_visits(self):
        data = self.owner.client.get(self.url("analytics"), {"days": 7}).data
        self.assertEqual(data["locations_unknown"], {"count": 0, "unique_visitors": 0, "scans": 0, "taps": 0, "saves": 0, "link_clicks": 0})


class LimitAndQueryTests(GeoCase):
    def codes(self, n):
        return [f"{a}{b}" for a in "ABCDEFGHIJKLMNOPQRSTUVWXYZ" for b in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"][:n]

    def test_top_sixty_by_views(self):
        codes = self.codes(70)
        Event.objects.bulk_create([
            Event(card=self.cards["eve"], type="view", country=code, created_at=at(1)) for i, code in enumerate(codes) for _ in range(i + 1)
        ])
        rows = self.rows()
        self.assertEqual(len(rows), 60)
        self.assertEqual(rows[0]["country"], codes[69])
        self.assertEqual(rows[0]["count"], 70)
        self.assertEqual(rows[-1]["count"], 11)  # the ten smallest were cut
        self.assertEqual([r["count"] for r in rows], sorted((r["count"] for r in rows), reverse=True))

    def test_query_count_does_not_grow_with_countries(self):
        def count(n):
            Event.objects.all().delete()
            Event.objects.bulk_create([
                Event(card=self.cards["eve"], type="view", country=code, source="qr", device="ios", visitor_hash=code, created_at=at(1))
                for code in self.codes(n)
            ])
            from django.db import connection
            from django.test.utils import CaptureQueriesContext

            with CaptureQueriesContext(connection) as ctx:
                res = self.owner.client.get(self.url("analytics"), {"days": 7})
            self.assertEqual(len(res.data["locations"]), min(n, 60))
            return len(ctx)

        self.assertEqual(count(3), count(150))


class ScopeTests(GeoCase):
    def test_employee_sees_only_own_cards_and_manager_sees_all(self):
        for _ in range(2):
            self.ev("eve", country="QA")
        for _ in range(3):
            self.ev("sam", country="QA")
        self.ev("sam", country="OM")
        mine = {r["country"]: r["count"] for r in self.rows(client=self.eve.client)}
        self.assertEqual(mine, {"QA": 2})
        everyone = {r["country"]: r["count"] for r in self.rows()}
        self.assertEqual(everyone, {"QA": 5, "OM": 1})
        one_card = {r["country"]: r["count"] for r in self.rows(card_id=str(self.cards["sam"].id))}
        self.assertEqual(one_card, {"QA": 3, "OM": 1})


class PersonalGeoTests(ExtrasCase):
    def test_personal_card_without_the_extra_gets_an_empty_list(self):
        card, cid = self.bought([])
        Event.objects.create(card=card, type="view", country="QA")
        res = self.person.client.get(f"{API}workspaces/{self.person.ws}/analytics")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["locations"], [])
        self.assertEqual(res.data["locations_unknown"]["count"], 0)  # nothing is revealed without the extra
        card2, cid2 = self.bought(["analytics"])
        Event.objects.create(card=card2, type="view", country="QA")
        res = self.person.client.get(f"{API}workspaces/{self.person.ws}/analytics")
        self.assertEqual([r["country"] for r in res.data["locations"]], ["QA"])
