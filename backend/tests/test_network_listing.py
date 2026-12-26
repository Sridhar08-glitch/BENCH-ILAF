"""The people network, part 1: the feature switch, the opt-in listing rules, and Discover (filters, search, exclusions, size, queries)."""
from django.db import connection
from django.test.utils import CaptureQueriesContext

from cards.models import Card
from network.models import CardListing
from staff import flags
from workspaces.models import Workspace

from .base import API
from .network_base import LISTING, NetworkCase


class SwitchTests(NetworkCase):
    def test_every_network_endpoint_answers_404_while_the_switch_is_off(self):
        self.switch("off")
        a = self.person("a@x.test")
        b = self.person("b@x.test")
        gets = ["discover", "network/connections", "network/blocks", "network/settings", "network/conversations", "network/events"]
        for path in gets:
            res = a.client.get(API + path)
            self.assertEqual(res.status_code, 404, path)
            self.assertEqual(res.data["error"]["code"], "not_found")
        posts = [
            ("network/connections", {"card_id": b.card}), ("network/blocks", {"user_id": b.uid}), ("network/reports", {}),
            ("network/connections/1/accept", {}), ("network/conversations/1/messages", {"body": "hi"}), ("network/conversations/1/read", {}),
            ("network/conversations/1/typing", {}),
        ]
        for path, body in posts:
            self.assertEqual(a.client.post(API + path, body, format="json").status_code, 404, path)
        self.assertEqual(a.client.put(f"{API}cards/{a.card}/listing", LISTING, format="json").status_code, 404)
        self.assertEqual(a.client.get(f"{API}cards/{a.card}/listing").status_code, 404)
        self.assertEqual(a.client.delete(API + "network/messages/1").status_code, 404)

    def test_the_switch_is_off_by_default_and_listed_in_the_flags(self):
        FeatureFlagRows = __import__("staff.models", fromlist=["FeatureFlag"]).FeatureFlag
        FeatureFlagRows.objects.all().delete()
        flags.clear_cache()
        a = self.person("a@x.test")
        self.assertEqual(a.client.get(API + "discover").status_code, 404)
        res = a.client.get(API + "flags")
        self.assertIs(res.data["flags"]["network"], False)
        self.assertIn("directory", res.data["flags"])
        self.assertIs(res.data["flags"]["directory"], True)  # the old switches still default on

    def test_the_staff_switch_turns_it_on_and_the_flags_endpoint_says_so(self):
        self.switch("off")
        a = self.person("a@x.test")
        self.assertIs(a.client.get(API + "flags").data["flags"]["network"], False)
        self.switch("everyone")
        self.assertIs(a.client.get(API + "flags").data["flags"]["network"], True)
        self.assertEqual(a.client.get(API + "discover").status_code, 200)

    def test_a_signed_out_visitor_gets_401_on_discover(self):
        from rest_framework.test import APIClient

        self.assertEqual(APIClient().get(API + "discover").status_code, 401)

    def test_a_banned_person_cannot_use_any_endpoint(self):
        a = self.person("a@x.test")
        a.user_obj.network_banned = True
        a.user_obj.save()
        for path in ("discover", "network/connections", "network/settings", "network/events", "network/conversations"):
            res = a.client.get(API + path)
            self.assertEqual(res.status_code, 403, path)
            self.assertEqual(res.data["error"]["code"], "network_banned")


class ListingTests(NetworkCase):
    def test_a_personal_card_is_listed_by_its_owner(self):
        a = self.person("a@x.test")
        res = a.client.get(f"{API}cards/{a.card}/listing")
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data["listed"])
        self.assertTrue(res.data["can_list"])
        data = self.list_card(a)
        self.assertTrue(data["listed"])
        self.assertEqual(data["tags"], ["saas", "ai"])
        self.assertEqual(CardListing.objects.get(card_id=a.card).listed_at is not None, True)
        self.assertEqual(a.client.put(f"{API}cards/{a.card}/listing", {"listed": False}, format="json").data["listed"], False)

    def test_only_the_card_owner_can_read_or_change_the_listing(self):
        a, b = self.person("a@x.test"), self.person("b@x.test")
        self.assertEqual(b.client.get(f"{API}cards/{a.card}/listing").status_code, 404)
        self.assertEqual(b.client.put(f"{API}cards/{a.card}/listing", LISTING, format="json").status_code, 404)

    def test_an_unpublished_card_can_be_listed_but_shows_in_discover_only_once_published(self):
        a, b = self.person("a@x.test"), self.person("b@x.test")
        a.client.post(f"{API}cards/{a.card}/unpublish")
        res = a.client.put(f"{API}cards/{a.card}/listing", LISTING, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["listed"])
        self.assertEqual(res.data["reason"], "not_published")
        found = lambda: any(r["card_id"] == a.card for r in b.client.get(API + "discover").data["results"])  # noqa: E731
        self.assertFalse(found())
        self.assertEqual(a.client.post(f"{API}cards/{a.card}/publish").status_code, 200)
        self.assertTrue(found())

    def test_a_suspended_card_cannot_be_listed(self):
        a = self.person("a@x.test")
        Card.objects.filter(pk=a.card).update(status="suspended")
        res = a.client.put(f"{API}cards/{a.card}/listing", LISTING, format="json")
        self.assertEqual((res.status_code, res.data["error"]["data"]["reason"]), (403, "suspended"))

    def test_a_card_of_a_suspended_company_is_paused(self):
        a = self.person("a@x.test")
        Workspace.objects.filter(pk=a.ws).update(suspended_at=__import__("django.utils.timezone", fromlist=["now"]).now())
        res = a.client.put(f"{API}cards/{a.card}/listing", LISTING, format="json")
        self.assertEqual((res.status_code, res.data["error"]["data"]["reason"]), (403, "paused"))

    def test_a_banned_owner_cannot_list(self):
        a = self.person("a@x.test")
        self.assertEqual(self.list_card(a)["listed"], True)
        # a banned person is shut out of the endpoints altogether
        a.user_obj.network_banned = True
        a.user_obj.save()
        self.assertEqual(a.client.put(f"{API}cards/{a.card}/listing", LISTING, format="json").status_code, 403)

    def test_industry_is_required_and_checked_and_fields_are_cleaned(self):
        a = self.person("a@x.test")
        url = f"{API}cards/{a.card}/listing"
        self.assertEqual(a.client.put(url, {"listed": True}, format="json").status_code, 400)
        bad = [
            {"industry": "pirates"}, {"city": "x" * 61}, {"country": "ZZZ"}, {"headline": "x" * 121}, {"headline": "<b>hi</b>"},
            {"tags": ["a", "b", "c", "d", "e", "f"]}, {"tags": ["x" * 25]}, {"tags": "ai"}, {"tags": ["bad tag!"]},
        ]
        for body in bad:
            res = a.client.put(url, {**LISTING, **body}, format="json")
            self.assertEqual(res.status_code, 400, body)
        res = a.client.put(url, {**LISTING, "tags": ["AI Tools", "ai-tools", " SaaS "], "headline": "  Hello   world \x00 "}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["tags"], ["ai-tools", "saas"])
        self.assertEqual(CardListing.objects.get(card_id=a.card).headline, "Hello world")

    def test_a_company_card_needs_the_company_setting_and_the_members_own_choice(self):
        owner = self.signup("owner@acme.test", "Olivia Owner")
        ws = self.company(owner, "Acme Ltd")
        member = self.invite(owner, ws, "eve@acme.test", full_name="Eve Employee")
        eve = self.join(member, full_name="Eve Employee")
        eve.card = member["card_id"]
        self.assertEqual(eve.client.post(f"{API}cards/{eve.card}/publish").status_code, 200)
        url = f"{API}cards/{eve.card}/listing"

        res = eve.client.put(url, LISTING, format="json")
        self.assertEqual((res.status_code, res.data["error"]["data"]["reason"]), (403, "company_setting_off"))
        self.assertEqual(eve.client.get(url).data["reason"], "company_setting_off")

        # a manager cannot list the employee's card, only the employee can
        res = owner.client.patch(f"{API}workspaces/{ws}", {"network_discover": True}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIs(res.data["network_discover"], True)
        self.assertEqual(owner.client.put(url, LISTING, format="json").status_code, 404)
        self.assertFalse(CardListing.objects.filter(card_id=eve.card, listed=True).exists())

        self.assertEqual(eve.client.put(url, LISTING, format="json").status_code, 200)
        self.assertTrue(CardListing.objects.get(card_id=eve.card).listed)

        # the manager switching the setting off unlists every card of the company at once
        res = owner.client.patch(f"{API}workspaces/{ws}", {"network_discover": False}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertFalse(CardListing.objects.get(card_id=eve.card).listed)
        self.assertEqual(eve.client.put(url, LISTING, format="json").status_code, 403)

    def test_the_company_setting_is_for_owners_and_admins_audited_and_behind_the_switch(self):
        from operations.models import AuditEvent

        owner = self.signup("owner@acme.test", "Olivia Owner")
        ws = self.company(owner, "Acme Ltd")
        member = self.invite(owner, ws, "eve@acme.test", full_name="Eve Employee")
        eve = self.join(member, full_name="Eve Employee")
        self.assertEqual(eve.client.patch(f"{API}workspaces/{ws}", {"network_discover": True}, format="json").status_code, 403)
        owner.client.patch(f"{API}workspaces/{ws}", {"network_discover": True}, format="json")
        event = AuditEvent.objects.get(workspace_id=ws, action="workspace.network_discover")
        self.assertEqual(event.details, {"enabled": True})
        self.assertIs(owner.client.get(f"{API}workspaces/{ws}").data["network_discover"], True)
        self.switch("off")
        self.assertEqual(owner.client.patch(f"{API}workspaces/{ws}", {"network_discover": False}, format="json").status_code, 404)
        # a personal workspace has no such setting
        self.switch("everyone")
        me = self.person("p@x.test")
        self.assertEqual(me.client.patch(f"{API}workspaces/{me.ws}", {"network_discover": True}, format="json").status_code, 400)

    def test_a_member_who_left_cannot_list_and_drops_out_of_discover(self):
        owner = self.signup("owner@acme.test", "Olivia Owner")
        ws = self.company(owner, "Acme Ltd")
        owner.client.patch(f"{API}workspaces/{ws}", {"network_discover": True}, format="json")
        member = self.invite(owner, ws, "eve@acme.test", full_name="Eve Employee")
        eve = self.join(member, full_name="Eve Employee")
        eve.card = member["card_id"]
        eve.client.post(f"{API}cards/{eve.card}/publish")
        eve.client.put(f"{API}cards/{eve.card}/listing", LISTING, format="json")
        viewer = self.person("v@x.test")
        self.assertEqual(viewer.client.get(API + "discover").data["total"], 1)
        from workspaces.models import Member

        Member.objects.filter(pk=member["id"]).update(status="suspended")
        self.assertEqual(viewer.client.get(API + "discover").data["total"], 0)


class DiscoverTests(NetworkCase):
    def setUp(self):
        super().setUp()
        self.viewer = self.person("viewer@x.test", "Vera Viewer")
        self.ada = self.person("ada@x.test", "Ada Lovelace", title="Engineer", company="Analytical Ltd")
        self.omar = self.person("omar@x.test", "Omar Haddad", title="Architect", company="Gulf Build")
        self.list_card(self.ada, industry="technology", city="Doha", country="QA", headline="Compilers and engines", tags=["math"])
        self.list_card(self.omar, industry="construction", city="Dubai", country="AE", headline="Towers, bridges", tags=["civil"])

    def ids(self, **params):
        res = self.viewer.client.get(API + "discover", params)
        self.assertEqual(res.status_code, 200, res.content)
        return [r["card_id"] for r in res.data["results"]]

    def test_the_list_has_no_private_data_and_the_documented_shape(self):
        res = self.viewer.client.get(API + "discover", {"tab": "all"})
        self.assertEqual(res.data["total"], 2)
        self.assertEqual(set(res.data), {"results", "total", "page", "page_size", "has_more"})
        row = next(r for r in res.data["results"] if r["card_id"] == self.ada.card)
        self.assertEqual(
            set(row),
            {"card_id", "slug", "public_url", "name", "title", "company", "photo_url", "headline", "industry", "city", "country", "tags", "verified",
             "trending_rank", "connected", "listed_at", "is_you"},
        )
        self.assertEqual((row["name"], row["connected"], row["trending_rank"], row["is_you"]), ("Ada Lovelace", "none", None, False))
        text = str(res.data)
        self.assertNotIn("ada@x.test", text)
        self.assertNotIn("email", text)

    def test_only_listed_cards_show_and_you_see_your_own_marked(self):
        self.list_card(self.viewer)
        self.assertEqual(sorted(self.ids()), sorted([self.ada.card, self.omar.card, self.viewer.card]))
        rows = self.viewer.client.get(API + "discover", {"tab": "all"}).data["results"]
        self.assertEqual({r["card_id"]: r["is_you"] for r in rows}, {self.ada.card: False, self.omar.card: False, self.viewer.card: True})
        self.ada.client.put(f"{API}cards/{self.ada.card}/listing", {"listed": False}, format="json")
        self.assertEqual(sorted(self.ids()), sorted([self.omar.card, self.viewer.card]))

    def test_filters(self):
        self.assertEqual(self.ids(industry="construction"), [self.omar.card])
        self.assertEqual(self.ids(city="doha"), [self.ada.card])
        self.assertEqual(self.ids(country="ae"), [self.omar.card])
        self.assertEqual(self.ids(industry="legal"), [])

    def test_search_matches_name_title_company_headline_and_tags(self):
        for q, expected in (("lovelace", [self.ada.card]), ("ARCHITECT", [self.omar.card]), ("gulf", [self.omar.card]), ("compilers", [self.ada.card]),
                            ("civil", [self.omar.card]), ("bridges towers", [self.omar.card]), ("nothing-here", [])):
            self.assertEqual(self.ids(q=q), expected, q)

    def test_search_is_arabic_normalised(self):
        arabic = self.person("sara@x.test", "سارة الأحمد", title="مهندسة", company="شركة أحمد")
        self.list_card(arabic, headline="تصميم إنشائي", tags=["هندسة"])
        self.assertEqual(self.ids(q="الاحمد"), [arabic.card])  # without the hamza
        self.assertEqual(self.ids(q="انشائي"), [arabic.card])  # headline spelled without the hamza
        self.assertEqual(self.ids(q="هندسه"), [arabic.card])  # ta marbuta spelled with ha, matched through the tag

    def test_blocks_hide_both_ways(self):
        self.viewer.client.post(API + "network/blocks", {"user_id": self.ada.uid}, format="json")
        self.assertEqual(self.ids(), [self.omar.card])
        gone = self.omar.client.post(API + "network/blocks", {"user_id": self.viewer.uid}, format="json")
        self.assertEqual(gone.status_code, 201)
        self.assertEqual(self.ids(), [])
        # Ada sees neither: she was blocked by the viewer, so the viewer's own card is hidden from her too
        self.list_card(self.viewer)
        self.assertNotIn(self.viewer.card, [r["card_id"] for r in self.ada.client.get(API + "discover").data["results"]])

    def test_hidden_banned_paused_and_unpublished_cards_do_not_show(self):
        CardListing.objects.filter(card_id=self.ada.card).update(state="hidden")
        self.assertEqual(self.ids(), [self.omar.card])
        self.omar.user_obj.network_banned = True
        self.omar.user_obj.save()
        self.assertEqual(self.ids(), [])
        CardListing.objects.filter(card_id=self.ada.card).update(state="ok", paused=True)
        self.assertEqual(self.ids(), [])
        CardListing.objects.filter(card_id=self.ada.card).update(paused=False)
        self.ada.client.post(f"{API}cards/{self.ada.card}/unpublish")
        self.assertEqual(self.ids(), [])

    def test_company_cards_need_the_company_setting(self):
        owner = self.signup("owner@acme.test", "Olivia Owner")
        ws = self.company(owner, "Acme Ltd")
        owner.client.patch(f"{API}workspaces/{ws}", {"network_discover": True}, format="json")
        member = self.invite(owner, ws, "eve@acme.test", full_name="Eve Employee")
        eve = self.join(member, full_name="Eve Employee")
        eve.client.post(f"{API}cards/{member['card_id']}/publish")
        self.assertEqual(eve.client.put(f"{API}cards/{member['card_id']}/listing", LISTING, format="json").status_code, 200)
        self.assertIn(member["card_id"], self.ids())
        Workspace.objects.filter(pk=ws).update(network_discover=False)
        self.assertNotIn(member["card_id"], self.ids())

    def test_new_tab_orders_by_listing_time_and_trending_tab_needs_rank(self):
        res = self.viewer.client.get(API + "discover", {"tab": "new"})
        self.assertEqual([r["card_id"] for r in res.data["results"]], [self.omar.card, self.ada.card])
        self.assertEqual(self.ids(tab="trending"), [])

    def test_page_size_is_capped_and_paging_works(self):
        for i in range(5):
            self.list_card(self.person(f"p{i}@x.test", f"Person {i}"))
        res = self.viewer.client.get(API + "discover", {"page_size": 3})
        self.assertEqual((len(res.data["results"]), res.data["page_size"], res.data["has_more"], res.data["total"]), (3, 3, True, 7))
        res2 = self.viewer.client.get(API + "discover", {"page_size": 3, "page": 3})
        self.assertEqual((len(res2.data["results"]), res2.data["has_more"]), (1, False))
        self.assertEqual(self.viewer.client.get(API + "discover", {"page_size": 500}).data["page_size"], 24)
        self.assertEqual(self.viewer.client.get(API + "discover", {"page_size": "x", "page": "y"}).status_code, 200)

    def test_connected_state_is_shown(self):
        self.connect(self.viewer, self.ada)
        self.connect(self.omar, self.viewer)
        rows = {r["card_id"]: r["connected"] for r in self.viewer.client.get(API + "discover").data["results"]}
        self.assertEqual(rows, {self.ada.card: "pending_out", self.omar.card: "pending_in"})
        conn = self.ada.client.get(API + "network/connections", {"status": "pending_in"}).data["results"][0]
        self.ada.client.post(f"{API}network/connections/{conn['id']}/accept")
        rows = {r["card_id"]: r["connected"] for r in self.viewer.client.get(API + "discover").data["results"]}
        self.assertEqual(rows[self.ada.card], "connected")

    def test_query_count_does_not_grow_with_the_page(self):
        def count():
            with CaptureQueriesContext(connection) as ctx:
                res = self.viewer.client.get(API + "discover", {"page_size": 24})
            self.assertEqual(res.status_code, 200)
            return len(ctx.captured_queries), len(res.data["results"])

        few_queries, few_rows = count()
        for i in range(6):
            self.list_card(self.person(f"q{i}@x.test", f"Quentin {i}"))
        many_queries, many_rows = count()
        self.assertGreater(many_rows, few_rows)
        self.assertEqual(few_queries, many_queries, "Discover runs extra queries for every card")
        self.assertLessEqual(many_queries, 14)
