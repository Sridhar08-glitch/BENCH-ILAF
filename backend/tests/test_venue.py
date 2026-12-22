"""Restaurant and cafe mode: venue settings, tables, order types, daily tickets, table requests, the kitchen board and opening hours."""
from datetime import datetime, timedelta, timezone as dt_tz
from decimal import Decimal

from django.core import mail
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from cards.models import Product, StoreSettings, Table, TableRequest, TicketCounter
from notify.owner_mail import notify_new_order
from orders import venue
from orders.models import Order

from .base import API, BIG_RATES, ApiTestCase
from .test_orders import OrderCase
from .test_plan_features import put_on

ALL_DAY = [{"d": d, "open": "00:00", "close": "00:00", "closed": False} for d in range(7)]
ALL_CLOSED = [{"d": d, "open": "", "close": "", "closed": True} for d in range(7)]


def utc(*args):
    return datetime(*args, tzinfo=dt_tz.utc)


class HoursHelperTests(ApiTestCase):
    def test_open_and_closed_in_the_cards_time_zone(self):
        days = [{"d": d, "open": "09:00", "close": "17:00", "closed": d == 4} for d in range(7)]
        # Monday 2026-12-21: 10:00 in Qatar (UTC+3) is 07:00 UTC.
        self.assertTrue(venue.is_open_at(days, "Asia/Qatar", utc(2026, 12, 21, 7, 0)))
        self.assertFalse(venue.is_open_at(days, "Asia/Qatar", utc(2026, 12, 21, 4, 0)))  # 07:00 local
        self.assertFalse(venue.is_open_at(days, "Asia/Qatar", utc(2026, 12, 21, 14, 0)))  # 17:00 local, closing time itself is closed
        self.assertFalse(venue.is_open_at(days, "Asia/Qatar", utc(2026, 12, 25, 7, 0)))  # Friday is closed
        self.assertTrue(venue.is_open_at(days, "UTC", utc(2026, 12, 21, 4, 0)) is False)

    def test_no_hours_means_unknown(self):
        self.assertIsNone(venue.is_open_at(None, "Asia/Qatar", utc(2026, 12, 21, 7, 0)))
        self.assertIsNone(venue.is_open_at([], "Asia/Qatar", utc(2026, 12, 21, 7, 0)))

    def test_a_window_past_midnight_covers_the_next_morning(self):
        days = [{"d": d, "open": "18:00", "close": "02:00", "closed": False} for d in range(7)]
        self.assertTrue(venue.is_open_at(days, "UTC", utc(2026, 12, 21, 23, 0)))
        self.assertTrue(venue.is_open_at(days, "UTC", utc(2026, 12, 22, 1, 30)))
        self.assertFalse(venue.is_open_at(days, "UTC", utc(2026, 12, 22, 2, 0)))
        self.assertFalse(venue.is_open_at(days, "UTC", utc(2026, 12, 22, 12, 0)))
        closed_monday = [dict(d, closed=d["d"] == 0) for d in days]
        self.assertFalse(venue.is_open_at(closed_monday, "UTC", utc(2026, 12, 21, 23, 0)))  # Monday evening is closed
        self.assertTrue(venue.is_open_at(closed_monday, "UTC", utc(2026, 12, 22, 1, 0)) is False)  # and so is its spill into Tuesday

    def test_pickup_time_window_and_format(self):
        days = [{"d": d, "open": "09:00", "close": "17:00", "closed": False} for d in range(7)]
        now = utc(2026, 12, 21, 7, 0)
        self.assertTrue(venue.time_in_window(days, "UTC", "09:00", now))
        self.assertTrue(venue.time_in_window(days, "UTC", "16:59", now))
        self.assertFalse(venue.time_in_window(days, "UTC", "17:00", now))
        self.assertTrue(venue.time_in_window(None, "UTC", "03:00", now))
        for good in ("00:00", "09:30", "23:59"):
            self.assertTrue(venue.hhmm_ok(good))
        for bad in ("24:00", "9:30", "09:60", "", None, 930, "asap"):
            self.assertFalse(venue.hhmm_ok(bad))

    def test_status_words_and_tags(self):
        self.assertEqual([venue.status_word(s) for s in ("new", "confirmed", "ready", "delivered", "cancelled")], ["received", "preparing", "ready", "served", "cancelled"])
        errors = {}
        self.assertEqual(venue.clean_tags(["vegan", "spicy", "vegan"], errors), ["vegan", "spicy"])
        self.assertEqual(errors, {})
        self.assertEqual(venue.clean_tags(["nope"], errors), [])
        self.assertIn("tags", errors)
        errors = {}
        venue.clean_tags(list(venue.TAGS[:7]), errors)
        self.assertIn("tags", errors)


class VenueCase(OrderCase):
    def setUp(self):
        super().setUp()
        self.settings_url = f"{API}cards/{self.card['id']}/store-settings"
        self.tables_url = f"{API}cards/{self.card['id']}/tables"
        self.public = f"{API}public/cards/{self.card['public_code']}"

    def restaurant(self, **values):
        body = {"venue_mode": "restaurant", "dine_in_enabled": True, "pickup_enabled": True, "delivery_enabled": True, **values}
        res = self.person.client.put(self.settings_url, body, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        return res.data

    def add_table(self, name="T1"):
        res = self.person.client.post(self.tables_url, {"name": name}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data[0]

    def hours(self, days):
        res = self.person.client.post(f"{API}cards/{self.card['id']}/sections", {"kind": "hours", "data": {"timezone": "Asia/Qatar", "days": days}}, format="json")
        self.assertEqual(res.status_code, 201, res.content)

    def dine(self, table, **extra):
        return self.place(order_type="dine_in", table=table["code"], **extra)

    def dine_in_minimal(self, table, **extra):
        payload = {"items": [{"product_id": self.coffee["id"], "qty": 1}], "order_type": "dine_in", "table": table["code"], "consent": True, **extra}
        return APIClient().post(self.url, payload, format="json")


class VenueSettingsTests(VenueCase):
    def test_defaults_are_shop_mode_and_restaurant_needs_an_order_type(self):
        data = self.person.client.get(self.settings_url).data
        self.assertEqual((data["venue_mode"], data["pickup_enabled"], data["delivery_enabled"], data["dine_in_enabled"]), ("shop", True, True, False))
        res = self.person.client.put(self.settings_url, {"venue_mode": "restaurant", "dine_in_enabled": False, "pickup_enabled": False, "delivery_enabled": False}, format="json")
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn("venue_mode", res.data["error"]["fields"])
        self.assertFalse(StoreSettings.objects.exists())
        saved = self.restaurant(prep_time_minutes=20, service_note="Order at the table, we bring it.", call_waiter_enabled=True)
        self.assertEqual((saved["venue_mode"], saved["prep_time_minutes"], saved["call_waiter_enabled"]), ("restaurant", 20, True))

    def test_bad_values_are_refused(self):
        for bad in ({"venue_mode": "hotel"}, {"prep_time_minutes": 241}, {"prep_time_minutes": -1}, {"prep_time_minutes": "10"}, {"prep_time_minutes": True},
                    {"service_note": "x" * 201}, {"service_note": 4}, {"dine_in_enabled": "yes"}, {"enforce_hours": 1}, {"table_ordering": None}):
            self.assertEqual(self.person.client.put(self.settings_url, bad, format="json").status_code, 400, bad)
        self.assertEqual(self.person.client.put(self.settings_url, {"prep_time_minutes": 240, "service_note": "x" * 200}, format="json").status_code, 200)

    def test_public_store_shows_the_venue_block_only_for_restaurants(self):
        before = APIClient().get(f"{self.public}/products").data["store"]
        self.assertNotIn("venue", before)
        self.restaurant(prep_time_minutes=15, pickup_only=True)
        store = APIClient().get(f"{self.public}/products").data["store"]
        self.assertEqual(store["venue"]["venue_mode"], "restaurant")
        self.assertEqual(store["venue"]["prep_time_minutes"], 15)
        self.assertIsNone(store["venue"]["open_now"])
        self.assertFalse(store["pickup_only"])  # a restaurant picks its order types in the venue block

    def test_a_stranger_cannot_change_the_venue(self):
        stranger = self.signup("stranger@example.com", "Stranger")
        res = stranger.client.put(self.settings_url, {"venue_mode": "restaurant"}, format="json")
        self.assertIn(res.status_code, (403, 404))
        self.assertFalse(StoreSettings.objects.exists())


class TablesTests(VenueCase):
    def test_tables_need_restaurant_mode(self):
        res = self.person.client.post(self.tables_url, {"name": "T1"}, format="json")
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.data["error"]["code"], "not_restaurant")

    def test_add_rename_deactivate_delete(self):
        self.restaurant()
        table = self.add_table("Terrace 2")
        self.assertRegex(table["code"], r"^[a-z0-9]{8}$")
        url = f"{self.tables_url}/{table['id']}"
        self.assertEqual(self.person.client.patch(url, {"name": "Terrace 3"}, format="json").data["name"], "Terrace 3")
        self.assertFalse(self.person.client.patch(url, {"active": False}, format="json").data["active"])
        self.assertEqual(self.person.client.post(self.tables_url, {"name": "terrace 3"}, format="json").status_code, 400)  # same name, any case
        self.assertEqual(self.person.client.post(self.tables_url, {"name": "x" * 21}, format="json").status_code, 400)
        self.assertEqual(self.person.client.post(self.tables_url, {"name": "  "}, format="json").status_code, 400)
        self.assertEqual(self.person.client.delete(url).status_code, 204)
        self.assertEqual(self.person.client.get(self.tables_url).data, [])

    def test_bulk_add_numbered_tables(self):
        self.restaurant()
        res = self.person.client.post(self.tables_url, {"count": 12}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual([t["name"] for t in res.data], [f"T{i}" for i in range(1, 13)])
        self.assertEqual(len({t["code"] for t in res.data}), 12)
        more = self.person.client.post(self.tables_url, {"count": 2, "prefix": "Patio ", "start": 5}, format="json")
        self.assertEqual([t["name"] for t in more.data], ["Patio 5", "Patio 6"])
        self.assertEqual(self.person.client.post(self.tables_url, {"count": 1}, format="json").status_code, 400)  # T1 exists
        for bad in (0, 101, True, "5", None):
            self.assertEqual(self.person.client.post(self.tables_url, {"count": bad}, format="json").status_code, 400, bad)
        self.assertEqual(Table.objects.count(), 14)
        names = [t["name"] for t in self.person.client.get(self.tables_url).data]
        self.assertEqual(names[:2], ["T1", "T2"])  # in the order they were made

    def test_up_to_100_at_once(self):
        self.restaurant()
        self.assertEqual(self.person.client.post(self.tables_url, {"count": 100}, format="json").status_code, 201)
        self.assertEqual(self.person.client.post(self.tables_url, {"count": 100, "prefix": "B"}, format="json").status_code, 201)
        self.assertEqual(self.person.client.post(self.tables_url, {"count": 1, "prefix": "C"}, format="json").status_code, 400)  # the card holds 200

    def test_workspace_isolation(self):
        self.restaurant()
        table = self.add_table()
        stranger = self.signup("stranger@example.com", "Stranger")
        for call in (
            stranger.client.get(self.tables_url),
            stranger.client.post(self.tables_url, {"name": "T9"}, format="json"),
            stranger.client.patch(f"{self.tables_url}/{table['id']}", {"name": "Hack"}, format="json"),
            stranger.client.delete(f"{self.tables_url}/{table['id']}"),
            stranger.client.get(f"{API}cards/{self.card['id']}/kitchen"),
            stranger.client.get(f"{API}cards/{self.card['id']}/table-requests"),
        ):
            self.assertIn(call.status_code, (403, 404))
        self.assertEqual(Table.objects.get().name, "T1")

    def test_plan_without_store_cannot_write_tables_but_can_read(self):
        self.restaurant()
        put_on(self.person.ws, ["events"])
        res = self.person.client.post(self.tables_url, {"name": "T2"}, format="json")
        self.assertEqual((res.status_code, res.json()["error"]["code"]), (403, "plan_feature"))
        req = f"{API}cards/{self.card['id']}/table-requests/{'0' * 8}-0000-0000-0000-{'0' * 12}"
        self.assertEqual(self.person.client.patch(req, {"status": "done"}, format="json").json()["error"]["code"], "plan_feature")
        self.assertEqual(self.person.client.get(self.tables_url).status_code, 200)

    def test_public_table_lookup(self):
        self.restaurant(call_waiter_enabled=True)
        table = self.add_table("T5")
        res = APIClient().get(f"{self.public}/tables/{table['code']}")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["name"], res.data["ordering"], res.data["call_waiter"]), ("T5", True, True))
        self.assertEqual(APIClient().get(f"{self.public}/tables/zzzzzzzz").status_code, 404)
        self.person.client.patch(f"{self.tables_url}/{table['id']}", {"active": False}, format="json")
        self.assertEqual(APIClient().get(f"{self.public}/tables/{table['code']}").status_code, 404)


class OrderTypeTests(VenueCase):
    def test_dine_in_needs_no_name_phone_address_fee_or_minimum(self):
        self.restaurant()
        self.person.client.put(self.settings_url, {"delivery_fee": "9", "min_order": "100"}, format="json")
        table = self.add_table("T5")
        res = self.dine_in_minimal(table, note="No nuts please")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual((res.data["order_type"], res.data["table_name"], res.data["ticket_number"]), ("dine_in", "T5", 1))
        order = Order.objects.get()
        self.assertEqual((order.customer_name, order.customer_phone, order.address, order.note), ("", "", "", "No nuts please"))
        self.assertEqual((order.delivery_fee, order.total, order.table_id), (Decimal("0"), Decimal("12.50"), uuid_of(table)))
        self.assertEqual(order.phone_key, "")

    def test_dine_in_phone_is_checked_when_given(self):
        self.restaurant()
        table = self.add_table()
        self.assertEqual(self.dine_in_minimal(table, phone="12").status_code, 400)
        self.assertEqual(self.dine_in_minimal(table, phone="+974 5555 1234").status_code, 201)

    def test_dine_in_rules(self):
        self.restaurant()
        table = self.add_table()
        no_table = self.place(order_type="dine_in")
        self.assertEqual(no_table.status_code, 400)
        self.assertIn("table", no_table.data["error"]["fields"])
        self.assertEqual(self.place(order_type="dine_in", table="nope1234").status_code, 400)
        self.person.client.patch(f"{self.tables_url}/{table['id']}", {"active": False}, format="json")
        self.assertEqual(self.dine(table).status_code, 400)  # an inactive table
        self.person.client.patch(f"{self.tables_url}/{table['id']}", {"active": True}, format="json")
        self.restaurant(dine_in_enabled=False)
        self.assertEqual(self.dine(table).status_code, 400)
        self.restaurant(dine_in_enabled=True, table_ordering=False)
        self.assertEqual(self.dine(table).status_code, 400)  # the menu can be read, ordering is up to the staff
        self.assertEqual(Order.objects.count(), 0)
        self.restaurant(table_ordering=True)
        self.assertEqual(self.dine(table).status_code, 201)

    def test_a_table_of_another_card_is_refused(self):
        self.restaurant()
        other = self.signup("other@example.com", "Other Owner")
        self.buy(other, "business")
        other_card = self.published_card(other)
        other.client.post(f"{API}cards/{other_card['id']}/products", {"title": "Tea", "price": "3"}, format="json")
        other.client.put(f"{API}cards/{other_card['id']}/store-settings", {"venue_mode": "restaurant", "dine_in_enabled": True}, format="json")
        foreign = other.client.post(f"{API}cards/{other_card['id']}/tables", {"name": "T1"}, format="json").data[0]
        res = self.dine(foreign)
        self.assertEqual(res.status_code, 400, res.content)
        self.assertEqual(Order.objects.count(), 0)

    def test_pickup_needs_name_and_phone_and_costs_no_delivery_fee(self):
        self.restaurant()
        self.person.client.put(self.settings_url, {"delivery_fee": "9"}, format="json")
        res = self.place(order_type="pickup")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Order.objects.get().delivery_fee, Decimal("0"))
        self.assertEqual(self.dine_in_minimal_pickup().status_code, 400)

    def dine_in_minimal_pickup(self):
        return APIClient().post(self.url, {"items": [{"product_id": self.coffee["id"], "qty": 1}], "order_type": "pickup", "consent": True}, format="json")

    def test_delivery_keeps_the_fee_and_the_minimum(self):
        self.restaurant()
        self.person.client.put(self.settings_url, {"delivery_fee": "9", "min_order": "40"}, format="json")
        self.assertEqual(self.place(order_type="delivery").status_code, 400)  # 33 < 40
        res = self.place(order_type="delivery", items=[{"product_id": self.coffee["id"], "qty": 4}])
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Order.objects.get().total, Decimal("59.00"))
        self.assertEqual(self.place(order_type="pickup", items=[{"product_id": self.coffee["id"], "qty": 1}]).status_code, 400)  # the minimum applies to pickup

    def test_default_type_and_disabled_types(self):
        self.restaurant(delivery_enabled=False)
        self.assertEqual(self.place().data["order_type"], "pickup")  # nothing asked: the first the venue offers
        self.assertEqual(self.place(order_type="delivery").status_code, 400)
        self.restaurant(delivery_enabled=True, pickup_enabled=False)
        self.assertEqual(self.place(order_type="pickup").status_code, 400)
        self.assertEqual(self.place(order_type="teleport").status_code, 400)

    def test_shop_mode_is_unchanged(self):
        res = self.place()
        self.assertEqual(set(res.data), {"number", "status", "total", "currency"})
        order = Order.objects.get()
        self.assertEqual((order.order_type, order.ticket_number, order.table_id), ("delivery", None, None))
        self.assertNotIn("ticket_number", self.person.client.get(f"{API}workspaces/{self.person.ws}/orders").data["results"][0])
        self.assertEqual(self.place(order_type="dine_in", table="abcdefgh").status_code, 400)
        self.assertEqual(self.place(order_type="pickup").status_code, 400)
        self.assertEqual(self.place(order_type="delivery").status_code, 201)

    def test_closed_shop_still_refuses_and_loyalty_and_discounts_still_work(self):
        self.restaurant()
        table = self.add_table()
        self.person.client.put(self.settings_url, {"closed": True}, format="json")
        res = self.dine(table)
        self.assertEqual((res.status_code, res.data["error"]["code"]), (409, "store_closed"))
        self.person.client.put(self.settings_url, {"closed": False}, format="json")
        code = self.person.client.post(f"{API}cards/{self.card['id']}/discount-codes", {"code": "TEN", "kind": "percent", "value": "10"}, format="json")
        self.assertEqual(code.status_code, 201, code.content)
        res = self.dine(table, discount_code="TEN")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Order.objects.get().discount_amount, Decimal("3.30"))

    def test_points_need_a_phone(self):
        self.restaurant()
        table = self.add_table()
        res = self.dine_in_minimal(table, use_points=True)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Order.objects.count(), 0)

    def test_honeypot_and_consent(self):
        self.restaurant()
        table = self.add_table()
        self.assertEqual(self.dine_in_minimal(table, website_url="http://spam.example").status_code, 201)
        self.assertEqual(Order.objects.count(), 0)
        self.assertEqual(self.dine_in_minimal(table, consent=False).status_code, 400)

    def test_pickup_time(self):
        self.restaurant()
        self.hours(ALL_CLOSED[:6] + [{"d": 6, "open": "00:00", "close": "00:00", "closed": False}])
        # closed all week but Sunday: any time is outside today's window unless today is Sunday; check the format rules and "asap".
        self.assertEqual(self.place(order_type="pickup", pickup_time="25:99").status_code, 400)
        self.assertEqual(self.place(order_type="pickup", pickup_time="asap").status_code, 201)
        self.assertEqual(Order.objects.get().pickup_time, "")

    def test_pickup_time_inside_the_hours_is_kept(self):
        self.restaurant()
        self.hours(ALL_DAY)
        self.assertEqual(self.place(order_type="pickup", pickup_time="18:30").status_code, 201)
        self.assertEqual(Order.objects.get().pickup_time, "18:30")
        self.hours_replace(ALL_CLOSED)
        res = self.place(order_type="pickup", pickup_time="18:30")
        self.assertEqual(res.status_code, 400)
        self.assertIn("pickup_time", res.data["error"]["fields"])

    def hours_replace(self, days):
        from cards.models import CardSection

        section = CardSection.objects.get(card_id=self.card["id"], kind="hours")
        section.data = {**section.data, "days": days}
        section.save()


class EnforceHoursTests(VenueCase):
    def test_closed_hours_refuse_dine_in_and_pickup_when_switched_on(self):
        self.restaurant(enforce_hours=True)
        table = self.add_table()
        self.hours(ALL_CLOSED)
        res = self.dine(table)
        self.assertEqual((res.status_code, res.data["error"]["code"]), (409, "venue_closed_hours"))
        self.assertEqual(self.place(order_type="pickup").status_code, 409)
        self.assertEqual(self.place(order_type="delivery").status_code, 201)  # delivery is not tied to the hours
        self.assertFalse(APIClient().get(f"{self.public}/products").data["store"]["venue"]["open_now"])

    def test_switched_off_or_no_hours_never_refuses(self):
        self.restaurant(enforce_hours=True)
        table = self.add_table()
        self.assertEqual(self.dine(table).status_code, 201)  # no hours section
        self.hours(ALL_CLOSED)
        self.restaurant(enforce_hours=False)
        table2 = self.add_table("T2")
        self.assertEqual(self.dine(table2).status_code, 201)

    def test_open_hours_allow_orders(self):
        self.restaurant(enforce_hours=True)
        table = self.add_table()
        self.hours(ALL_DAY)
        self.assertEqual(self.dine(table).status_code, 201)
        self.assertTrue(APIClient().get(f"{self.public}/products").data["store"]["venue"]["open_now"])


class TicketTests(VenueCase):
    def test_tickets_count_up_per_card_and_day(self):
        self.restaurant()
        self.assertEqual([self.place(order_type="pickup").data["ticket_number"] for _ in range(3)], [1, 2, 3])
        card = Order.objects.first().card
        self.assertEqual(venue.next_ticket(card, timezone.now() + timedelta(days=2)), 1)  # a new day starts again
        self.assertEqual(venue.next_ticket(card), 4)
        self.assertEqual(TicketCounter.objects.filter(card=card).count(), 2)

    def test_the_counter_is_raised_in_the_database(self):
        self.restaurant()
        self.place(order_type="pickup")
        card = Order.objects.get().card
        row = TicketCounter.objects.get(card=card)
        TicketCounter.objects.filter(pk=row.pk).update(last=40)  # another worker moved it since `row` was read
        self.assertEqual(venue.next_ticket(card), 41)
        self.assertEqual(venue.next_ticket(card), 42)
        self.assertEqual(TicketCounter.objects.get(pk=row.pk).last, 42)

    def test_tickets_are_kept_per_card(self):
        self.restaurant()
        self.place(order_type="pickup")
        other = self.signup("other@example.com", "Other Owner")
        self.buy(other, "business")
        card = self.published_card(other)
        other.client.post(f"{API}cards/{card['id']}/products", {"title": "Tea", "price": "3"}, format="json")
        other.client.put(f"{API}cards/{card['id']}/store-settings", {"venue_mode": "restaurant"}, format="json")
        product = Product.objects.get(card_id=card["id"])
        res = APIClient().post(f"{API}public/cards/{card['public_code']}/orders", {
            "items": [{"product_id": str(product.id), "qty": 1}], "order_type": "pickup", "name": "A", "phone": "+974 5555 1234", "consent": True,
        }, format="json")
        self.assertEqual(res.data["ticket_number"], 1)

    def test_a_failed_order_does_not_burn_a_ticket(self):
        self.restaurant()
        self.assertEqual(self.place(order_type="pickup", items=[{"product_id": self.tea["id"], "qty": 99}]).status_code, 400)
        self.assertEqual(self.place(order_type="pickup").data["ticket_number"], 1)


class TableThrottleTests(VenueCase):
    def test_one_order_per_table_in_thirty_seconds(self):
        self.restaurant()
        t1, t2 = self.add_table("T1"), self.add_table("T2")
        self.assertEqual(self.dine_in_minimal(t1).status_code, 201)
        res = self.dine_in_minimal(t1)
        self.assertEqual((res.status_code, res.data["error"]["code"]), (429, "table_busy"))
        self.assertEqual(self.dine_in_minimal(t2).status_code, 201)  # another table is free
        Order.objects.filter(table_id=t1["id"]).update(created_at=timezone.now() - timedelta(seconds=31))
        self.assertEqual(self.dine_in_minimal(t1).status_code, 201)
        self.assertEqual(Order.objects.count(), 3)


class StatusViewTests(VenueCase):
    def test_a_dine_in_order_without_phone_is_followed_by_its_number(self):
        self.restaurant()
        table = self.add_table("T7")
        number = self.dine_in_minimal(table).data["number"]
        res = APIClient().get(f"{API}public/orders/{number}")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["status"], res.data["ticket_number"], res.data["table_name"], res.data["order_type"]), ("new", 1, "T7", "dine_in"))
        self.assertTrue(res.data["restaurant"])
        self.assertEqual(res.data["prep_time_minutes"], 0)

    def test_the_status_follows_the_owner_and_other_orders_still_need_the_phone(self):
        self.restaurant(prep_time_minutes=25)
        number = self.place(order_type="pickup").data["number"]
        self.assertEqual(APIClient().get(f"{API}public/orders/{number}").status_code, 404)
        res = APIClient().get(f"{API}public/orders/{number}", {"phone": "+974 5555 1234"})
        self.assertEqual((res.status_code, res.data["prep_time_minutes"]), (200, 25))
        order = Order.objects.get()
        self.person.client.patch(f"{API}workspaces/{self.person.ws}/orders/{order.id}", {"status": "confirmed"}, format="json")
        self.assertEqual(APIClient().get(f"{API}public/orders/{number}", {"phone": "5555 1234"}).data["status"], "confirmed")

    def test_a_delivery_order_without_a_phone_cannot_be_looked_up(self):
        self.restaurant()
        order = Order.objects.create(workspace_id=self.person.ws, card_id=self.card["id"], number="B-ZZZZZZ", customer_name="X", customer_phone="", currency="QAR")
        self.assertEqual(APIClient().get(f"{API}public/orders/{order.number}").status_code, 404)

    def test_polling_is_not_throttled_like_an_order(self):
        self.restaurant()
        number = self.dine_in_minimal(self.add_table()).data["number"]
        with override_settings(ILAF_THROTTLE_RATES=dict(BIG_RATES, public_lead="1/min", public_venue="100/min")):
            for _ in range(5):
                self.assertEqual(APIClient().get(f"{API}public/orders/{number}").status_code, 200)


class TableRequestTests(VenueCase):
    def setUp(self):
        super().setUp()
        self.restaurant(call_waiter_enabled=True)
        self.table = self.add_table("T3")
        self.req_url = f"{self.public}/tables/{self.table['code']}/requests"

    def ask(self, kind="call_waiter", **extra):
        return APIClient().post(self.req_url, {"kind": kind, **extra}, format="json")

    def test_ask_for_the_waiter_and_the_bill(self):
        self.assertEqual(self.ask().status_code, 201)
        self.assertEqual(self.ask("bill").status_code, 201)
        rows = TableRequest.objects.order_by("kind")
        self.assertEqual([(r.kind, r.status, r.table_name) for r in rows], [("bill", "open", "T3"), ("call_waiter", "open", "T3")])

    def test_one_open_request_per_table_and_kind(self):
        self.assertEqual(self.ask().status_code, 201)
        again = self.ask()
        self.assertEqual(again.status_code, 200)
        self.assertEqual(TableRequest.objects.count(), 1)
        row = TableRequest.objects.get()
        self.person.client.patch(f"{API}cards/{self.card['id']}/table-requests/{row.id}", {"status": "done"}, format="json")
        self.assertEqual(self.ask().status_code, 201)  # after it was handled the diner can ask again
        self.assertEqual(TableRequest.objects.count(), 2)

    def test_rules(self):
        self.assertEqual(self.ask("dance").status_code, 400)
        self.assertEqual(APIClient().post(f"{self.public}/tables/zzzzzzzz/requests", {"kind": "bill"}, format="json").status_code, 404)
        self.ask(website_url="http://spam.example")
        self.assertEqual(TableRequest.objects.count(), 0)
        self.restaurant(call_waiter_enabled=False)
        res = self.ask()
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "feature_off"))
        self.person.client.patch(f"{self.tables_url}/{self.table['id']}", {"active": False}, format="json")
        self.restaurant(call_waiter_enabled=True)
        self.assertEqual(self.ask().status_code, 404)

    def test_request_holds_no_personal_data(self):
        self.ask()
        fields = {f.name for f in TableRequest._meta.get_fields()}
        self.assertFalse(fields & {"name", "phone", "email", "ip", "customer_name", "note"})

    def test_the_owner_lists_and_marks_done(self):
        self.ask()
        listing = self.person.client.get(f"{API}cards/{self.card['id']}/table-requests")
        self.assertEqual([(r["table_name"], r["kind"]) for r in listing.data], [("T3", "call_waiter")])
        url = f"{API}cards/{self.card['id']}/table-requests/{listing.data[0]['id']}"
        self.assertEqual(self.person.client.patch(url, {"status": "open"}, format="json").status_code, 400)
        done = self.person.client.patch(url, {"status": "done"}, format="json")
        self.assertEqual((done.status_code, done.data["status"]), (200, "done"))
        self.assertIsNotNone(TableRequest.objects.get().handled_at)
        self.assertEqual(self.person.client.get(f"{API}cards/{self.card['id']}/table-requests").data, [])
        stranger = self.signup("stranger@example.com", "Stranger")
        self.assertIn(stranger.client.patch(url, {"status": "done"}, format="json").status_code, (403, 404))

    def test_the_request_endpoint_is_throttled(self):
        with override_settings(ILAF_THROTTLE_RATES=dict(BIG_RATES, public_venue="2/min")):
            codes = [self.ask().status_code for _ in range(4)]
        self.assertEqual(codes[-1], 429)


class KitchenTests(VenueCase):
    def test_today_only_and_kitchen_seen(self):
        self.restaurant()
        old = self.place(order_type="pickup").data["number"]
        Order.objects.filter(number=old).update(created_at=timezone.now() - timedelta(days=2))
        fresh = self.place(order_type="pickup").data["number"]
        url = f"{API}cards/{self.card['id']}/kitchen"
        res = self.person.client.get(url)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual([o["number"] for o in res.data["orders"]], [fresh])
        self.assertEqual(res.data["orders"][0]["order_type"], "pickup")
        self.assertIsNotNone(StoreSettings.objects.get().kitchen_seen_at)

    def test_kitchen_needs_restaurant_mode(self):
        res = self.person.client.get(f"{API}cards/{self.card['id']}/kitchen")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (409, "not_restaurant"))

    def test_cancel_with_a_reason_uses_the_orders_endpoint(self):
        self.restaurant()
        self.place(order_type="pickup")
        order = Order.objects.get()
        res = self.person.client.patch(f"{API}workspaces/{self.person.ws}/orders/{order.id}", {"status": "cancelled", "note": "Cancelled: out of stock"}, format="json")
        self.assertEqual((res.status_code, res.data["status"]), (200, "cancelled"))


class MailTests(VenueCase):
    def test_owner_mail_has_ticket_and_table_and_no_empty_lines(self):
        self.restaurant()
        table = self.add_table("T9")
        self.dine_in_minimal(table)
        order = Order.objects.get()
        mail.outbox.clear()
        self.assertEqual(notify_new_order(order.pk), 1)
        body = mail.outbox[0].body
        self.assertIn("#1", body)
        self.assertIn("T9", body)
        self.assertNotIn("Phone:", body)
        self.assertNotIn("Buyer:", body)

    def test_an_open_kitchen_board_pauses_dine_in_mail_only(self):
        self.restaurant()
        table = self.add_table()
        self.dine_in_minimal(table)
        dine = Order.objects.get()
        self.person.client.get(f"{API}cards/{self.card['id']}/kitchen")
        self.assertEqual(notify_new_order(dine.pk), 0)
        self.place(order_type="pickup")
        pickup = Order.objects.exclude(pk=dine.pk).get()
        self.assertEqual(notify_new_order(pickup.pk), 1)
        StoreSettings.objects.update(kitchen_seen_at=timezone.now() - timedelta(minutes=11))
        self.assertEqual(notify_new_order(dine.pk), 1)

    def test_buyer_receipt_still_goes_when_an_email_is_given(self):
        self.restaurant()
        table = self.add_table()
        mail.outbox.clear()
        self.dine_in_minimal(table, email="vera@example.com")
        self.assertTrue(any("vera@example.com" in m.to for m in mail.outbox))


class ProductTagTests(VenueCase):
    def test_tags_are_saved_and_public(self):
        url = f"{API}cards/{self.card['id']}/products/{self.coffee['id']}"
        res = self.person.client.patch(url, {"tags": ["vegan", "spicy", "chef_special"]}, format="json")
        self.assertEqual((res.status_code, res.data["tags"]), (200, ["vegan", "spicy", "chef_special"]))
        public = APIClient().get(f"{self.public}/products").data["products"]
        self.assertEqual(next(p for p in public if p["id"] == self.coffee["id"])["tags"], ["vegan", "spicy", "chef_special"])
        self.assertEqual(next(p for p in public if p["id"] == self.tea["id"])["tags"], [])

    def test_bad_tags_are_refused(self):
        url = f"{API}cards/{self.card['id']}/products/{self.coffee['id']}"
        for bad in (["spicy", "bogus"], "vegan", [1], list(venue.TAGS[:7]), ["VEGAN"]):
            self.assertEqual(self.person.client.patch(url, {"tags": bad}, format="json").status_code, 400, bad)
        self.assertEqual(self.person.client.patch(url, {"tags": []}, format="json").status_code, 200)
        self.assertEqual(self.person.client.post(f"{API}cards/{self.card['id']}/products", {"title": "Soup", "tags": ["halal"]}, format="json").data["tags"], ["halal"])

    def test_the_sold_out_toggle_is_the_stock(self):
        url = f"{API}cards/{self.card['id']}/products/{self.coffee['id']}"
        self.person.client.patch(url, {"stock": 0}, format="json")
        public = APIClient().get(f"{self.public}/products").data["products"]
        self.assertTrue(next(p for p in public if p["id"] == self.coffee["id"])["sold_out"])
        self.assertEqual(self.place(items=[{"product_id": self.coffee["id"], "qty": 1}]).status_code, 400)
        self.person.client.patch(url, {"stock": None}, format="json")
        self.assertEqual(self.place(items=[{"product_id": self.coffee["id"], "qty": 1}]).status_code, 201)


def uuid_of(table):
    import uuid

    return uuid.UUID(table["id"])
