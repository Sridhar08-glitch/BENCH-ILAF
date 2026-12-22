"""The people network, part 5: staff moderation (permissions, reports, listings, bans, audit), the feature switch in the staff area,
the data export and erasure, and the Arabic of the error messages."""
import io
import json
import zipfile
from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from network.models import Block, CardListing, Connection, Message, NetworkEvent, Report
from privacy import exporter, services as privacy
from staff import perms_map
from staff.models import FeatureFlag, StaffAuditEvent
from staff.views import AUDIT_ACTIONS, category_of

from .base import API
from .bo_base import STAFF, BackOfficeCase
from .network_base import NetworkHelpers


def others_in_discover(client):
    """How many other people Discover shows this person (their own card, marked is_you, is not counted)."""
    return len([r for r in client.get(API + "discover", {"page_size": 100}).data["results"] if not r["is_you"]])


class StaffNetworkCase(NetworkHelpers, BackOfficeCase):
    def setUp(self):
        super().setUp()
        self.switch("everyone")
        self.a = self.person("a@x.test", "Alice Adams")
        self.b = self.person("b@x.test", "Bilal Bakr")
        self.list_card(self.a)
        self.list_card(self.b)

    def make_report(self, reporter=None, reason="harassment"):
        """A reported message: a befriends b, b writes 12 messages, a reports the last."""
        conv = self.befriend(self.a, self.b)["conversation_id"]
        last = None
        for i in range(12):
            last = self.say(self.b, conv, f"line {i}").data["id"]
        res = self.a.client.post(API + "network/reports", {"kind": "message", "message_id": last, "reason": reason, "note": "rude"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data["id"], conv

    def actions(self):
        return list(StaffAuditEvent.objects.filter(action__startswith="network.").order_by("created_at").values_list("action", flat=True))


class PermissionTests(StaffNetworkCase):
    PATHS = [
        ("get", "network/reports"), ("get", "network/listings"), ("get", "network/stats"),
        ("post", "network/reports/1/dismiss"), ("post", "network/reports/1/action"),
        ("patch", "network/listings/00000000-0000-4000-8000-000000000000"),
    ]

    def call(self, client, verb, path):
        return getattr(client, verb)(self.url(path), {"state": "hidden", "action": "none"}, format="json") if verb != "get" else client.get(self.url(path))

    def test_the_permission_key_exists_for_admin_and_support(self):
        self.assertEqual(perms_map.PERMISSIONS["network"][2], ("admin", "support"))
        self.assertEqual(perms_map.roles_for("network"), ("admin", "support"))
        row = next(p for p in perms_map.matrix()["permissions"] if p["key"] == "network")
        self.assertEqual(row["roles"], ["admin", "support"])
        self.assertEqual(self.admin.client.get(self.url("permissions")).data, perms_map.matrix())

    def test_a_customer_gets_404_on_every_staff_network_endpoint(self):
        for verb, path in self.PATHS:
            self.assertEqual(self.call(self.a.client, verb, path).status_code, 404, path)
        self.assertEqual(self.a.client.post(self.url(f"network/users/{self.b.uid}/ban"), {}, format="json").status_code, 404)

    def test_read_only_staff_cannot_use_them_and_admin_and_support_can(self):
        for verb, path in self.PATHS[:3]:
            self.assertEqual(self.call(self.ro.client, verb, path).status_code, 403, path)
            self.assertEqual(self.call(self.admin.client, verb, path).status_code, 200, path)
            self.assertEqual(self.call(self.support.client, verb, path).status_code, 200, path)
        self.assertEqual(self.ro.client.post(self.url(f"network/users/{self.b.uid}/ban"), {}, format="json").status_code, 403)
        self.assertFalse(User.objects.get(pk=self.b.uid).network_banned)

    def test_the_second_step_is_needed(self):
        bare = self.make_staff("late@ilaf.test", "support", verified=False)
        res = bare.client.get(self.url("network/reports"))
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "staff_verification_required"))

    def test_staff_can_use_the_endpoints_while_the_switch_is_off(self):
        self.switch("off")
        self.assertEqual(self.admin.client.get(self.url("network/stats")).status_code, 200)
        self.assertEqual(self.a.client.get(API + "discover").status_code, 404)


class SwitchTests(StaffNetworkCase):
    def test_the_staff_flag_list_shows_the_switch_off_until_staff_change_it(self):
        FeatureFlag.objects.all().delete()
        from staff import flags

        flags.clear_cache()
        rows = {f["key"]: f for f in self.admin.client.get(self.url("flags")).data["flags"]}
        self.assertEqual((rows["network"]["state"], rows["directory"]["state"]), ("off", "everyone"))
        self.assertEqual(self.a.client.get(API + "discover").status_code, 404)
        res = self.admin.client.patch(self.url("flags/network"), {"state": "everyone"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(self.a.client.get(API + "discover").status_code, 200)
        self.admin.client.patch(self.url("flags/network"), {"state": "off"}, format="json")
        self.assertEqual(self.a.client.get(API + "discover").status_code, 404)

    def test_selected_companies_get_it_and_other_people_do_not(self):
        self.switch("off")
        FeatureFlag.objects.filter(key="network").update(state="selected", company_ids=[str(self.ws)])
        from staff import flags

        flags.clear_cache()
        self.assertEqual(self.a.client.get(API + "discover").status_code, 404)
        self.assertEqual(self.owner.client.get(API + "discover").status_code, 200)
        self.assertIs(self.owner.client.get(API + "flags", {"workspace": self.ws}).data["flags"]["network"], True)


class ReportTests(StaffNetworkCase):
    def test_a_report_shows_the_message_and_ten_before_it_and_nothing_else(self):
        report_id, conv = self.make_report()
        self.say(self.a, conv, "a later private line")
        res = self.support.client.get(self.url("network/reports"))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["count"], 1)
        row = res.data["results"][0]
        self.assertEqual((row["id"], row["kind"], row["reason"], row["note"], row["status"]), (report_id, "message", "harassment", "rude", "open"))
        self.assertEqual([m["body"] for m in row["messages"]], [f"line {i}" for i in range(1, 12)])
        self.assertTrue(row["messages"][-1]["reported"])
        self.assertNotIn("a later private line", json.dumps(row))
        self.assertEqual((row["reporter"]["email"], row["target"]["email"]), ("a@x.test", "b@x.test"))
        self.assertEqual(row["card"]["id"], self.b.card)
        self.assertEqual(self.support.client.get(self.url("network/reports"), {"status": "dismissed"}).data["count"], 0)

    def test_the_reported_text_stays_even_if_the_sender_removes_it(self):
        self.make_report()
        last = Message.objects.order_by("id").last()
        self.b.client.delete(f"{API}network/messages/{last.pk}")
        row = self.admin.client.get(self.url("network/reports")).data["results"][0]
        self.assertEqual(row["messages"][-1]["body"], "line 11")

    def test_dismiss(self):
        report_id, _ = self.make_report()
        res = self.support.client.post(self.url(f"network/reports/{report_id}/dismiss"), {"note": "not rude"}, format="json")
        self.assertEqual((res.status_code, res.data["status"], res.data["handled_by"]["email"]), (200, "dismissed", "support@ilaf.test"))
        self.assertEqual(self.actions().count("network.report_handled"), 1)
        event = StaffAuditEvent.objects.get(action="network.report_handled")
        self.assertEqual((event.target_type, event.target_id, event.details), ("report", str(report_id), {"action": "dismiss", "note": "not rude"}))
        again = self.support.client.post(self.url(f"network/reports/{report_id}/dismiss"), {}, format="json")
        self.assertEqual((again.status_code, again.data["error"]["code"]), (409, "not_open"))
        self.assertEqual(self.support.client.post(self.url("network/reports/99999/dismiss"), {}, format="json").status_code, 404)
        self.assertEqual(self.support.client.get(self.url("network/reports")).data["count"], 0)

    def test_action_hide_listing(self):
        report_id, _ = self.make_report()
        res = self.admin.client.post(self.url(f"network/reports/{report_id}/action"), {"action": "hide_listing", "note": "fake claims"}, format="json")
        self.assertEqual((res.status_code, res.data["status"], res.data["handled_action"]), (200, "actioned", "hide_listing"))
        listing = CardListing.objects.get(card_id=self.b.card)
        self.assertEqual((listing.state, listing.hidden_note, listing.hidden_by.email), ("hidden", "fake claims", "admin@ilaf.test"))
        self.assertEqual(self.actions(), ["network.listing_hidden", "network.report_handled"])
        self.assertEqual(others_in_discover(self.a.client), 0)
        res = self.b.client.put(f"{API}cards/{self.b.card}/listing", {"listed": True, "industry": "legal"}, format="json")
        self.assertEqual((res.status_code, res.data["error"]["data"]["reason"]), (403, "hidden_by_staff"))
        self.assertEqual(self.b.client.get(f"{API}cards/{self.b.card}/listing").data["state"], "hidden")

    def test_action_ban_user(self):
        report_id, _ = self.make_report()
        res = self.admin.client.post(self.url(f"network/reports/{report_id}/action"), {"action": "ban_user", "note": "abuse"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(User.objects.get(pk=self.b.uid).network_banned)
        self.assertFalse(CardListing.objects.get(card_id=self.b.card).listed)
        self.assertEqual(self.actions(), ["network.user_banned", "network.report_handled"])
        banned = self.b.client.get(API + "discover")
        self.assertEqual((banned.status_code, banned.data["error"]["code"]), (403, "network_banned"))

    def test_action_none_and_bad_actions(self):
        report_id, _ = self.make_report()
        bad = self.admin.client.post(self.url(f"network/reports/{report_id}/action"), {"action": "delete_everything"}, format="json")
        self.assertEqual(bad.status_code, 400)
        res = self.admin.client.post(self.url(f"network/reports/{report_id}/action"), {"action": "none"}, format="json")
        self.assertEqual((res.status_code, res.data["status"]), (200, "actioned"))
        self.assertFalse(User.objects.get(pk=self.b.uid).network_banned)
        # a profile report with no card cannot hide anything
        other = self.a.client.post(API + "network/reports", {"kind": "profile", "user_id": self.b.uid, "reason": "fake"}, format="json").data["id"]
        res = self.admin.client.post(self.url(f"network/reports/{other}/action"), {"action": "hide_listing"}, format="json")
        self.assertEqual(res.status_code, 400)
        long = self.admin.client.post(self.url(f"network/reports/{other}/action"), {"action": "none", "note": "x" * 501}, format="json")
        self.assertEqual(long.status_code, 400)

    def test_reports_are_paged_oldest_open_first(self):
        for i in range(3):
            Report.objects.create(reporter=self.a.user_obj, kind="profile", target_user=self.b.user_obj, reason="spam", note=f"n{i}")
        res = self.admin.client.get(self.url("network/reports"), {"page_size": 2})
        self.assertEqual((res.data["count"], res.data["pages"], [r["note"] for r in res.data["results"]]), (3, 2, ["n0", "n1"]))


class ListingAndBanTests(StaffNetworkCase):
    def test_listings_can_be_filtered_and_searched(self):
        CardListing.objects.filter(card_id=self.b.card).update(state="hidden")
        everything = self.support.client.get(self.url("network/listings")).data
        self.assertEqual(everything["count"], 2)
        self.assertEqual(self.support.client.get(self.url("network/listings"), {"state": "hidden"}).data["results"][0]["card_id"], self.b.card)
        found = self.support.client.get(self.url("network/listings"), {"q": "alice"}).data["results"]
        self.assertEqual([r["card_id"] for r in found], [self.a.card])
        by_mail = self.support.client.get(self.url("network/listings"), {"q": "b@x.test"}).data["results"]
        self.assertEqual([r["card_id"] for r in by_mail], [self.b.card])
        row = found[0]
        self.assertEqual((row["listed"], row["industry"], row["owner"]["email"]), (True, "technology", "a@x.test"))

    def test_hide_and_restore_a_listing(self):
        res = self.support.client.patch(self.url(f"network/listings/{self.a.card}"), {"state": "hidden", "note": "check"}, format="json")
        self.assertEqual((res.status_code, res.data["state"]), (200, "hidden"))
        self.assertEqual(others_in_discover(self.b.client), 0)
        res = self.support.client.patch(self.url(f"network/listings/{self.a.card}"), {"state": "ok"}, format="json")
        self.assertEqual(res.data["state"], "ok")
        self.assertEqual(others_in_discover(self.b.client), 1)
        self.assertEqual(self.actions(), ["network.listing_hidden", "network.listing_restored"])
        self.assertEqual(self.support.client.patch(self.url(f"network/listings/{self.a.card}"), {"state": "gone"}, format="json").status_code, 400)
        self.assertEqual(self.support.client.patch(self.url("network/listings/00000000-0000-4000-8000-000000000000"), {"state": "ok"}, format="json").status_code, 404)

    def test_ban_and_unban(self):
        url = self.url(f"network/users/{self.a.uid}")
        res = self.support.client.post(url + "/ban", {"note": "spam"}, format="json")
        self.assertEqual((res.status_code, res.data["network_banned"]), (200, True))
        self.assertEqual(self.a.client.get(API + "network/settings").status_code, 403)
        self.assertFalse(CardListing.objects.get(card_id=self.a.card).listed)
        self.assertEqual(others_in_discover(self.b.client), 0)
        res = self.support.client.post(url + "/unban", {}, format="json")
        self.assertEqual(res.data["network_banned"], False)
        self.assertEqual(self.a.client.get(API + "network/settings").status_code, 200)
        self.assertFalse(CardListing.objects.get(card_id=self.a.card).listed)  # the person lists again on purpose
        self.assertEqual(self.actions(), ["network.user_banned", "network.user_unbanned"])
        ghost = "00000000-0000-4000-8000-000000000000"
        self.assertEqual(self.support.client.post(self.url(f"network/users/{ghost}/ban"), {}, format="json").status_code, 404)

    def test_a_banned_person_who_asked_before_cannot_be_asked_or_found(self):
        cid = self.connect(self.a, self.b).data["id"]
        self.support.client.post(self.url(f"network/users/{self.b.uid}/ban"), {}, format="json")
        c = self.person("c@x.test")
        self.assertEqual(self.connect(c, self.b).status_code, 404)
        self.assertEqual(self.a.client.post(f"{API}network/connections/{cid}/cancel").status_code, 200)

    def test_stats(self):
        self.befriend(self.a, self.b)
        res = self.admin.client.get(self.url("network/stats")).data
        self.assertEqual((res["listings"]["listed"], res["connections"]["accepted"], res["open_reports"], res["banned_users"]), (2, 1, 0, 0))

    def test_every_staff_write_is_in_the_audit_log_with_a_label_and_a_category(self):
        report_id, _ = self.make_report()
        self.admin.client.post(self.url(f"network/reports/{report_id}/action"), {"action": "hide_listing"}, format="json")
        self.admin.client.post(self.url(f"network/users/{self.b.uid}/ban"), {}, format="json")
        self.admin.client.post(self.url(f"network/users/{self.b.uid}/unban"), {}, format="json")
        self.admin.client.patch(self.url(f"network/listings/{self.b.card}"), {"state": "ok"}, format="json")
        seen = set(self.actions())
        self.assertEqual(seen, {"network.listing_hidden", "network.listing_restored", "network.user_banned", "network.user_unbanned", "network.report_handled"})
        for action in seen:
            self.assertIn(action, AUDIT_ACTIONS)
            self.assertEqual(category_of(action), "network")
        listed = self.admin.client.get(self.url("audit"), {"page_size": 50}).data["results"]
        self.assertIn("network.user_banned", {e["action"] for e in listed})
        self.assertFalse(StaffAuditEvent.objects.filter(action="staff.unlabelled_write").exists())


class PrivacyTests(StaffNetworkCase):
    def zip_json(self, user, name):
        handle = exporter.build_user_export(user)
        with zipfile.ZipFile(io.BytesIO(handle.read())) as z:
            self.assertIn("network.json", z.namelist())
            self.assertIn("network.json", z.read("README.txt").decode())
            return json.loads(z.read(name))

    def test_the_export_holds_the_persons_listing_connections_messages_and_blocks(self):
        conv = self.befriend(self.a, self.b)["conversation_id"]
        self.say(self.a, conv, "from me")
        self.say(self.b, conv, "to me")
        c = self.person("c@x.test")
        self.a.client.post(API + "network/blocks", {"user_id": c.uid}, format="json")
        data = self.zip_json(self.a.user_obj, "network.json")
        self.assertEqual([row["card_id"] for row in data["listings"]], [self.a.card])
        self.assertEqual(data["listings"][0]["industry"], "technology")
        self.assertEqual(len(data["connections"]), 1)
        self.assertEqual({(m["body"], m["direction"]) for m in data["messages"]}, {("from me", "sent"), ("to me", "received")})
        self.assertEqual([b["blocked_id"] for b in data["blocks"]], [c.uid])
        self.assertEqual(data["settings"], {"network_messages": "connections", "network_requests": "everyone"})
        # somebody else's export holds none of it
        other = self.zip_json(c.user_obj, "network.json")
        self.assertEqual((other["listings"], other["messages"], other["blocks"]), ([], [], []))

    def test_erasing_a_person_removes_their_messages_connections_listing_and_events_and_keeps_reports_anonymous(self):
        report_id, conv = self.make_report()
        self.b.client.post(API + "network/blocks", {"user_id": self.a.uid}, format="json")
        other = self.person("c@x.test", "Cleo")
        self.list_card(other)
        self.a.client.post(API + "network/reports", {"kind": "profile", "user_id": other.uid, "reason": "fake"}, format="json")
        privacy.purge_user(self.a.user_obj)
        self.assertFalse(Message.objects.filter(sender_id=self.a.user_obj.pk).exclude(body="").exists())
        self.assertFalse(Connection.objects.filter(requester_id=self.a.user_obj.pk).exists())
        self.assertFalse(CardListing.objects.filter(card_id=self.a.card).exists())
        self.assertFalse(NetworkEvent.objects.filter(user_id=self.a.user_obj.pk).exists())
        self.assertFalse(Block.objects.filter(blocked_id=self.a.user_obj.pk).exists())
        self.assertEqual(self.b.client.get(API + "network/conversations").data["results"], [])
        kept = Report.objects.get(pk=report_id)
        self.assertEqual((kept.reporter, kept.note), (None, ""))
        self.assertEqual([m["body"] for m in kept.snapshot][-1], "line 11")  # the evidence about the other person stays
        self.assertEqual(Report.objects.filter(reporter=None).count(), 2)
        self.assertEqual(others_in_discover(self.b.client), 1)  # only Cleo is left to find

    def test_erasing_a_company_removes_the_listings_of_its_cards_and_the_setting(self):
        from workspaces.models import Workspace

        owner = self.signup("boss@corp.test", "Boss")
        ws = self.company(owner, "Corp Ltd")
        owner.client.patch(f"{API}workspaces/{ws}", {"network_discover": True}, format="json")
        member = self.invite(owner, ws, "eve@corp.test", full_name="Eve")
        eve = self.join(member, full_name="Eve")
        eve.client.post(f"{API}cards/{member['card_id']}/publish")
        eve.client.put(f"{API}cards/{member['card_id']}/listing", {"listed": True, "industry": "legal"}, format="json")
        self.assertTrue(CardListing.objects.filter(card_id=member["card_id"]).exists())
        privacy.purge_workspace(Workspace.objects.get(pk=ws))
        self.assertFalse(CardListing.objects.filter(card__workspace_id=ws).exists())
        self.assertFalse(Workspace.objects.get(pk=ws).network_discover)
        self.assertFalse(CardListing.objects.filter(card_id=member["card_id"]).exists())

    def test_old_events_are_removed_by_the_daily_back_office_clean_up(self):
        from staff import ops_services

        old = NetworkEvent.objects.create(user=self.a.user_obj, type="request", payload={})
        NetworkEvent.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=4))
        keep = NetworkEvent.objects.create(user=self.a.user_obj, type="request", payload={})
        ops_services.prune_back_office()
        self.assertEqual(list(NetworkEvent.objects.filter(pk__in=[old.pk, keep.pk]).values_list("pk", flat=True)), [keep.pk])


class ArabicTests(StaffNetworkCase):
    def test_new_errors_come_in_arabic(self):
        ar = {"HTTP_X_LANGUAGE": "ar"}
        self.b.user_obj.network_banned = True
        self.b.user_obj.save()
        res = self.b.client.get(API + "discover", **ar)
        self.assertEqual(res.data["error"]["code"], "network_banned")
        self.assertEqual(res.data["error"]["message"], "لا يمكنك استخدام الشبكة الآن.")
        res = self.a.client.put(f"{API}cards/{self.a.card}/listing", {"listed": True, "industry": "pirates"}, format="json", **ar)
        self.assertEqual(res.data["error"]["fields"]["industry"], ["اختر مجالًا من القائمة."])
        Card = __import__("cards.models", fromlist=["Card"]).Card
        Card.objects.filter(pk=self.a.card).update(status="suspended")
        res = self.a.client.put(f"{API}cards/{self.a.card}/listing", {"listed": True, "industry": "legal"}, format="json", **ar)
        self.assertEqual((res.data["error"]["code"], res.data["error"]["message"]), ("network_not_allowed", "هذا غير ممكن الآن."))

    def test_every_message_of_the_network_has_an_arabic_text(self):
        from ilaf.error_codes import ERROR_MESSAGES
        from ilaf.i18n import translate_message

        codes = {"network_banned", "network_not_allowed"}
        missing = [m for code, m in ERROR_MESSAGES if code in codes and translate_message("ar", m) == m]
        self.assertEqual(missing, [])
        res = APIClient().get(API + "discover", HTTP_X_LANGUAGE="ar")
        self.assertEqual(res.status_code, 401)
