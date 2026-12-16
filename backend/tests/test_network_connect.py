"""The people network, part 3: connection requests, the inbox of requests, blocks, reports, privacy settings, notices and the e-mail."""
from datetime import timedelta

from django.core import mail
from django.utils import timezone

from accounts.models import User
from network.models import Block, Connection, NetworkEvent, Report
from notify.models import InAppNotice, NotificationPrefs

from .base import API
from .network_base import NetworkCase

C = API + "network/connections"


class ConnectCase(NetworkCase):
    def setUp(self):
        super().setUp()
        self.a = self.person("a@x.test", "Alice Adams", title="CEO")
        self.b = self.person("b@x.test", "Bilal Bakr", title="CTO")


class RequestTests(ConnectCase):
    def test_a_request_is_pending_and_shows_the_other_persons_public_card(self):
        res = self.connect(self.a, self.b, "Met you at the expo")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual((res.data["status"], res.data["direction"], res.data["message"]), ("pending", "out", "Met you at the expo"))
        person = res.data["person"]
        self.assertEqual((person["name"], person["title"], person["card_id"], person["user_id"]), ("Bilal Bakr", "CTO", self.b.card, self.b.uid))
        self.assertIn("/c/", person["public_url"])
        self.assertNotIn("@", str(res.data))  # no e-mail address anywhere
        inbox = self.b.client.get(C, {"status": "pending_in"}).data["results"]
        self.assertEqual([(r["id"], r["direction"], r["person"]["name"]) for r in inbox], [(res.data["id"], "in", "Alice Adams")])
        self.assertEqual(self.a.client.get(C, {"status": "pending_out"}).data["results"][0]["id"], res.data["id"])
        self.assertEqual(self.a.client.get(C).data["results"], [])  # accepted list is empty
        self.assertEqual(self.a.client.get(C, {"status": "bogus"}).status_code, 400)

    def test_accept_decline_and_cancel(self):
        first = self.connect(self.a, self.b).data["id"]
        res = self.b.client.post(f"{C}/{first}/accept")
        self.assertEqual((res.status_code, res.data["status"]), (200, "accepted"))
        self.assertIsNotNone(res.data["conversation_id"])
        self.assertEqual([r["id"] for r in self.a.client.get(C).data["results"]], [first])
        self.assertEqual(self.b.client.post(f"{C}/{first}/accept").status_code, 409)
        self.assertEqual(self.b.client.post(f"{C}/{first}/accept").data["error"]["code"], "not_pending")

        c = self.person("c@x.test")
        second = self.connect(c, self.a).data["id"]
        res = self.a.client.post(f"{C}/{second}/decline")
        self.assertEqual(res.data["status"], "declined")
        third = self.connect(self.b, c).data["id"]
        res = self.b.client.post(f"{C}/{third}/cancel")
        self.assertEqual(res.data["status"], "cancelled")

    def test_only_the_right_person_can_answer_and_strangers_see_nothing(self):
        cid = self.connect(self.a, self.b).data["id"]
        c = self.person("c@x.test")
        for who in (c,):
            for action in ("accept", "decline", "cancel"):
                self.assertEqual(who.client.post(f"{C}/{cid}/{action}").status_code, 404)
            self.assertEqual(who.client.delete(f"{C}/{cid}").status_code, 404)
        self.assertEqual(self.a.client.post(f"{C}/{cid}/accept").status_code, 404)  # the one who asked cannot accept
        self.assertEqual(self.b.client.post(f"{C}/{cid}/cancel").status_code, 404)  # the one asked cannot cancel
        self.assertEqual(self.a.client.post(f"{C}/999999/accept").status_code, 404)

    def test_not_to_yourself_and_not_to_a_card_that_is_not_public(self):
        res = self.connect(self.a, self.a)
        self.assertEqual(res.status_code, 400)
        draft = self.buy_card(self.b, name="Draft")["card_id"]
        self.assertEqual(self.a.client.post(C, {"card_id": draft}, format="json").status_code, 404)
        self.assertEqual(self.a.client.post(C, {"card_id": "nope"}, format="json").status_code, 404)
        self.assertEqual(self.a.client.post(C, {}, format="json").status_code, 404)

    def test_asking_again_changes_nothing_and_a_reverse_request_is_accepted_at_once(self):
        first = self.connect(self.a, self.b)
        again = self.connect(self.a, self.b)
        self.assertEqual((again.status_code, again.data["id"]), (200, first.data["id"]))
        self.assertEqual(Connection.objects.count(), 1)
        back = self.connect(self.b, self.a)
        self.assertEqual((back.status_code, back.data["status"], back.data["auto_accepted"]), (200, "accepted", True))
        self.assertEqual(Connection.objects.count(), 1)
        # the one who asked first is told it was accepted
        self.assertTrue(NetworkEvent.objects.filter(user=self.a.user_obj, type="request_accepted").exists())
        self.assertEqual(self.connect(self.a, self.b).status_code, 200)  # already connected: same answer

    def test_the_note_is_cleaned_and_limited(self):
        res = self.connect(self.a, self.b, "Hi\x00  there\n\n friend")
        self.assertEqual(res.data["message"], "Hi there friend")
        c = self.person("c@x.test")
        self.assertEqual(self.connect(self.a, c, "x" * 301).status_code, 400)

    def test_twenty_new_requests_a_day(self):
        for i in range(20):
            Connection.objects.create(
                requester=self.a.user_obj, target=User.objects.create_user(f"t{i}@x.test", "x"), status="cancelled",
                pair_key=f"k{i}",
            )
        res = self.connect(self.a, self.b)
        self.assertEqual((res.status_code, res.data["error"]["code"]), (429, "rate_limited"))
        Connection.objects.filter(requester=self.a.user_obj).update(created_at=timezone.now() - timedelta(days=2))
        self.assertEqual(self.connect(self.a, self.b).status_code, 201)

    def test_a_hundred_pending_requests_at_most(self):
        others = [User.objects.create_user("t0@x.test", "x")]
        rows = [
            Connection(requester=self.a.user_obj, target=others[0], status="pending", pair_key=f"p{i}", created_at=timezone.now() - timedelta(days=5))
            for i in range(100)
        ]
        made = Connection.objects.bulk_create(rows)
        Connection.objects.filter(pk__in=[m.pk for m in made]).update(created_at=timezone.now() - timedelta(days=5))
        res = self.connect(self.a, self.b)
        self.assertEqual((res.status_code, res.data["error"]["code"], res.data["error"]["data"]["reason"]), (403, "network_not_allowed", "too_many_pending"))

    def test_a_declined_request_cannot_be_repeated_for_thirty_days(self):
        cid = self.connect(self.a, self.b).data["id"]
        self.b.client.post(f"{C}/{cid}/decline")
        res = self.connect(self.a, self.b)
        self.assertEqual((res.status_code, res.data["error"]["data"]["reason"]), (403, "cooldown"))
        Connection.objects.filter(pk=cid).update(responded_at=timezone.now() - timedelta(days=31))
        self.assertEqual(self.connect(self.a, self.b).status_code, 201)
        # the person who declined can still ask the other one
        c = self.person("c@x.test")
        d = self.connect(c, self.a).data["id"]
        self.a.client.post(f"{C}/{d}/decline")
        self.assertEqual(self.connect(self.a, c).status_code, 201)

    def test_a_person_who_takes_no_requests_is_not_asked(self):
        res = self.b.client.patch(API + "network/settings", {"network_requests": "nobody"}, format="json")
        self.assertEqual(res.data, {"network_messages": "connections", "network_requests": "nobody"})
        res = self.connect(self.a, self.b)
        self.assertEqual((res.status_code, res.data["error"]["data"]["reason"]), (403, "requests_closed"))
        self.b.client.patch(API + "network/settings", {"network_requests": "everyone"}, format="json")
        self.assertEqual(self.connect(self.a, self.b).status_code, 201)

    def test_settings_are_checked(self):
        self.assertEqual(self.a.client.get(API + "network/settings").data, {"network_messages": "connections", "network_requests": "everyone"})
        for body in ({"network_requests": "friends"}, {"network_messages": "everyone"}):
            self.assertEqual(self.a.client.patch(API + "network/settings", body, format="json").status_code, 400)

    def test_remove_ends_an_accepted_connection_and_it_can_be_asked_again(self):
        conn = self.befriend(self.a, self.b)
        self.assertEqual(self.b.client.delete(f"{C}/{conn['id']}").status_code, 204)
        self.assertEqual(self.a.client.get(C).data["results"], [])
        self.assertEqual(Connection.objects.get(pk=conn["id"]).status, "removed")
        self.assertEqual(self.connect(self.a, self.b).status_code, 201)

    def test_the_requesters_card_can_be_chosen_and_must_be_theirs(self):
        second = self.buy_card(self.a, name="Alice Side")["card_id"]
        self.a.client.patch(f"{API}cards/{second}", {"title": "Poet"}, format="json")
        self.a.client.post(f"{API}cards/{second}/publish")
        res = self.connect(self.a, self.b, from_card_id=second)
        self.assertEqual(self.b.client.get(C, {"status": "pending_in"}).data["results"][0]["person"]["title"], "Poet")
        c = self.person("c@x.test")
        self.assertEqual(self.connect(self.a, c, from_card_id=self.b.card).status_code, 400)
        self.assertEqual(res.status_code, 201)


class BlockTests(ConnectCase):
    def test_a_block_ends_the_connection_and_hides_both_ways_without_a_signal(self):
        conn = self.befriend(self.a, self.b)
        before = NetworkEvent.objects.filter(user=self.b.user_obj).count()
        res = self.a.client.post(API + "network/blocks", {"user_id": self.b.uid}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(Connection.objects.get(pk=conn["id"]).status, "removed")
        self.assertEqual(NetworkEvent.objects.filter(user=self.b.user_obj).count(), before)
        for who, other in ((self.a, self.b), (self.b, self.a)):
            res = self.connect(who, other)
            self.assertEqual((res.status_code, res.data["error"]["code"]), (404, "not_found"), who)
            self.assertEqual(who.client.get(C).data["results"], [])
        self.assertEqual(self.b.client.get(API + "network/conversations").data["results"], [])

    def test_blocks_can_be_listed_and_removed_and_a_pending_request_is_cancelled(self):
        cid = self.connect(self.a, self.b).data["id"]
        self.b.client.post(API + "network/blocks", {"user_id": self.a.uid}, format="json")
        self.b.client.post(API + "network/blocks", {"user_id": self.a.uid}, format="json")  # twice is fine
        self.assertEqual(Connection.objects.get(pk=cid).status, "cancelled")
        listed = self.b.client.get(API + "network/blocks").data["results"]
        self.assertEqual([(r["user_id"], r["name"]) for r in listed], [(self.a.uid, "Alice Adams")])
        self.assertNotIn("email", str(listed))
        self.assertEqual(self.b.client.delete(f"{API}network/blocks/{self.a.uid}").status_code, 204)
        self.assertFalse(Block.objects.exists())
        self.assertEqual(self.connect(self.a, self.b).status_code, 201)

    def test_nobody_blocks_themselves_or_a_stranger_that_does_not_exist(self):
        self.assertEqual(self.a.client.post(API + "network/blocks", {"user_id": self.a.uid}, format="json").status_code, 400)
        self.assertEqual(self.a.client.post(API + "network/blocks", {"user_id": "bogus"}, format="json").status_code, 404)
        self.assertEqual(self.a.client.post(API + "network/blocks", {"user_id": "7d8d8f7e-0f7e-4f7e-8f7e-0f7e0f7e0f7e"}, format="json").status_code, 404)


class ReportTests(ConnectCase):
    def test_report_a_message_keeps_the_ten_before_it_and_nothing_more(self):
        conn = self.befriend(self.a, self.b)
        cid = conn["conversation_id"]
        ids = []
        for i in range(14):
            who = self.a if i % 2 == 0 else self.b
            res = self.say(who, cid, f"message {i}")
            self.assertEqual(res.status_code, 201, res.content)
            ids.append(res.data["id"])
        res = self.b.client.post(API + "network/reports", {"kind": "message", "message_id": ids[12], "reason": "spam", "note": "  bad "}, format="json")
        self.assertEqual((res.status_code, res.data["status"]), (201, "open"))
        report = Report.objects.get()
        self.assertEqual([m["body"] for m in report.snapshot], [f"message {i}" for i in range(2, 13)])
        self.assertTrue(report.snapshot[-1]["reported"])
        self.assertEqual((report.reporter, report.target_user, report.note), (self.b.user_obj, self.a.user_obj, "bad"))
        # reporting the same message again is the same report
        again = self.b.client.post(API + "network/reports", {"kind": "message", "message_id": ids[12], "reason": "spam"}, format="json")
        self.assertEqual((again.status_code, again.data["id"]), (200, res.data["id"]))
        # you cannot report your own message, and a stranger cannot report at all
        self.assertEqual(self.a.client.post(API + "network/reports", {"kind": "message", "message_id": ids[12], "reason": "spam"}, format="json").status_code, 404)
        c = self.person("c@x.test")
        self.assertEqual(c.client.post(API + "network/reports", {"kind": "message", "message_id": ids[11], "reason": "spam"}, format="json").status_code, 404)

    def test_report_a_profile_and_the_input_is_checked(self):
        url = API + "network/reports"
        res = self.a.client.post(url, {"kind": "profile", "user_id": self.b.uid, "reason": "fake", "card_id": self.b.card}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Report.objects.get().card_id.hex, self.b.card.replace("-", ""))
        for body in ({"kind": "other", "reason": "spam"}, {"kind": "profile", "user_id": self.b.uid, "reason": "rude"},
                     {"kind": "profile", "user_id": self.b.uid, "reason": "spam", "note": "x" * 501}):
            self.assertEqual(self.a.client.post(url, body, format="json").status_code, 400, body)
        self.assertEqual(self.a.client.post(url, {"kind": "profile", "user_id": self.a.uid, "reason": "spam"}, format="json").status_code, 404)

    def test_ten_reports_a_day_at_most(self):
        for i in range(10):
            Report.objects.create(reporter=self.a.user_obj, kind="profile", target_user=self.b.user_obj, reason="spam")
        res = self.a.client.post(API + "network/reports", {"kind": "profile", "user_id": self.b.uid, "reason": "spam"}, format="json")
        self.assertEqual(res.status_code, 429)


class NoticeTests(ConnectCase):
    def test_a_request_makes_an_event_and_an_in_app_notice_and_no_mail_by_default(self):
        mail.outbox.clear()
        cid = self.connect(self.a, self.b).data["id"]
        event = NetworkEvent.objects.get(user=self.b.user_obj, type="request")
        self.assertEqual((event.payload["connection_id"], event.payload["from_user_id"]), (cid, self.a.uid))
        notice = InAppNotice.objects.get(user=self.b.user_obj)
        self.assertEqual((notice.kind, notice.data["connection_id"]), ("network_request", cid))
        self.assertEqual(mail.outbox, [])
        inbox = self.b.client.get(API + "notifications/inbox").data
        self.assertEqual((inbox["unread"], inbox["results"][0]["kind"]), (1, "network_request"))
        self.b.client.post(API + "notifications/inbox/read")
        self.assertEqual(self.b.client.get(API + "notifications/inbox").data["unread"], 0)

    def test_the_network_e_mail_is_a_preference_and_off_by_default(self):
        prefs = self.b.client.get(API + "notifications/prefs").data
        self.assertIs(prefs["network_email"], False)
        res = self.b.client.patch(API + "notifications/prefs", {"network_email": True}, format="json")
        self.assertIs(res.data["network_email"], True)
        self.assertTrue(NotificationPrefs.objects.get(user=self.b.user_obj).network_email)
        self.assertEqual(self.b.client.patch(API + "notifications/prefs", {"network_email": "yes"}, format="json").status_code, 400)
        mail.outbox.clear()
        self.connect(self.a, self.b, "secret note should not be mailed")
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["b@x.test"])
        self.assertIn("Alice Adams", mail.outbox[0].subject)
        self.assertNotIn("secret note", mail.outbox[0].body)

    def test_the_e_mail_comes_in_the_persons_language(self):
        self.b.user_obj.language = "ar"
        self.b.user_obj.save()
        self.b.client.patch(API + "notifications/prefs", {"network_email": True}, format="json")
        mail.outbox.clear()
        self.connect(self.a, self.b)
        self.assertIn("يريد التواصل معك", mail.outbox[0].subject)

    def test_accepting_tells_the_requester(self):
        cid = self.connect(self.a, self.b).data["id"]
        self.b.client.post(f"{C}/{cid}/accept")
        self.assertEqual(NetworkEvent.objects.filter(user=self.a.user_obj, type="request_accepted").count(), 1)
        self.assertTrue(InAppNotice.objects.filter(user=self.a.user_obj, kind="network_accepted").exists())
        other = self.connect(self.person("c@x.test"), self.b).data["id"]
        self.b.client.post(f"{C}/{other}/decline")
        self.assertEqual(NetworkEvent.objects.filter(type="request_declined").count(), 1)
        self.assertEqual(InAppNotice.objects.filter(kind="network_request", user=self.b.user_obj).count(), 2)
