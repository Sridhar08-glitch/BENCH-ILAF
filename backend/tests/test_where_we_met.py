"""Where we met: place, position and time on a contact saved by hand; duplicate look-up; privacy of the position."""
import json
from datetime import timedelta

from django.utils import timezone

from leads import webhooks
from leads.met import phone_key
from leads.models import Lead

from .base import API, body
from .test_lead_workflow import LeadWorkflowCase


class MetBase(LeadWorkflowCase):
    def save(self, client, **extra):
        data = {"name": "Mona Haddad", "source": "scanned_card", **extra}
        return client.post(self.url("leads"), data, format="json")


class MetFieldTests(MetBase):
    def test_place_position_and_time_are_saved_and_returned(self):
        met = (timezone.now() - timedelta(hours=2)).replace(microsecond=0)
        res = self.save(self.owner.client, met_place="Doha Expo, hall 3", met_lat="25.2854", met_lng=51.531, met_at=met.isoformat())
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["source"], "scanned_card")
        self.assertEqual(res.data["met_place"], "Doha Expo, hall 3")
        self.assertAlmostEqual(res.data["met_lat"], 25.2854, places=4)
        self.assertAlmostEqual(res.data["met_lng"], 51.531, places=4)
        self.assertTrue(res.data["met_at"].startswith(met.strftime("%Y-%m-%dT%H:%M")))

    def test_met_at_defaults_to_the_time_it_was_saved(self):
        res = self.save(self.owner.client)
        lead = Lead.objects.get(pk=res.data["id"])
        self.assertIsNone(lead.met_at)
        self.assertEqual(res.data["met_at"][:16], lead.created_at.strftime("%Y-%m-%dT%H:%M"))
        self.assertEqual(res.data["met_place"], "")
        self.assertIsNone(res.data["met_lat"])

    def test_coordinates_must_be_in_range_and_come_in_pairs(self):
        for extra in (
            {"met_lat": 91, "met_lng": 10}, {"met_lat": -90.5, "met_lng": 10}, {"met_lat": 10, "met_lng": 181},
            {"met_lat": 10, "met_lng": -180.1}, {"met_lat": 10}, {"met_lng": 10}, {"met_lat": "north", "met_lng": 1},
            {"met_lat": True, "met_lng": 1},
        ):
            res = self.save(self.owner.client, **extra)
            self.assertEqual(res.status_code, 400, (extra, res.content))
        edge = self.save(self.owner.client, met_lat=-90, met_lng=180)
        self.assertEqual(edge.status_code, 201, edge.content)
        self.assertEqual(Lead.objects.filter(met_lat__isnull=False).count(), 1)

    def test_place_and_time_are_checked(self):
        self.assertEqual(self.save(self.owner.client, met_place="x" * 121).status_code, 400)
        self.assertEqual(self.save(self.owner.client, met_place=5).status_code, 400)
        self.assertEqual(self.save(self.owner.client, met_at="yesterday").status_code, 400)
        future = (timezone.now() + timedelta(days=3)).isoformat()
        self.assertEqual(self.save(self.owner.client, met_at=future).status_code, 400)

    def test_scanned_card_and_event_are_the_only_hand_made_sources(self):
        self.assertEqual(self.save(self.owner.client, source="event", met_place="Hall").status_code, 201)
        self.assertEqual(self.save(self.owner.client, source="exchange").status_code, 400)

    def test_a_retried_save_does_not_add_a_second_contact(self):
        a = self.save(self.owner.client, client_ref="r1", met_place="Hall")
        b = self.save(self.owner.client, client_ref="r1", met_place="Hall")
        self.assertEqual((a.status_code, b.status_code), (201, 200))
        self.assertEqual(Lead.objects.filter(client_ref="r1").count(), 1)


class MetPrivacyTests(MetBase):
    def test_position_is_seen_only_by_people_who_can_see_the_contact(self):
        # an employee's own contact is hidden from the owner and the admin; so is its position
        mine = self.save(self.eve.client, met_place="Souq", met_lat=25.3, met_lng=51.5, card_id=self.eve.card_id)
        self.assertEqual(mine.status_code, 201, mine.content)
        lead_id = mine.data["id"]
        self.assertEqual(self.eve.client.get(f"{API}leads/{lead_id}").data["met_lat"], 25.3)
        self.assertEqual(self.owner.client.get(f"{API}leads/{lead_id}").status_code, 404)
        self.assertEqual(self.admin.client.get(f"{API}leads/{lead_id}").status_code, 404)
        self.assertNotIn("Souq", body(self.owner.client.get(self.url("leads.csv"))).decode("utf-8-sig"))
        self.assertNotIn("Souq", json.dumps(self.sam.client.get(self.url("leads")).data, default=str))

    def test_workspace_isolation(self):
        res = self.save(self.owner.client, met_place="Pearl", met_lat=25.37, met_lng=51.55)
        other = self.signup("outsider@example.com", "Olive Outsider")
        self.assertEqual(other.client.get(f"{API}leads/{res.data['id']}").status_code, 404)
        self.assertEqual(other.client.get(self.url("leads")).status_code, 404)
        self.assertEqual(other.client.get(self.url("leads/duplicates"), {"email": "a@b.co"}).status_code, 404)

    def test_webhook_payload_never_carries_the_position(self):
        res = self.save(self.owner.client, met_place="Pearl", met_lat=25.37, met_lng=51.55)
        lead = Lead.objects.get(pk=res.data["id"])
        payload = webhooks.lead_payload(lead)
        text = json.dumps(payload)
        self.assertEqual(payload["source"], "scanned_card")
        for word in ("met_lat", "met_lng", "met_place", "25.37", "51.55", "Pearl"):
            self.assertNotIn(word, text)

    def test_csv_has_the_where_we_met_columns(self):
        self.save(self.owner.client, met_place="Pearl, =cmd", met_lat=25.37, met_lng=51.55)
        text = body(self.owner.client.get(self.url("leads.csv"))).decode("utf-8-sig")
        header = text.splitlines()[0]
        for col in ("met_place", "met_lat", "met_lng", "met_at"):
            self.assertIn(col, header)
        self.assertIn("25.370000", text)
        self.assertIn("Pearl", text)

    def test_met_filter_lists_only_contacts_with_a_place(self):
        self.save(self.owner.client, name="With Place", met_place="Hall 2")
        self.save(self.owner.client, name="With Point", met_lat=1, met_lng=2)
        self.save(self.owner.client, name="Nowhere")
        names = {l["name"] for l in self.owner.client.get(self.url("leads"), {"met": "1"}).data["results"]}
        self.assertEqual(names, {"With Place", "With Point"})


class DuplicateTests(MetBase):
    def test_phone_key_uses_the_last_eight_digits(self):
        self.assertEqual(phone_key("+974 5555 1234"), "55551234")
        self.assertEqual(phone_key("00974-5555-1234"), "55551234")
        self.assertEqual(phone_key("123"), "")
        self.assertEqual(phone_key(""), "")

    def test_same_email_or_same_phone_is_found(self):
        self.save(self.owner.client, name="Has Email", email="Mona@Example.com")
        self.save(self.owner.client, name="Has Phone", phone="+974 5555 1234")
        self.save(self.owner.client, name="Other", email="other@example.com", phone="+974 6666 0000")
        url = self.url("leads/duplicates")
        by_email = self.owner.client.get(url, {"email": "mona@example.com"})
        self.assertEqual([m["name"] for m in by_email.data["matches"]], ["Has Email"])
        by_phone = self.owner.client.get(url, {"phone": "0097455551234"})
        self.assertEqual([m["name"] for m in by_phone.data["matches"]], ["Has Phone"])
        none = self.owner.client.get(url, {"email": "nobody@example.com", "phone": "+44 20 7946 0000"})
        self.assertEqual(none.data["matches"], [])

    def test_nothing_to_look_up_is_refused_and_employees_see_only_their_own(self):
        url = self.url("leads/duplicates")
        self.assertEqual(self.owner.client.get(url).status_code, 400)
        self.assertEqual(self.owner.client.get(url, {"phone": "12"}).status_code, 400)
        self.save(self.eve.client, name="Eve Contact", email="shared@example.com", card_id=self.eve.card_id)
        self.assertEqual(self.owner.client.get(url, {"email": "shared@example.com"}).data["matches"], [])
        self.assertEqual(len(self.eve.client.get(url, {"email": "shared@example.com"}).data["matches"]), 1)
