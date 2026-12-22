"""Partnership proposals: only between connected people, blocks, limits, responding and withdrawing, the network switch."""
from notify.models import InAppNotice
from partnerships.models import PartnershipProposal
from partnerships import services

from .base import API
from .network_base import NetworkCase


class PartnershipCase(NetworkCase):
    def setUp(self):
        super().setUp()
        self.a = self.person("a@x.test", "Alpha")
        self.b = self.person("b@x.test", "Bravo")
        self.c = self.person("c@x.test", "Charlie")
        self.befriend(self.a, self.b)

    def send(self, frm, to, **extra):
        body = {"to_user_id": to.uid, "title": "Let us work together", "message": "Hello", "kind": "partnership", **extra}
        return frm.client.post(f"{API}partnerships", body, format="json")


class SendTests(PartnershipCase):
    def test_send_to_a_connection(self):
        res = self.send(self.a, self.b, from_card_id=self.a.card, to_card_id=self.b.card)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual((res.data["status"], res.data["direction"], res.data["kind"]), ("pending", "sent", "partnership"))
        self.assertEqual(res.data["other"]["user_id"], self.b.uid)
        note = InAppNotice.objects.get(user=self.b.user_obj, kind="partnership")
        self.assertEqual(note.data["event"], "proposal_received")

    def test_needs_an_accepted_connection(self):
        self.assertEqual(self.send(self.a, self.c).status_code, 404)
        self.connect(self.a, self.c)  # pending only
        self.assertEqual(self.send(self.a, self.c).status_code, 404)

    def test_blocked_either_way_is_refused(self):
        self.a.client.post(f"{API}network/blocks", {"user_id": self.b.uid}, format="json")
        # a block ends the connection; even with the connection forced back the block still refuses
        self.assertEqual(self.send(self.a, self.b).status_code, 404)
        self.assertEqual(self.send(self.b, self.a).status_code, 404)

    def test_block_with_a_live_connection_still_refuses(self):
        from network.models import Block

        Block.objects.create(blocker=self.b.user_obj, blocked=self.a.user_obj)
        self.assertEqual(self.send(self.a, self.b).status_code, 404)

    def test_validation(self):
        self.assertEqual(self.send(self.a, self.b, title="").status_code, 400)
        self.assertEqual(self.send(self.a, self.b, kind="friendship").status_code, 400)
        self.assertEqual(self.send(self.a, self.b, from_card_id=self.b.card).status_code, 400)
        self.assertEqual(self.a.client.post(f"{API}partnerships", {"to_user_id": self.a.uid, "title": "x"}, format="json").status_code, 400)
        self.assertEqual(self.a.client.post(f"{API}partnerships", {"to_user_id": "nope", "title": "x"}, format="json").status_code, 404)

    def test_one_pending_per_pair_and_kind(self):
        self.assertEqual(self.send(self.a, self.b).status_code, 201)
        self.assertEqual(self.send(self.a, self.b).status_code, 400)
        self.assertEqual(self.send(self.b, self.a).status_code, 400)  # the other direction counts as the same pair
        self.assertEqual(self.send(self.a, self.b, kind="referral").status_code, 201)

    def test_a_new_one_is_allowed_after_an_answer(self):
        pid = self.send(self.a, self.b).data["id"]
        self.b.client.post(f"{API}partnerships/{pid}/respond", {"action": "decline"}, format="json")
        self.assertEqual(self.send(self.a, self.b).status_code, 201)

    def test_max_twenty_pending_sent(self):
        user = self.a.user_obj
        others = [self.person(f"o{i}@x.test", f"O{i}") for i in range(services.MAX_PENDING_SENT)]
        for o in others:
            PartnershipProposal.objects.create(from_user=user, to_user=o.user_obj, title="x", kind="partnership")
        res = self.send(self.a, self.b)
        self.assertEqual(res.status_code, 429)
        self.assertEqual(res.data["error"]["code"], "rate_limited")


class RespondTests(PartnershipCase):
    def test_accept_notifies_the_sender(self):
        pid = self.send(self.a, self.b).data["id"]
        res = self.b.client.post(f"{API}partnerships/{pid}/respond", {"action": "accept"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["status"], res.data["direction"]), ("accepted", "received"))
        self.assertIsNotNone(PartnershipProposal.objects.get(pk=pid).responded_at)
        self.assertTrue(InAppNotice.objects.filter(user=self.a.user_obj, kind="partnership", data__event="proposal_accepted").exists())

    def test_only_the_recipient_responds_and_only_once(self):
        pid = self.send(self.a, self.b).data["id"]
        self.assertEqual(self.a.client.post(f"{API}partnerships/{pid}/respond", {"action": "accept"}, format="json").status_code, 403)
        self.assertEqual(self.c.client.post(f"{API}partnerships/{pid}/respond", {"action": "accept"}, format="json").status_code, 404)
        self.assertEqual(self.b.client.post(f"{API}partnerships/{pid}/respond", {"action": "maybe"}, format="json").status_code, 400)
        self.assertEqual(self.b.client.post(f"{API}partnerships/{pid}/respond", {"action": "decline"}, format="json").status_code, 200)
        self.assertEqual(self.b.client.post(f"{API}partnerships/{pid}/respond", {"action": "accept"}, format="json").status_code, 409)

    def test_withdraw(self):
        pid = self.send(self.a, self.b).data["id"]
        self.assertEqual(self.b.client.post(f"{API}partnerships/{pid}/withdraw").status_code, 403)
        res = self.a.client.post(f"{API}partnerships/{pid}/withdraw")
        self.assertEqual((res.status_code, res.data["status"]), (200, "withdrawn"))
        self.assertEqual(self.a.client.post(f"{API}partnerships/{pid}/withdraw").status_code, 409)
        self.assertEqual(self.b.client.post(f"{API}partnerships/{pid}/respond", {"action": "accept"}, format="json").status_code, 409)

    def test_cannot_respond_after_a_block(self):
        from network.models import Block

        pid = self.send(self.a, self.b).data["id"]
        Block.objects.create(blocker=self.b.user_obj, blocked=self.a.user_obj)
        self.assertEqual(self.b.client.post(f"{API}partnerships/{pid}/respond", {"action": "accept"}, format="json").status_code, 404)


class ListTests(PartnershipCase):
    def test_boxes_and_status_filter(self):
        first = self.send(self.a, self.b).data["id"]
        self.send(self.a, self.b, kind="supplier")
        self.b.client.post(f"{API}partnerships/{first}/respond", {"action": "accept"}, format="json")
        got = self.b.client.get(f"{API}partnerships?box=received")
        self.assertEqual(len(got.data["results"]), 2)
        got = self.b.client.get(f"{API}partnerships?box=received&status=pending")
        self.assertEqual([r["kind"] for r in got.data["results"]], ["supplier"])
        self.assertEqual(len(self.a.client.get(f"{API}partnerships?box=sent").data["results"]), 2)
        self.assertEqual(self.a.client.get(f"{API}partnerships?box=received").data["results"], [])
        self.assertEqual(self.a.client.get(f"{API}partnerships?box=other").status_code, 400)
        self.assertEqual(self.a.client.get(f"{API}partnerships?status=zzz").status_code, 400)

    def test_blocked_people_vanish_from_the_list(self):
        from network.models import Block

        self.send(self.a, self.b)
        Block.objects.create(blocker=self.b.user_obj, blocked=self.a.user_obj)
        self.assertEqual(self.a.client.get(f"{API}partnerships?box=sent").data["results"], [])


class GateTests(PartnershipCase):
    def test_off_switch_gives_404(self):
        self.switch("off")
        self.assertEqual(self.a.client.get(f"{API}partnerships").status_code, 404)
        self.assertEqual(self.send(self.a, self.b).status_code, 404)

    def test_banned_person_gets_403(self):
        self.a.user_obj.network_banned = True
        self.a.user_obj.save(update_fields=["network_banned"])
        self.assertEqual(self.a.client.get(f"{API}partnerships").status_code, 403)
