"""The people network, part 4: messages (rules, limits, read receipts, soft delete), typing, and the long-polling events endpoint."""
import time
from datetime import timedelta
from unittest import mock

from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone

from accounts.models import User
from network import views
from network.models import Connection, Conversation, Message, NetworkEvent
from notify.models import InAppNotice

from .base import API, BIG_RATES
from .network_base import NetworkCase

CONV = API + "network/conversations"
EVENTS = API + "network/events"


def make_link(one, two):
    """An accepted connection with its conversation, made in the data (the endpoints for it are tested elsewhere)."""
    conn = Connection.objects.create(
        requester=one, target=two, status="accepted", responded_at=timezone.now(), pair_key=Connection.make_pair_key(one.pk, two.pk),
    )
    return Conversation.objects.create(connection=conn)


class ChatCase(NetworkCase):
    def setUp(self):
        super().setUp()
        self.a = self.person("a@x.test", "Alice Adams")
        self.b = self.person("b@x.test", "Bilal Bakr")
        conn = self.befriend(self.a, self.b)
        self.cid = conn["conversation_id"]

    def msg_url(self, cid=None):
        return f"{CONV}/{cid or self.cid}/messages"


class SendTests(ChatCase):
    def test_two_connected_people_talk(self):
        res = self.say(self.a, self.cid, "Hello Bilal")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual((res.data["body"], res.data["mine"], res.data["deleted"], res.data["read_at"]), ("Hello Bilal", True, False, None))
        page = self.b.client.get(self.msg_url()).data
        self.assertEqual([(m["body"], m["mine"]) for m in page["results"]], [("Hello Bilal", False)])
        self.assertFalse(page["has_more"])

    def test_strangers_and_pending_requests_cannot_message(self):
        c = self.person("c@x.test")
        self.assertEqual(self.say(c, self.cid, "hi").status_code, 404)
        self.assertEqual(c.client.get(self.msg_url()).status_code, 404)
        pending = self.connect(c, self.a)
        self.assertEqual(pending.data["conversation_id"], None)
        self.assertEqual(self.say(c, 99999, "hi").status_code, 404)
        self.assertEqual(c.client.get(CONV).data["results"], [])

    def test_no_messages_after_the_connection_ends_or_a_block(self):
        self.a.client.delete(f"{API}network/connections/{Connection.objects.get().pk}")
        self.assertEqual(self.say(self.a, self.cid, "still there?").status_code, 404)
        self.assertEqual(self.b.client.get(self.msg_url()).status_code, 404)

    def test_a_block_stops_messages_at_once(self):
        self.b.client.post(API + "network/blocks", {"user_id": self.a.uid}, format="json")
        self.assertEqual(self.say(self.a, self.cid, "hello?").status_code, 404)
        self.assertEqual(self.say(self.b, self.cid, "hello?").status_code, 404)

    def test_text_rules(self):
        for body in ("", "   \n ", "\x00\x01", None, 5, "x" * 2001):
            res = self.a.client.post(self.msg_url(), {"body": body}, format="json")
            self.assertEqual(res.status_code, 400, repr(body))
        res = self.say(self.a, self.cid, "Hel\x00lo\x07 ‮there‬  ")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["body"], "Hello there")
        multi = self.say(self.a, self.cid, "line one\n\n\n\nline two")
        self.assertEqual(multi.data["body"], "line one\n\nline two")
        self.assertEqual(self.say(self.a, self.cid, "y" * 2000).status_code, 201)

    def test_at_most_three_links(self):
        ok = self.say(self.a, self.cid, "http://a.test https://b.test www.c.test")
        self.assertEqual(ok.status_code, 201)
        bad = self.say(self.a, self.cid, "http://a.test https://b.test www.c.test HTTP://d.test")
        self.assertEqual(bad.status_code, 400)
        self.assertIn("body", bad.data["error"]["fields"])

    def test_the_same_text_twice_within_a_minute_is_dropped(self):
        self.assertEqual(self.say(self.a, self.cid, "buy now").status_code, 201)
        res = self.say(self.a, self.cid, "buy now")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (429, "rate_limited"))
        self.assertEqual(Message.objects.count(), 1)
        self.assertEqual(self.say(self.a, self.cid, "buy later").status_code, 201)
        Message.objects.update(created_at=timezone.now() - timedelta(minutes=2))
        self.assertEqual(self.say(self.a, self.cid, "buy now").status_code, 201)
        # the other person may say the same words
        self.assertEqual(self.say(self.b, self.cid, "buy now").status_code, 201)

    def test_the_same_text_to_many_conversations_is_spam(self):
        me = self.a.user_obj
        convs = [make_link(me, User.objects.create_user(f"f{i}@x.test", "x")) for i in range(3)]
        for conv in convs:
            self.assertEqual(self.say(self.a, conv.pk, "check my offer").status_code, 201)
        res = self.say(self.a, self.cid, "check my offer")
        self.assertEqual(res.status_code, 429)

    def test_thirty_messages_a_minute_and_two_hundred_a_day(self):
        rows = [Message(conversation_id=self.cid, sender=self.a.user_obj, body=f"m{i}") for i in range(30)]
        Message.objects.bulk_create(rows)
        res = self.say(self.a, self.cid, "one more")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (429, "rate_limited"))
        self.assertEqual(self.say(self.b, self.cid, "I can still write").status_code, 201)
        Message.objects.all().delete()
        old = timezone.now() - timedelta(hours=2)
        made = Message.objects.bulk_create([Message(conversation_id=self.cid, sender=self.a.user_obj, body=f"d{i}") for i in range(200)])
        Message.objects.filter(pk__in=[m.pk for m in made]).update(created_at=old)
        self.assertEqual(self.say(self.a, self.cid, "day limit").status_code, 429)
        Message.objects.update(created_at=timezone.now() - timedelta(days=2))
        self.assertEqual(self.say(self.a, self.cid, "next day").status_code, 201)


class ReadAndListTests(ChatCase):
    def test_the_list_has_unread_counts_previews_and_order(self):
        c = self.person("c@x.test", "Cleo Cole")
        second = self.befriend(c, self.a)["conversation_id"]
        self.say(self.b, self.cid, "x" * 200)
        self.say(self.b, self.cid, "second from bilal")
        self.say(c, second, "hi from cleo")
        self.say(self.a, self.cid, "mine does not count")
        rows = self.a.client.get(CONV).data["results"]
        by = {r["id"]: r for r in rows}
        self.assertEqual(by[self.cid]["unread_count"], 2)
        self.assertEqual(by[second]["unread_count"], 1)
        self.assertEqual(by[self.cid]["last_message"]["preview"], "mine does not count")
        self.assertEqual(by[second]["person"]["name"], "Cleo Cole")
        # newest first: the conversation with the last message comes first
        self.assertEqual([r["id"] for r in rows][0], self.cid)
        self.say(self.b, self.cid, "y" * 200)
        long = self.a.client.get(CONV).data["results"][0]["last_message"]["preview"]
        self.assertEqual(len(long), 80)

    def test_pages_are_newest_first_and_reading_them_marks_nothing(self):
        for i in range(7):
            self.say(self.b, self.cid, f"n{i}")
        page = self.a.client.get(self.msg_url(), {"limit": 3}).data
        self.assertEqual([m["body"] for m in page["results"]], ["n6", "n5", "n4"])
        self.assertTrue(page["has_more"])
        older = self.a.client.get(self.msg_url(), {"limit": 3, "before": page["results"][-1]["id"]}).data
        self.assertEqual([m["body"] for m in older["results"]], ["n3", "n2", "n1"])
        last = self.a.client.get(self.msg_url(), {"before": older["results"][-1]["id"]}).data
        self.assertEqual(([m["body"] for m in last["results"]], last["has_more"]), (["n0"], False))
        self.assertFalse(Message.objects.exclude(read_at=None).exists())
        self.assertEqual(len(self.a.client.get(self.msg_url(), {"limit": 500}).data["results"]), 7)

    def test_read_sets_read_at_for_the_other_sides_messages_only_and_tells_them(self):
        first = self.say(self.b, self.cid, "one").data["id"]
        second = self.say(self.b, self.cid, "two").data["id"]
        mine = self.say(self.a, self.cid, "mine").data["id"]
        res = self.a.client.post(f"{CONV}/{self.cid}/read", {"upto_message_id": first}, format="json")
        self.assertEqual((res.status_code, res.data), (200, {"marked": 1, "unread_total": 1}))
        self.assertIsNotNone(Message.objects.get(pk=first).read_at)
        self.assertIsNone(Message.objects.get(pk=second).read_at)
        self.assertIsNone(Message.objects.get(pk=mine).read_at)
        event = NetworkEvent.objects.get(user=self.b.user_obj, type="read")
        self.assertEqual((event.payload["conversation_id"], event.payload["upto_message_id"]), (self.cid, first))
        again = self.a.client.post(f"{CONV}/{self.cid}/read", {"upto_message_id": first}, format="json")
        self.assertEqual(again.data["marked"], 0)
        self.assertEqual(NetworkEvent.objects.filter(type="read").count(), 1)
        self.assertEqual(self.b.client.get(self.msg_url()).data["results"][0]["read_at"], None)
        for body in ({}, {"upto_message_id": "x"}, {"upto_message_id": 0}):
            self.assertEqual(self.a.client.post(f"{CONV}/{self.cid}/read", body, format="json").status_code, 400)

    def test_deleting_a_message_is_soft_and_only_for_its_sender(self):
        mid = self.say(self.a, self.cid, "oops").data["id"]
        self.assertEqual(self.b.client.delete(f"{API}network/messages/{mid}").status_code, 404)
        self.assertEqual(self.a.client.delete(f"{API}network/messages/{mid}").status_code, 204)
        self.assertEqual(self.a.client.delete(f"{API}network/messages/{mid}").status_code, 204)
        row = Message.objects.get(pk=mid)
        self.assertEqual((row.deleted, row.body), (True, ""))
        seen = self.b.client.get(self.msg_url()).data["results"][0]
        self.assertEqual((seen["deleted"], seen["body"]), (True, ""))
        self.assertEqual(self.b.client.get(CONV).data["results"][0]["last_message"]["preview"], "")
        self.assertEqual(self.b.client.get(CONV).data["results"][0]["unread_count"], 0)
        event = NetworkEvent.objects.filter(user=self.b.user_obj, type="message").latest("id")
        self.assertTrue(event.payload["message"]["deleted"])

    def test_typing_pings_are_short_lived_and_not_repeated_every_second(self):
        url = f"{CONV}/{self.cid}/typing"
        self.assertEqual(self.a.client.post(url).status_code, 204)
        self.assertEqual(self.a.client.post(url).status_code, 204)
        self.assertEqual(NetworkEvent.objects.filter(type="typing", user=self.b.user_obj).count(), 1)
        NetworkEvent.objects.filter(type="typing").update(created_at=timezone.now() - timedelta(minutes=3))
        self.a.client.post(url)
        rows = NetworkEvent.objects.filter(type="typing")
        self.assertEqual(rows.count(), 1)
        self.assertTrue(rows.get().created_at > timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.b.client.get(EVENTS, {"cursor": 0}).data["events"][-1]["type"], "typing")


@override_settings(NETWORK_LONGPOLL_INTERVAL=0.05)
class LongPollTests(ChatCase):
    def poll(self, who, **params):
        return who.client.get(EVENTS, params)

    def test_without_a_cursor_the_answer_is_the_current_cursor_and_nothing_else(self):
        self.say(self.a, self.cid, "before")
        res = self.poll(self.b)
        last = NetworkEvent.objects.filter(user=self.b.user_obj).latest("id").id
        self.assertEqual((res.status_code, res.data["cursor"], res.data["events"]), (200, last, []))
        self.assertEqual((res.data["unread_total"], res.data["pending_requests"]), (1, 0))

    def test_events_after_the_cursor_come_back_at_once_without_waiting(self):
        start = self.poll(self.b).data["cursor"]
        self.say(self.a, self.cid, "hello")
        with mock.patch.object(views, "sleep", side_effect=AssertionError("must not wait")):
            started = time.monotonic()
            res = self.poll(self.b, cursor=start, wait=20)
        self.assertLess(time.monotonic() - started, 5)
        event = res.data["events"][0]
        self.assertEqual((event["type"], event["conversation_id"], event["message"]["body"]), ("message", self.cid, "hello"))
        self.assertEqual((event["message"]["mine"], event["message"]["sender_id"]), (False, self.a.uid))
        self.assertEqual(res.data["cursor"], event["id"])
        self.assertEqual(res.data["unread_total"], 1)

    def test_cursor_semantics_only_newer_events_and_nobody_elses(self):
        start = self.poll(self.b).data["cursor"]
        self.say(self.a, self.cid, "one")
        self.say(self.a, self.cid, "two")
        first = self.poll(self.b, cursor=start).data
        self.assertEqual([e["message"]["body"] for e in first["events"]], ["one", "two"])
        self.assertEqual(self.poll(self.b, cursor=first["cursor"]).data["events"], [])
        self.assertEqual(self.poll(self.b, cursor=first["cursor"]).data["cursor"], first["cursor"])
        halfway = first["events"][0]["id"]
        self.assertEqual([e["message"]["body"] for e in self.poll(self.b, cursor=halfway).data["events"]], ["two"])
        # the sender gets no 'message' event of their own
        self.assertEqual([e for e in self.poll(self.a, cursor=0).data["events"] if e["type"] == "message"], [])
        # cursor 0 is "everything still kept", a bad cursor behaves like no cursor
        self.assertEqual(len(self.poll(self.b, cursor=0).data["events"]), len(NetworkEvent.objects.filter(user=self.b.user_obj)))
        self.assertEqual(self.poll(self.b, cursor="abc").data["events"], [])

    def test_empty_answer_after_the_wait(self):
        start = self.poll(self.b).data["cursor"]
        started = time.monotonic()
        res = self.poll(self.b, cursor=start, wait=1)
        took = time.monotonic() - started
        self.assertEqual((res.status_code, res.data["events"], res.data["cursor"]), (200, [], start))
        self.assertGreaterEqual(took, 0.9)
        self.assertLess(took, 5)

    @override_settings(NETWORK_LONGPOLL_MAX_SECONDS=1)
    def test_the_longest_wait_is_a_setting(self):
        start = self.poll(self.b).data["cursor"]
        started = time.monotonic()
        self.poll(self.b, cursor=start, wait=20)
        self.assertLess(time.monotonic() - started, 4)

    def test_an_event_that_arrives_while_waiting_is_returned(self):
        start = self.poll(self.b).data["cursor"]
        calls = []

        def arrives(seconds):
            calls.append(seconds)
            if len(calls) == 2:
                NetworkEvent.objects.create(user=self.b.user_obj, type="request", payload={"connection_id": 7})

        with mock.patch.object(views, "sleep", side_effect=arrives):
            res = self.poll(self.b, cursor=start, wait=20)
        self.assertEqual(len(calls), 2)
        self.assertEqual([e["type"] for e in res.data["events"]], ["request"])
        self.assertEqual(res.data["events"][0]["connection_id"], 7)

    def test_a_newer_poll_takes_over_and_the_older_one_gets_204(self):
        start = self.poll(self.b).data["cursor"]

        def newer(seconds):
            cache.set(views.poll_key(self.b.user_obj.pk), "a-newer-poll", 60)

        with mock.patch.object(views, "sleep", side_effect=newer):
            res = self.poll(self.b, cursor=start, wait=20)
        self.assertEqual(res.status_code, 204)
        self.assertEqual(res.content, b"")

    def test_a_poll_that_does_not_wait_does_not_push_a_waiting_one_out(self):
        start = self.poll(self.b).data["cursor"]
        token_seen = []

        def meanwhile(seconds):
            before = cache.get(views.poll_key(self.b.user_obj.pk))
            self.assertEqual(self.poll(self.b, cursor=start).status_code, 200)  # wait=0
            token_seen.append(before == cache.get(views.poll_key(self.b.user_obj.pk)))
            NetworkEvent.objects.create(user=self.b.user_obj, type="request", payload={})

        with mock.patch.object(views, "sleep", side_effect=meanwhile):
            res = self.poll(self.b, cursor=start, wait=20)
        self.assertEqual((res.status_code, token_seen), (200, [True]))

    def test_old_typing_pings_are_not_delivered(self):
        start = self.poll(self.b).data["cursor"]
        self.a.client.post(f"{CONV}/{self.cid}/typing")
        NetworkEvent.objects.filter(type="typing").update(created_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.poll(self.b, cursor=start).data["events"], [])

    def test_the_polls_are_throttled_per_person(self):
        rates = {**BIG_RATES, "network_events": "3/min"}
        with override_settings(ILAF_THROTTLE_RATES=rates):
            codes = [self.poll(self.b, cursor=0).status_code for _ in range(5)]
            self.assertEqual(codes, [200, 200, 200, 429, 429])
            self.assertEqual(self.poll(self.a, cursor=0).status_code, 200)

    def test_events_are_written_in_the_same_transaction_as_their_cause(self):
        before = Message.objects.count()
        with mock.patch("network.services.add_event", side_effect=RuntimeError("boom")):
            self.a.client.raise_request_exception = False
            res = self.say(self.a, self.cid, "will not stay")
        self.assertEqual(res.status_code, 500)
        self.assertEqual(Message.objects.count(), before)
        self.assertEqual(Conversation.objects.get(pk=self.cid).last_message_id, None)
        # and a request is not left half made either
        c = self.person("c@x.test")
        with mock.patch("network.services.add_event", side_effect=RuntimeError("boom")):
            c.client.raise_request_exception = False
            res = self.connect(c, self.a)
        self.assertEqual(res.status_code, 500)
        self.assertFalse(Connection.objects.filter(requester=c.user_obj).exists())

    def test_every_cause_leaves_one_event_for_the_right_person(self):
        c = self.person("c@x.test", "Cleo")
        first = NetworkEvent.objects.count()
        cid = self.connect(c, self.a).data["id"]
        self.assertEqual(NetworkEvent.objects.filter(user=self.a.user_obj, type="request").count(), 1)
        self.a.client.post(f"{API}network/connections/{cid}/accept")
        self.assertEqual(NetworkEvent.objects.filter(user=c.user_obj, type="request_accepted").count(), 1)
        self.assertEqual(NetworkEvent.objects.count() - first, 2)
        self.assertEqual(self.poll(self.a, cursor=0).data["pending_requests"], 0)
        d = self.person("d@x.test")
        self.connect(d, self.a)
        self.assertEqual(self.poll(self.a, cursor=0).data["pending_requests"], 1)


class NoticeTests(ChatCase):
    def notices(self):
        return InAppNotice.objects.filter(user=self.b.user_obj, kind="network_message")

    def test_a_message_for_a_person_who_is_not_polling_makes_one_notice_per_ten_minutes(self):
        self.say(self.a, self.cid, "first")
        self.say(self.a, self.cid, "second")
        self.assertEqual(self.notices().count(), 1)
        self.assertEqual(self.notices().get().data["conversation_id"], self.cid)
        self.notices().update(created_at=timezone.now() - timedelta(minutes=11))
        self.say(self.a, self.cid, "third")
        self.assertEqual(self.notices().count(), 2)

    def test_a_person_with_the_app_open_gets_no_notice(self):
        self.b.client.get(EVENTS)  # the app polls
        self.say(self.a, self.cid, "hello")
        self.assertEqual(self.notices().count(), 0)
        cache.delete(f"network:seen:{self.b.user_obj.pk}")  # two minutes without a poll
        self.say(self.a, self.cid, "hello again")
        self.assertEqual(self.notices().count(), 1)

    def test_each_conversation_has_its_own_ten_minutes(self):
        c = self.person("c@x.test")
        other = self.befriend(c, self.b)["conversation_id"]
        self.say(self.a, self.cid, "from alice")
        self.say(c, other, "from cleo")
        self.assertEqual(self.notices().count(), 2)
