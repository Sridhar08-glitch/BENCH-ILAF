"""Company design packs: the catalogue seed, the public list, who may put a pack on a card, how cards fall back when a pack is switched
off, locked templates, and the staff area (approval, kill switch, grants, audit)."""
import json
import uuid

from django.core.management import call_command
from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from packs.models import CompanyPack, PackDesign, PackGrant
from packs.services import can_use_pack
from security.models import VerifiedDomain
from staff.models import StaffAuditEvent
from workspaces.models import Member, Workspace

from .base import API, BIG_RATES
from .bo_base import BackOfficeCase

LIST = API + "company-packs"
APPROVAL = "Written approval from the brand owner, ref 2026-114."


class PackCase(BackOfficeCase):
    """The back office set-up (staff people, a company with an owner and a published card) with the packs seeded."""

    def setUp(self):
        super().setUp()
        call_command("seed_company_packs", verbosity=0)
        # The catalogue marks delivered designs ready; these tests assume a clean start, so each one switches readiness on itself.
        PackDesign.objects.update(ready=False)
        self.anon = APIClient()
        self.eve = self.employee("eve@acme.test", "Eve Employee")

    def employee(self, email, name, role="employee", ws=None):
        ws = ws or self.ws
        member = self.invite(self.owner, ws, email, full_name=name, role=role)
        person = self.join(member, full_name=name)
        person.card_id = member["card_id"]
        person.member_id = member["id"]
        return person

    def go_live(self, slug="ooredoo", keys=("chat",), domains=None, note=APPROVAL):
        """Switch a pack on in the data (the staff endpoint has its own tests): approved, with the given designs ready."""
        from django.utils import timezone

        pack = CompanyPack.objects.get(slug=slug)
        pack.enabled, pack.approval_note, pack.approved_at = True, note, timezone.now()
        if domains is not None:
            pack.domains = domains
        pack.save()
        PackDesign.objects.filter(pack=pack, key__in=keys).update(ready=True)
        return pack

    def grant(self, slug="ooredoo", ws=None):
        return PackGrant.objects.create(pack=CompanyPack.objects.get(slug=slug), workspace_id=ws or self.ws)

    def verify_domain(self, domain, ws=None, status="verified"):
        return VerifiedDomain.objects.create(workspace_id=ws or self.ws, domain=domain, status=status)

    def listing(self, client=None, **params):
        res = (client or self.anon).get(LIST, params)
        self.assertEqual(res.status_code, 200, res.content)
        return {p["slug"]: p for p in res.data["packs"]}

    def patch_card(self, person, body, card_id=None):
        return person.client.patch(f"{API}cards/{card_id or self.card['id']}", {"design": body}, format="json")

    def public(self, code):
        res = self.anon.get(f"{API}public/cards/{code}")
        self.assertEqual(res.status_code, 200, res.content)
        return res.data["card"]


# ---------------------------------------------------------------- the catalogue and the seed
class SeedTests(PackCase):
    def test_the_seed_makes_eleven_companies_switched_off_with_designs_not_ready(self):
        self.assertEqual(CompanyPack.objects.count(), 11)
        self.assertEqual(PackDesign.objects.count(), 69)
        self.assertFalse(CompanyPack.objects.filter(enabled=True).exists())
        self.assertFalse(PackDesign.objects.filter(ready=True).exists())  # reset in setUp
        # A fresh seed takes readiness from the catalogue (designs whose files were delivered).
        import json
        from pathlib import Path

        catalogue = json.loads((Path(__file__).resolve().parent.parent / "packs" / "catalogue.json").read_text(encoding="utf-8"))
        expected = {(c["slug"], d["key"]) for c in catalogue["packs"] for d in c["designs"] if d.get("ready")}
        PackDesign.objects.all().delete()
        CompanyPack.objects.all().delete()
        call_command("seed_company_packs", verbosity=0)
        self.assertEqual({(d.pack.slug, d.key) for d in PackDesign.objects.filter(ready=True).select_related("pack")}, expected)
        self.assertEqual(PackDesign.objects.filter(pack__slug="qatar-airways").count(), 19)
        self.assertEqual(
            set(PackDesign.objects.filter(pack__slug="qatar-airways").values_list("key", flat=True)),
            {
                "route", "orbit", "postcards", "globe", "board", "horizon", "boardingpass", "routemap", "window", "tag", "radar", "foil",
                "cockpit", "passport", "signs", "aerial", "cabin", "worldclock", "carousel",
            },
        )
        for pack in CompanyPack.objects.exclude(slug="qatar-airways"):
            self.assertEqual(pack.designs.count(), 5, pack.slug)
        airways = CompanyPack.objects.get(slug="qatar-airways")
        self.assertEqual((airways.colors["primary"], airways.colors["secondary"]), ("#5C0632", "#505967"))
        self.assertEqual(airways.logo_file, "logo.svg")
        self.assertEqual(airways.domains, [])

    def test_the_catalogue_file_is_complete(self):
        from pathlib import Path

        data = json.loads((Path(__file__).resolve().parent.parent / "packs" / "catalogue.json").read_text(encoding="utf-8"))["packs"]
        self.assertEqual(
            {p["slug"] for p in data},
            {"qatar-airways", "ooredoo", "qnb", "qatarenergy", "katara-hospitality", "al-jazeera", "bein-media", "woqod", "milaha", "barwa", "qatar-duty-free"},
        )
        for p in data:
            self.assertTrue(p["name_ar"], p["slug"])
            self.assertEqual(set(p["colors"]), {"primary", "secondary", "accent", "ink"})
            for d in p["designs"]:
                self.assertTrue(d["name_ar"] and d["description_ar"] and d["mechanic"], d["key"])

    def test_running_the_seed_again_changes_nothing_and_keeps_staff_edits(self):
        self.go_live("ooredoo", keys=("chat",), domains=["ooredoo.qa"])
        PackDesign.objects.filter(pack__slug="ooredoo", key="tuner").update(enabled=False)
        CompanyPack.objects.filter(slug="ooredoo").update(name="Ooredoo Q.P.S.C.")
        call_command("seed_company_packs", verbosity=0)
        self.assertEqual((CompanyPack.objects.count(), PackDesign.objects.count()), (11, 69))
        pack = CompanyPack.objects.get(slug="ooredoo")
        self.assertTrue(pack.enabled)
        self.assertEqual((pack.domains, pack.approval_note, pack.name), (["ooredoo.qa"], APPROVAL, "Ooredoo Q.P.S.C."))
        self.assertTrue(PackDesign.objects.get(pack=pack, key="chat").ready)
        self.assertFalse(PackDesign.objects.get(pack=pack, key="tuner").enabled)

    def test_reset_meta_refreshes_names_but_never_the_switches(self):
        self.go_live("ooredoo", keys=("chat",), domains=["ooredoo.qa"])
        CompanyPack.objects.filter(slug="ooredoo").update(name="Changed", colors={})
        PackDesign.objects.filter(pack__slug="ooredoo", key="chat").update(name="Changed")
        PackDesign.objects.filter(pack__slug="ooredoo", key="radar").delete()
        call_command("seed_company_packs", "--reset-meta", verbosity=0)
        pack = CompanyPack.objects.get(slug="ooredoo")
        self.assertEqual(pack.name, "Ooredoo")
        self.assertEqual(pack.colors["primary"], "#ED1C24")
        self.assertEqual(pack.designs.count(), 5)  # the missing design is back
        self.assertEqual(PackDesign.objects.get(pack=pack, key="chat").name, "The card that talks")
        self.assertTrue(pack.enabled)
        self.assertEqual(pack.domains, ["ooredoo.qa"])
        self.assertTrue(PackDesign.objects.get(pack=pack, key="chat").ready)


# ---------------------------------------------------------------- the public list
class ListTests(PackCase):
    def test_nothing_is_listed_until_a_pack_is_live_with_a_ready_design(self):
        self.assertEqual(self.listing(), {})
        pack = self.go_live("ooredoo", keys=())  # on, but no design delivered yet
        self.assertEqual(self.listing(), {})
        PackDesign.objects.filter(pack=pack, key="chat").update(ready=True, enabled=False)  # delivered but switched off
        self.assertEqual(self.listing(), {})
        PackDesign.objects.filter(pack=pack, key="chat").update(enabled=True)
        self.assertEqual(set(self.listing()), {"ooredoo"})

    def test_a_pack_that_is_off_or_without_an_approval_is_hidden_even_with_ready_designs(self):
        PackDesign.objects.filter(pack__slug="ooredoo").update(ready=True)
        self.assertEqual(self.listing(), {})
        CompanyPack.objects.filter(slug="ooredoo").update(enabled=True)  # on without a written approval
        self.assertEqual(self.listing(), {})

    def test_only_ready_designs_show_and_the_shape_has_no_personal_data(self):
        self.go_live("ooredoo", keys=("chat", "radar"))
        PackDesign.objects.filter(pack__slug="ooredoo", key="tuner").update(ready=True, enabled=False)
        pack = self.listing()["ooredoo"]
        self.assertEqual(
            set(pack), {"slug", "name", "name_ar", "sector", "logo_url", "colors", "designs", "can_use", "reason"},
        )
        self.assertEqual([d["key"] for d in pack["designs"]], ["chat", "radar"])
        self.assertEqual(pack["logo_url"], "/company-packs/ooredoo/logo.svg")
        self.assertEqual(pack["designs"][0]["url"], "/company-packs/ooredoo/chat.html")
        self.assertEqual(set(pack["designs"][0]), {"key", "name", "name_ar", "description", "description_ar", "mechanic", "url"})
        self.assertEqual(pack["name_ar"], "أوريدو")
        self.assertEqual(pack["colors"]["primary"], "#ED1C24")
        self.assertNotIn("domains", pack)
        self.assertNotIn("approval_note", pack)

    def test_without_a_workspace_can_use_is_null(self):
        self.go_live()
        pack = self.listing()["ooredoo"]
        self.assertEqual((pack["can_use"], pack["reason"]), (None, "signed_out"))
        pack = self.listing(self.owner.client)["ooredoo"]
        self.assertEqual((pack["can_use"], pack["reason"]), (None, "no_workspace"))

    def test_can_use_and_the_reason_for_every_kind_of_person(self):
        self.go_live(domains=["acme.test"])
        ask = {"workspace_id": self.ws}
        got = self.listing(self.anon, **ask)["ooredoo"]
        self.assertEqual((got["can_use"], got["reason"]), (False, "signed_out"))
        stranger = self.signup("stranger@example.com", "Sam Stranger")
        got = self.listing(stranger.client, **ask)["ooredoo"]
        self.assertEqual((got["can_use"], got["reason"]), (False, "not_member"))
        # A member of a company that has neither a grant nor a verified domain of the pack.
        got = self.listing(self.owner.client, **ask)["ooredoo"]
        self.assertEqual((got["can_use"], got["reason"]), (False, "member"))
        self.verify_domain("acme.test", status="pending")  # a claim that is not verified yet does not count
        self.assertEqual(self.listing(self.owner.client, **ask)["ooredoo"]["can_use"], False)
        VerifiedDomain.objects.filter(domain="acme.test").update(status="verified")
        for person in (self.owner, self.eve):
            got = self.listing(person.client, **ask)["ooredoo"]
            self.assertEqual((got["can_use"], got["reason"]), (True, "domain"))
        VerifiedDomain.objects.all().delete()
        self.grant()
        got = self.listing(self.eve.client, **ask)["ooredoo"]
        self.assertEqual((got["can_use"], got["reason"]), (True, "granted"))

    def test_owner_admin_and_employee_may_all_use_a_granted_pack(self):
        self.go_live()
        self.grant()
        admin = self.employee("ada@acme.test", "Ada Admin", role="admin")
        for person in (self.owner, admin, self.eve):
            self.assertTrue(self.listing(person.client, workspace_id=self.ws)["ooredoo"]["can_use"])

    def test_a_suspended_member_and_a_personal_workspace_cannot_use_a_pack(self):
        self.go_live()
        self.grant()
        Member.objects.filter(pk=self.eve.member_id).update(status="suspended")
        self.assertFalse(self.listing(self.eve.client, workspace_id=self.ws)["ooredoo"]["can_use"])
        me = self.signup("solo@example.com", "Sol Solo")
        got = self.listing(me.client, workspace_id=me.ws)["ooredoo"]
        self.assertEqual((got["can_use"], got["reason"]), (False, "not_member"))
        personal = Workspace.objects.get(pk=me.ws)
        PackGrant.objects.create(pack=CompanyPack.objects.get(slug="ooredoo"), workspace=personal)  # even a stray grant does not help
        self.assertFalse(self.listing(me.client, workspace_id=me.ws)["ooredoo"]["can_use"])

    def test_a_bad_or_unknown_workspace_id_is_just_not_a_member(self):
        self.go_live()
        for value in ("nope", str(uuid.uuid4())):
            got = self.listing(self.owner.client, workspace_id=value)["ooredoo"]
            self.assertEqual((got["can_use"], got["reason"]), (False, "not_member"))

    def test_the_queries_do_not_grow_with_the_number_of_packs(self):
        self.go_live("ooredoo")
        with CaptureQueriesContext(connection) as one:
            self.anon.get(LIST)
        self.go_live("qnb", keys=("vault",))
        self.go_live("woqod", keys=("pump",))
        with CaptureQueriesContext(connection) as three:
            self.anon.get(LIST)
        self.assertEqual(len(one), len(three))
        self.assertLessEqual(len(three), 3)
        with CaptureQueriesContext(connection) as signed:
            self.owner.client.get(LIST, {"workspace_id": self.ws})
        self.assertLessEqual(len(signed), 9)

    def test_caching_hints_and_the_throttle(self):
        self.go_live()
        self.assertIn("public", self.anon.get(LIST)["Cache-Control"])
        self.assertIn("private", self.owner.client.get(LIST, {"workspace_id": self.ws})["Cache-Control"])
        with override_settings(ILAF_THROTTLE_RATES={**BIG_RATES, "public_read": "2/min"}):
            from django.core.cache import cache

            cache.clear()
            codes = [APIClient().get(LIST).status_code for _ in range(3)]
        self.assertEqual(codes, [200, 200, 429])


# ---------------------------------------------------------------- putting a pack on a card
class CardTests(PackCase):
    def test_an_entitled_member_sets_a_pack_and_the_normal_design_stays(self):
        self.go_live()
        self.grant()
        self.assertEqual(self.patch_card(self.owner, {"face": 7, "below": 3}).status_code, 200)
        res = self.patch_card(self.owner, {"pack": "ooredoo/chat"})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["design"]["pack"], "ooredoo/chat")
        self.assertEqual((res.data["design"]["face"], res.data["design"]["below"]), (7, 3))
        self.assertEqual(res.data["pack"]["slug"], "ooredoo")
        self.assertEqual(res.data["pack"]["key"], "chat")
        self.assertEqual(res.data["pack"]["url"], "/company-packs/ooredoo/chat.html")
        self.assertEqual(res.data["pack"]["logo_url"], "/company-packs/ooredoo/logo.svg")
        self.assertEqual(set(res.data["pack"]), {"slug", "key", "name", "name_ar", "url", "logo_url", "colors"})
        # Switching back keeps the normal design.
        res = self.patch_card(self.owner, {"pack": None})
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(res.data["pack"])
        self.assertEqual((res.data["design"]["face"], res.data["design"]["pack"]), (7, None))

    def test_an_employee_of_an_entitled_company_uses_it_on_their_own_card(self):
        self.go_live(domains=["acme.test"])
        self.verify_domain("acme.test")
        res = self.patch_card(self.eve, {"pack": "ooredoo/chat"}, card_id=self.eve.card_id)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["pack"]["key"], "chat")

    def test_a_company_without_access_gets_403_pack_not_allowed(self):
        self.go_live(domains=["ooredoo.qa"])  # the pack exists but Acme has no grant and no matching domain
        res = self.patch_card(self.owner, {"pack": "ooredoo/chat"})
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "pack_not_allowed"))
        self.assertEqual(res.data["error"]["message"], "This design is only for employees of Ooredoo.")
        res = self.owner.client.patch(f"{API}cards/{self.card['id']}", {"design": {"pack": "ooredoo/chat"}}, format="json", HTTP_ACCEPT_LANGUAGE="ar")
        self.assertIn("هذا التصميم مخصص لموظفي Ooredoo", res.data["error"]["message"])
        self.verify_domain("ooredoo.qa", status="pending")  # claiming a domain is not owning it
        self.assertEqual(self.patch_card(self.owner, {"pack": "ooredoo/chat"}).status_code, 403)
        self.assertIsNone(self.client_card()["design"]["pack"])

    def test_a_grant_for_another_company_does_not_help(self):
        self.go_live()
        other = self.company_with_owner("boss@other.test", "Other Ltd")
        self.grant(ws=other.company)
        self.assertEqual(self.patch_card(self.owner, {"pack": "ooredoo/chat"}).status_code, 403)

    def test_a_personal_workspace_card_is_refused(self):
        self.go_live()
        me = self.signup("solo@example.com", "Sol Solo")
        self.buy_card(me)
        card = self.owner_card_of(me)
        PackGrant.objects.create(pack=CompanyPack.objects.get(slug="ooredoo"), workspace_id=me.ws)
        res = me.client.patch(f"{API}cards/{card}", {"design": {"pack": "ooredoo/chat"}}, format="json")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "pack_not_allowed"))

    def test_unknown_unready_disabled_and_malformed_designs_are_400_on_design_pack(self):
        self.go_live()
        self.grant()
        for value in ("ooredoo/nope", "nobody/chat", "ooredoo/tuner", "OOREDOO/chat", "ooredoo", "../x/y", 5, ["ooredoo/chat"], {}):
            res = self.patch_card(self.owner, {"pack": value})
            self.assertEqual(res.status_code, 400, value)
            self.assertEqual(res.data["error"]["code"], "validation_error", value)
            self.assertIn("design.pack", res.data["error"]["fields"], value)
        PackDesign.objects.filter(pack__slug="ooredoo", key="chat").update(enabled=False)
        self.assertEqual(self.patch_card(self.owner, {"pack": "ooredoo/chat"}).status_code, 400)
        PackDesign.objects.filter(pack__slug="ooredoo", key="chat").update(enabled=True)
        CompanyPack.objects.filter(slug="ooredoo").update(enabled=False)
        self.assertEqual(self.patch_card(self.owner, {"pack": "ooredoo/chat"}).status_code, 400)

    def test_a_client_flag_cannot_open_a_pack(self):
        self.go_live()
        res = self.patch_card(self.owner, {"pack": "ooredoo/chat", "can_use": True, "entitled": True})
        self.assertEqual(res.status_code, 400)  # unknown design settings are refused
        res = self.owner.client.patch(f"{API}cards/{self.card['id']}", {"design": {"pack": "ooredoo/chat"}, "can_use_pack": True}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_setting_the_pack_to_null_is_always_allowed(self):
        self.go_live()
        self.grant()
        self.patch_card(self.owner, {"pack": "ooredoo/chat"})
        CompanyPack.objects.filter(slug="ooredoo").update(enabled=False)
        PackGrant.objects.all().delete()
        res = self.patch_card(self.owner, {"pack": None})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIsNone(res.data["design"]["pack"])

    def test_saving_the_same_pack_again_is_not_checked_so_an_old_card_can_still_be_edited(self):
        self.go_live()
        self.grant()
        self.patch_card(self.owner, {"pack": "ooredoo/chat"})
        PackGrant.objects.all().delete()
        res = self.patch_card(self.owner, {"pack": "ooredoo/chat", "face": 9})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["design"]["face"], 9)
        self.assertIsNone(res.data["pack"])  # not entitled any more: it shows the normal design

    def test_the_card_list_and_a_new_card_carry_the_pack_field(self):
        res = self.owner.client.get(f"{API}workspaces/{self.ws}/cards")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(all("pack" in c and c["pack"] is None and c["design"]["pack"] is None for c in res.data))

    def client_card(self):
        return self.owner.client.get(f"{API}cards/{self.card['id']}").data

    def owner_card_of(self, person):
        return person.client.get(f"{API}workspaces/{person.ws}/cards").data[0]["id"]


# ---------------------------------------------------------------- what the card shows
class FallbackTests(PackCase):
    def setUp(self):
        super().setUp()
        self.go_live(domains=["acme.test"])
        self.grant()
        self.patch_card(self.owner, {"pack": "ooredoo/chat", "face": 11})

    def shown(self):
        return self.public(self.card["public_code"])

    def test_the_public_card_and_the_owner_payload_show_the_pack(self):
        card = self.shown()
        self.assertEqual(card["pack"]["slug"], "ooredoo")
        self.assertEqual(card["pack"]["url"], "/company-packs/ooredoo/chat.html")
        self.assertEqual(card["pack"]["colors"]["primary"], "#ED1C24")
        self.assertEqual(self.owner.client.get(f"{API}cards/{self.card['id']}").data["pack"]["key"], "chat")

    def test_a_card_without_a_pack_has_pack_null(self):
        self.patch_card(self.owner, {"pack": None})
        self.assertIsNone(self.shown()["pack"])

    def test_switching_the_pack_off_makes_cards_fall_back_and_deletes_nothing(self):
        CompanyPack.objects.filter(slug="ooredoo").update(enabled=False)
        self.assertIsNone(self.shown()["pack"])
        self.assertEqual(self.shown()["design"]["face"], 11)  # the normal design shows
        self.assertEqual(self.client_card()["design"]["pack"], "ooredoo/chat")  # still stored
        CompanyPack.objects.filter(slug="ooredoo").update(enabled=True)
        self.assertIsNotNone(self.shown()["pack"])  # and back on again

    def test_a_design_that_is_not_ready_or_is_disabled_shows_nothing(self):
        PackDesign.objects.filter(pack__slug="ooredoo", key="chat").update(ready=False)
        self.assertIsNone(self.shown()["pack"])
        PackDesign.objects.filter(pack__slug="ooredoo", key="chat").update(ready=True, enabled=False)
        self.assertIsNone(self.shown()["pack"])

    def test_revoking_the_grant_makes_cards_fall_back(self):
        PackGrant.objects.all().delete()
        self.assertIsNone(self.shown()["pack"])
        self.assertIsNone(self.client_card()["pack"])
        self.verify_domain("acme.test")  # the verified domain of the pack gives the access back
        self.assertEqual(self.shown()["pack"]["key"], "chat")
        VerifiedDomain.objects.all().delete()
        self.assertIsNone(self.shown()["pack"])

    def test_a_missing_approval_makes_cards_fall_back(self):
        CompanyPack.objects.filter(slug="ooredoo").update(approval_note="")
        self.assertIsNone(self.shown()["pack"])

    def test_a_pack_value_stored_by_hand_for_a_company_without_access_never_shows(self):
        other = self.company_with_owner("boss@other.test", "Other Ltd")
        card = self.published_card(other, ws=other.company)
        from cards.models import Card

        row = Card.objects.get(pk=card["id"])
        row.design = {**row.design, "pack": "ooredoo/chat"}
        row.save()
        self.assertIsNone(self.public(card["public_code"])["pack"])

    def client_card(self):
        return self.owner.client.get(f"{API}cards/{self.card['id']}").data


# ---------------------------------------------------------------- templates and locks
class TemplateTests(PackCase):
    def setUp(self):
        super().setUp()
        self.go_live()

    def template(self, **body):
        body = {"name": "Ooredoo look", "design": {"face": 5, "pack": "ooredoo/chat"}, "audience": "company", "locked": True, **body}
        return self.owner.client.post(f"{API}workspaces/{self.ws}/design-templates", body, format="json")

    def test_pack_is_one_of_the_template_keys(self):
        from operations.templates import TEMPLATE_KEYS

        self.assertIn("pack", TEMPLATE_KEYS)

    def test_a_template_can_hold_a_pack_only_for_a_company_that_may_use_it(self):
        res = self.template()
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "pack_not_allowed"))
        self.grant()
        res = self.template()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["design"]["pack"], "ooredoo/chat")
        self.assertEqual(self.template(name="Bad", audience="none", locked=False, design={"pack": "ooredoo/nope"}).status_code, 400)

    def test_a_locked_template_with_a_pack_is_the_look_of_the_employee_card(self):
        self.grant()
        self.assertEqual(self.template().status_code, 201)
        res = self.eve.client.get(f"{API}cards/{self.eve.card_id}")
        self.assertEqual(res.data["design"]["pack"], "ooredoo/chat")
        self.assertEqual(res.data["pack"]["key"], "chat")
        self.assertEqual(res.data["design_lock"]["template_name"], "Ooredoo look")
        # The employee cannot take it off, nor swap it.
        res = self.patch_card(self.eve, {"pack": None}, card_id=self.eve.card_id)
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "design_locked"))
        # Published, the public page shows it; once the pack is off it falls back.
        self.eve.client.post(f"{API}cards/{self.eve.card_id}/publish")
        code = self.eve.client.get(f"{API}cards/{self.eve.card_id}").data["public_code"]
        self.assertEqual(self.public(code)["pack"]["slug"], "ooredoo")
        CompanyPack.objects.filter(slug="ooredoo").update(enabled=False)
        self.assertIsNone(self.public(code)["pack"])

    def test_an_older_locked_template_without_a_pack_key_hides_the_cards_own_pack(self):
        from operations.models import DesignTemplate

        self.grant()
        self.patch_card(self.eve, {"pack": "ooredoo/chat"}, card_id=self.eve.card_id)
        self.assertEqual(self.eve.client.get(f"{API}cards/{self.eve.card_id}").data["pack"]["key"], "chat")
        res = self.template(design={"face": 5}, name="Plain")
        self.assertEqual(res.status_code, 201)
        template = DesignTemplate.objects.get(pk=res.data["id"])
        template.design = {k: v for k, v in template.design.items() if k != "pack"}
        template.save()
        from operations.templates import forget

        forget(self.ws)
        self.assertIsNone(self.eve.client.get(f"{API}cards/{self.eve.card_id}").data["pack"])

    def test_apply_to_everyone_puts_the_pack_on_the_cards(self):
        self.grant()
        res = self.template(locked=False)
        self.assertEqual(res.status_code, 201, res.content)
        done = self.owner.client.post(f"{API}workspaces/{self.ws}/design-templates/{res.data['id']}/apply")
        self.assertEqual(done.status_code, 200, done.content)
        self.assertEqual(self.eve.client.get(f"{API}cards/{self.eve.card_id}").data["design"]["pack"], "ooredoo/chat")

    def test_the_brand_design_and_departments_cannot_carry_a_pack(self):
        self.grant()
        res = self.owner.client.patch(f"{API}workspaces/{self.ws}", {"brand": {"design": {"pack": "ooredoo/chat"}}}, format="json")
        self.assertEqual(res.status_code, 400, res.content)
        res = self.owner.client.post(f"{API}workspaces/{self.ws}/departments", {"name": "Sales", "design": {"pack": "ooredoo/chat"}}, format="json")
        self.assertEqual(res.status_code, 400, res.content)


# ---------------------------------------------------------------- the staff area
class StaffTests(PackCase):
    def put(self, slug, body, person=None):
        return (person or self.admin).client.patch(self.url(f"company-packs/{slug}"), body, format="json")

    def pack_audit(self):
        return list(StaffAuditEvent.objects.filter(action__startswith="pack.").order_by("created_at").values_list("action", flat=True))

    def test_only_staff_may_use_the_staff_endpoints(self):
        for client in (self.owner.client, self.eve.client):
            for method, path in (("get", "company-packs"), ("patch", "company-packs/ooredoo"), ("get", "company-packs/ooredoo/grants")):
                res = getattr(client, method)(self.url(path), {}, format="json") if method == "patch" else getattr(client, method)(self.url(path))
                self.assertEqual(res.status_code, 404, (method, path))
        self.assertEqual(self.anon.get(self.url("company-packs")).status_code, 401)

    def test_a_staff_person_without_the_second_step_is_refused(self):
        raw = self.make_staff("late@ilaf.test", "admin", verified=False)
        self.assertEqual(raw.client.get(self.url("company-packs")).status_code, 403)

    def test_roles_read_only_and_support_read_but_only_admin_changes(self):
        for role in ("read_only", "support"):
            person = self.person(role)
            self.assertEqual(person.client.get(self.url("company-packs")).status_code, 200)
            self.assertEqual(self.put("ooredoo", {"name_ar": "x"}, person).status_code, 403)
            self.assertEqual(
                person.client.patch(self.url("company-packs/ooredoo/designs/chat"), {"ready": True}, format="json").status_code, 403
            )
            self.assertEqual(
                person.client.post(self.url("company-packs/ooredoo/grants"), {"workspace_id": self.ws}, format="json").status_code, 403
            )

    def test_the_list_has_every_pack_with_designs_grants_domains_and_approval(self):
        self.go_live("ooredoo", domains=["ooredoo.qa"])
        self.grant()
        res = self.admin.client.get(self.url("company-packs"))
        self.assertEqual(res.status_code, 200)
        packs = {p["slug"]: p for p in res.data["packs"]}
        self.assertEqual(len(packs), 11)
        self.assertFalse(packs["qnb"]["enabled"])
        self.assertEqual(len(packs["qnb"]["designs"]), 5)
        row = packs["ooredoo"]
        self.assertEqual((row["enabled"], row["live"], row["grants"], row["domains"]), (True, True, 1, ["ooredoo.qa"]))
        self.assertEqual(row["approval_note"], APPROVAL)
        self.assertTrue(any(d["key"] == "chat" and d["ready"] for d in row["designs"]))

    def test_switching_on_needs_a_written_approval(self):
        res = self.put("ooredoo", {"enabled": True})
        self.assertEqual((res.status_code, res.data["error"]["code"]), (400, "approval_required"))
        self.assertFalse(CompanyPack.objects.get(slug="ooredoo").enabled)
        res = self.put("ooredoo", {"enabled": True, "approval_note": "   "})
        self.assertEqual(res.status_code, 400)
        res = self.put("ooredoo", {"enabled": True, "approval_note": APPROVAL})
        self.assertEqual(res.status_code, 200, res.content)
        pack = CompanyPack.objects.get(slug="ooredoo")
        self.assertTrue(pack.enabled)
        self.assertEqual((pack.approved_by_id, pack.approval_note), (self.admin.user.id, APPROVAL))
        self.assertIsNotNone(pack.approved_at)
        self.assertEqual(res.data["approved_by"]["email"], "admin@ilaf.test")
        self.assertTrue(res.data["live"])

    def test_a_note_written_earlier_is_enough_and_the_note_can_come_first(self):
        self.assertEqual(self.put("qnb", {"approval_note": APPROVAL}).status_code, 200)
        self.assertFalse(CompanyPack.objects.get(slug="qnb").enabled)
        self.assertIsNone(CompanyPack.objects.get(slug="qnb").approved_at)  # a note alone approves nothing
        self.assertEqual(self.put("qnb", {"enabled": True}).status_code, 200)
        self.assertIsNotNone(CompanyPack.objects.get(slug="qnb").approved_at)

    def test_switching_off_is_always_allowed_and_cards_fall_back(self):
        self.go_live()
        self.grant()
        self.patch_card(self.owner, {"pack": "ooredoo/chat"})
        res = self.put("ooredoo", {"enabled": False})
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(self.public(self.card["public_code"])["pack"])
        self.assertEqual(self.listing(), {})
        # Even a pack whose approval note is gone can be switched off.
        CompanyPack.objects.filter(slug="ooredoo").update(enabled=True, approval_note="")
        self.assertEqual(self.put("ooredoo", {"enabled": False}).status_code, 200)

    def test_every_change_is_in_the_staff_audit_log(self):
        self.put("ooredoo", {"enabled": True, "approval_note": APPROVAL})
        self.put("ooredoo", {"domains": ["ooredoo.qa"], "name_ar": "أوريدو قطر"})
        self.admin.client.patch(self.url("company-packs/ooredoo/designs/chat"), {"ready": True}, format="json")
        self.admin.client.post(self.url("company-packs/ooredoo/grants"), {"workspace_id": self.ws}, format="json")
        self.admin.client.delete(self.url(f"company-packs/ooredoo/grants/{self.ws}"))
        self.put("ooredoo", {"enabled": False})
        self.assertEqual(
            self.pack_audit(), ["pack.enabled", "pack.updated", "pack.design_changed", "pack.granted", "pack.revoked", "pack.disabled"],
        )
        enabled = StaffAuditEvent.objects.get(action="pack.enabled")
        self.assertEqual((enabled.target_type, enabled.target_id, enabled.actor_email), ("pack", "ooredoo", "admin@ilaf.test"))
        self.assertEqual(enabled.details["approval_note"], APPROVAL)
        updated = StaffAuditEvent.objects.get(action="pack.updated")
        self.assertEqual(updated.details["changes"]["domains"], {"from": [], "to": ["ooredoo.qa"]})
        granted = StaffAuditEvent.objects.get(action="pack.granted")
        self.assertEqual(granted.details["workspace_id"], self.ws)
        from staff.views import AUDIT_ACTIONS, category_of

        for action in ("pack.enabled", "pack.disabled", "pack.updated", "pack.design_changed", "pack.granted", "pack.revoked"):
            self.assertIn(action, AUDIT_ACTIONS)
            self.assertEqual(category_of(action), "design")
        listed = self.admin.client.get(self.url("audit"), {"page_size": 50}).data["results"]
        self.assertIn("pack.granted", {e["action"] for e in listed})

    def test_domains_are_checked(self):
        bad = (
            ["Ooredoo.qa"], ["not a domain"], ["a@b.com"], ["http://ooredoo.qa"], "ooredoo.qa", [5], ["localhost"],
            [f"d{i}.example.com" for i in range(21)],
        )
        for value in bad:
            res = self.put("ooredoo", {"domains": value})
            self.assertEqual(res.status_code, 400, value)
            self.assertIn("domains", res.data["error"]["fields"], value)
        res = self.put("ooredoo", {"domains": ["ooredoo.qa", "ooredoo.com", "ooredoo.qa"]})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(CompanyPack.objects.get(slug="ooredoo").domains, ["ooredoo.qa", "ooredoo.com"])
        self.assertEqual(self.put("ooredoo", {"domains": [f"d{i}.example.com" for i in range(20)]}).status_code, 200)

    def test_other_fields_are_checked(self):
        self.assertEqual(self.put("ooredoo", {"colors": {"primary": "red"}}).status_code, 400)
        self.assertEqual(self.put("ooredoo", {"colors": {"primary": "#112233", "x": "#112233"}}).status_code, 400)
        self.assertEqual(self.put("ooredoo", {"logo_file": "../../etc/passwd"}).status_code, 400)
        self.assertEqual(self.put("ooredoo", {"logo_file": "logo.exe"}).status_code, 400)
        self.assertEqual(self.put("ooredoo", {"name": " "}).status_code, 400)
        self.assertEqual(self.put("ooredoo", {"sort_order": -1}).status_code, 400)
        self.assertEqual(self.put("ooredoo", {"enabled": "yes"}).status_code, 400)
        res = self.put("ooredoo", {"colors": {"primary": "#112233"}, "logo_file": "logo.png", "sort_order": 3, "name": "Ooredoo QPSC"})
        self.assertEqual(res.status_code, 200, res.content)
        pack = CompanyPack.objects.get(slug="ooredoo")
        self.assertEqual((pack.colors, pack.logo_file, pack.sort_order, pack.name), ({"primary": "#112233"}, "logo.png", 3, "Ooredoo QPSC"))
        self.assertEqual(res.data["logo_url"], "/company-packs/ooredoo/logo.png")
        self.assertEqual(self.put("nobody", {"name": "x"}).status_code, 404)

    def test_design_switches(self):
        url = self.url("company-packs/ooredoo/designs/chat")
        res = self.admin.client.patch(url, {"ready": True, "enabled": False}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        design = PackDesign.objects.get(pack__slug="ooredoo", key="chat")
        self.assertEqual((design.ready, design.enabled), (True, False))
        self.assertEqual(self.admin.client.patch(url, {"ready": "yes"}, format="json").status_code, 400)
        self.assertEqual(self.admin.client.patch(self.url("company-packs/ooredoo/designs/zzz"), {"ready": True}, format="json").status_code, 404)

    def test_grants_list_add_twice_and_revoke(self):
        base = self.url("company-packs/ooredoo/grants")
        self.assertEqual(self.admin.client.get(base).data, {"grants": []})
        res = self.admin.client.post(base, {"workspace_id": self.ws}, format="json")
        self.assertEqual((res.status_code, res.data["workspace_name"], res.data["source"]), (201, "Acme Ltd", "staff"))
        self.assertEqual(self.admin.client.post(base, {"workspace_id": self.ws}, format="json").status_code, 200)
        self.assertEqual(PackGrant.objects.count(), 1)
        rows = self.admin.client.get(base).data["grants"]
        self.assertEqual((len(rows), rows[0]["granted_by"]), (1, "admin@ilaf.test"))
        self.assertEqual(self.admin.client.delete(f"{base}/{self.ws}").status_code, 204)
        self.assertEqual(self.admin.client.delete(f"{base}/{self.ws}").status_code, 404)
        self.assertEqual(PackGrant.objects.count(), 0)

    def test_a_grant_needs_a_real_company_workspace(self):
        base = self.url("company-packs/ooredoo/grants")
        me = self.signup("solo@example.com", "Sol Solo")
        for value in (me.ws, str(uuid.uuid4()), "nope", None):
            res = self.admin.client.post(base, {"workspace_id": value}, format="json")
            self.assertEqual(res.status_code, 400, value)
            self.assertIn("workspace_id", res.data["error"]["fields"])
        self.assertEqual(PackGrant.objects.count(), 0)

    def test_the_whole_flow_from_seed_to_a_card(self):
        """Staff approve and ready the pack, let the company in, the employee applies it, staff switch it off."""
        self.put("ooredoo", {"enabled": True, "approval_note": APPROVAL})
        self.admin.client.patch(self.url("company-packs/ooredoo/designs/chat"), {"ready": True}, format="json")
        self.assertEqual(self.patch_card(self.eve, {"pack": "ooredoo/chat"}, card_id=self.eve.card_id).status_code, 403)
        self.admin.client.post(self.url("company-packs/ooredoo/grants"), {"workspace_id": self.ws}, format="json")
        self.assertEqual(self.patch_card(self.eve, {"pack": "ooredoo/chat"}, card_id=self.eve.card_id).status_code, 200)
        self.put("ooredoo", {"enabled": False})
        self.assertIsNone(self.eve.client.get(f"{API}cards/{self.eve.card_id}").data["pack"])

    def test_can_use_pack_is_the_one_rule(self):
        self.go_live()
        pack = CompanyPack.objects.get(slug="ooredoo")
        workspace = Workspace.objects.get(pk=self.ws)
        from accounts.models import User

        eve = User.objects.get(email="eve@acme.test")
        self.assertFalse(can_use_pack(eve, workspace, pack))
        self.grant()
        self.assertTrue(can_use_pack(eve, workspace, pack))
        self.assertFalse(can_use_pack(None, workspace, pack))
        self.assertFalse(can_use_pack(self.admin.user, workspace, pack))  # staff are not members: they only preview
        pack.enabled = False
        self.assertFalse(can_use_pack(eve, workspace, pack))
