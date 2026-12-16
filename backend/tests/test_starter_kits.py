"""Starter kits: the sample content of a page style (list, preview, public sample photos) and applying it to a card.

The tests run on a temporary kits folder (settings.STARTER_DIR) with tiny generated photos, never on the shipped kits; one extra
test checks that the shipped kits.json (empty or full) is valid."""
import atexit
import io
import json
import shutil
import tempfile
from pathlib import Path
from unittest import mock

from django.core.files.storage import default_storage
from django.test import SimpleTestCase, override_settings
from PIL import Image
from rest_framework.exceptions import ValidationError as DrfValidationError

from billing import entitlements
from billing.catalogue import BASE_EXTRA_CODE
from billing.models import Extra
from cards.models import Card, CardGalleryImage, CardSection, Product, ProductImage
from cards.starter import apply as apply_module
from cards.starter import kits
from ilaf.design import TOP_COUNT
from ilaf.throttles import api_scope
from operations.models import AuditEvent

from .base import API, ApiTestCase, body, close_response, png_upload
from .ops_base import OpsTestCase

STARTER_TMP = Path(tempfile.mkdtemp(prefix="ilaf-test-starter-"))


def jpeg_bytes(size=(640, 480), color=(180, 70, 30)):
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format="JPEG")
    return buffer.getvalue()


def write_folder(folder, kit_list, photos=("cover-a", "face-a", "prod-a", "prod-b", "prod-c", "gal-a", "gal-b")):
    """A kits folder: assets/<token>.jpg for every photo and kits.json for the kits (keyed by top)."""
    folder = Path(folder)
    (folder / "assets").mkdir(parents=True, exist_ok=True)
    for index, token in enumerate(photos):
        (folder / "assets" / f"{token}.jpg").write_bytes(jpeg_bytes(color=(40 + index * 25, 90, 160)))
    (folder / "kits.json").write_text(json.dumps({str(k["top"]): k for k in kit_list}), encoding="utf-8")
    kits.clear_cache()


def full_kit(top=300, **over):
    kit = {
        "top": top, "name": "Mateo Reyes", "title": "Guitar teacher", "company": "Reyes Guitar School", "address": "Madrid, Spain",
        "bio": "Private and group lessons for every level.",
        "cover": "cover-a", "photo": "face-a",
        "items": [
            {"kind": "Mobile", "value": "+971 50 555 0111"}, {"kind": "WhatsApp", "value": "+971 50 555 0111", "label": "Chat"},
            {"kind": "Email", "value": "mateo@example.com"}, {"kind": "Website", "value": "https://example.com/mateo"},
            {"kind": "Instagram", "value": "https://instagram.com/mateo.guitar"},
        ],
        "products": [
            {"title": "Free first lesson", "description": "30 minutes, any level", "price": 0, "currency": "USD", "badge": "New", "image": "prod-a"},
            {"title": "Monthly pack", "description": "Four lessons", "price": "120", "currency": "USD", "badge": "", "image": "prod-b"},
            {"title": "Sheet music set", "description": "", "price": 18.5, "currency": "USD", "image": None},
        ],
        "gallery": ["gal-a", "gal-b"],
    }
    kit.update(over)
    return kit


def text_only_kit(top=301):
    return {"top": top, "name": "Plain Page", "title": "Sample", "bio": "Only words."}


write_folder(STARTER_TMP, [full_kit(300), text_only_kit(301)])


# Not tearDownModule: Django runs the plain test classes after the database ones, so a module hook would delete the folder before they run.
atexit.register(shutil.rmtree, STARTER_TMP, ignore_errors=True)


@override_settings(STARTER_DIR=STARTER_TMP)
class StarterCase(ApiTestCase):
    def setUp(self):
        super().setUp()
        kits.clear_cache()

    def url(self, card_id, slash=False):
        return f"{API}cards/{card_id}/starter" + ("/" if slash else "")

    def apply(self, person, card_id, body=None, **kw):
        return person.client.post(self.url(card_id), body if body is not None else {"top": 300}, format="json", **kw)

    def legacy_card(self, email="owner@example.com", **fields):
        """A card whose workspace holds a paid legacy plan: every extra is included."""
        person = self.signup(email, "Olivia Owner")
        self.buy(person, "business")
        return person, self.make_card(person, name="Old Name", title="Old title", **fields)["id"]

    def bought_card(self, extras=(), email="buyer@example.com"):
        person = self.signup(email, "Bea Buyer")
        return person, self.buy_card(person, extras)["card_id"]


# ---------------------------------------------------------------- the kits and the public endpoints
class KitReadingTests(StarterCase):
    def test_list_has_every_kit_with_what_it_holds(self):
        person = self.signup()
        for path in ("starter", "starter/"):
            res = person.client.get(API + path)
            self.assertEqual(res.status_code, 200, res.content)
            self.assertEqual([k["top"] for k in res.data["kits"]], [300, 301])
        first, second = res.data["kits"]
        self.assertEqual(first, {
            "top": 300, "name": "Mateo Reyes", "title": "Guitar teacher",
            "has": {"cover": True, "photo": True, "links": 5, "products": 3, "gallery": 2},
        })
        self.assertEqual(second["has"], {"cover": False, "photo": False, "links": 0, "products": 0, "gallery": 0})
        self.assertIn("max-age", res["Cache-Control"])

    def test_detail_previews_one_kit_with_public_picture_addresses(self):
        person = self.signup()
        res = person.client.get(API + "starter/300/")
        self.assertEqual(res.status_code, 200, res.content)
        data = res.data
        self.assertEqual(data["cover_url"], "https://api.test/api/v1/public/starter/cover-a.jpg")
        self.assertEqual(data["photo_url"], "https://api.test/api/v1/public/starter/face-a.jpg")
        self.assertEqual((data["name"], data["company"], data["address"]), ("Mateo Reyes", "Reyes Guitar School", "Madrid, Spain"))
        self.assertEqual(data["links"][1], {"kind": "WhatsApp", "value": "+971 50 555 0111", "label": "Chat"})
        self.assertEqual(data["products"][0], {
            "title": "Free first lesson", "description": "30 minutes, any level", "price": "0.00", "currency": "USD",
            "badge": "New", "image_url": "https://api.test/api/v1/public/starter/prod-a.jpg",
        })
        self.assertEqual(data["products"][2]["price"], "18.50")
        self.assertIsNone(data["products"][2]["image_url"])
        self.assertEqual(data["gallery_urls"], ["https://api.test/api/v1/public/starter/gal-a.jpg", "https://api.test/api/v1/public/starter/gal-b.jpg"])
        plain = person.client.get(API + "starter/301").data
        self.assertEqual((plain["cover_url"], plain["photo_url"], plain["products"], plain["links"], plain["gallery_urls"]), (None, None, [], [], []))

    def test_a_style_without_a_kit_is_not_found_and_anonymous_is_refused(self):
        person = self.signup()
        res = person.client.get(API + "starter/302/")
        self.assertEqual((res.status_code, res.data["error"]["code"]), (404, "not_found"))
        self.assertEqual(self.client_for().get(API + "starter/").status_code, 401)
        self.assertEqual(self.client_for().get(API + "starter/300/").status_code, 401)

    def test_sample_photos_are_public_cached_and_open_to_any_site(self):
        res = self.client_for().get(API + "public/starter/cover-a.jpg")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res["Content-Type"], "image/jpeg")
        self.assertIn("public", res["Cache-Control"])
        self.assertEqual(res["Access-Control-Allow-Origin"], "*")
        data = body(res)
        close_response(res)
        self.assertEqual(data[:3], bytes.fromhex("ffd8ff"))

    def test_a_token_can_never_reach_anything_but_a_sample_photo(self):
        client = self.client_for()
        for path in (
            "public/starter/nothing.jpg", "public/starter/Cover-A.jpg", "public/starter/cover_a.jpg", "public/starter/kits.jpg",
            "public/starter/..%2Fkits.jpg", "public/starter/%2e%2e%2fkits.jpg", "public/starter/cover-a.png", "public/starter/.jpg",
        ):
            self.assertEqual(client.get(API + path).status_code, 404, path)
        (STARTER_TMP / "secret.jpg").write_bytes(jpeg_bytes())
        try:
            self.assertEqual(client.get(API + "public/starter/secret.jpg").status_code, 404)  # outside assets/
        finally:
            (STARTER_TMP / "secret.jpg").unlink()

    def test_the_apply_route_is_a_heavy_write_for_the_throttle(self):
        self.assertEqual(api_scope("POST", "/api/v1/cards/0b4f1f0e-0000-4000-8000-000000000000/starter"), "user_heavy")
        self.assertEqual(api_scope("POST", "/api/v1/cards/0b4f1f0e-0000-4000-8000-000000000000/starter/"), "user_heavy")
        self.assertEqual(api_scope("GET", "/api/v1/starter/"), "user_read")


# ---------------------------------------------------------------- applying
class ApplyTests(StarterCase):
    def test_every_part_lands_on_a_paid_card_and_the_response_is_the_card(self):
        person, cid = self.legacy_card()
        for slash in (False, True):
            res = person.client.post(self.url(cid, slash), {"top": 300}, format="json")
            self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["applied"], {"cover": True, "photo": True, "text": True, "links": 5, "products": 3, "gallery": 2})
        self.assertEqual(res.data["skipped"], {})
        card = res.data["card"]
        self.assertEqual((card["name"], card["title"], card["company"], card["address"]), ("Mateo Reyes", "Guitar teacher", "Reyes Guitar School", "Madrid, Spain"))
        self.assertEqual(card["bio"], "Private and group lessons for every level.")
        self.assertEqual([i["kind"] for i in card["items"]], ["Mobile", "WhatsApp", "Email", "Website", "Instagram"])
        self.assertEqual(card["items"][1]["label"], "Chat")
        self.assertTrue(card["cover_url"].startswith("https://api.test/media/covers/") and card["cover_url"].endswith(".jpg"))
        self.assertTrue(card["photo_url"].startswith("https://api.test/media/cards/") and card["photo_url"].endswith(".jpg"))
        # applying again replaces, it never doubles
        db = Card.objects.get(pk=cid)
        self.assertEqual((db.items.count(), db.products.count(), db.gallery_images.count()), (5, 3, 2))
        self.assertEqual(db.sections.filter(kind="products").count(), 1)
        self.assertEqual(db.sections.filter(kind="gallery").count(), 1)
        self.assertTrue(db.sections.get(kind="products").on and db.sections.get(kind="gallery").on)
        products = list(db.products.all())
        self.assertEqual([p.title for p in products], ["Free first lesson", "Monthly pack", "Sheet music set"])
        self.assertEqual([str(p.price) for p in products], ["0.00", "120.00", "18.50"])
        self.assertEqual((products[0].badge, products[1].currency), ("New", "USD"))
        self.assertEqual({p.section_id for p in products}, {db.sections.get(kind="products").id})
        self.assertEqual([p.images.count() for p in products], [1, 1, 0])
        self.assertTrue(default_storage.exists(products[0].images.first().image.name))

    def test_replace_semantics_and_only_the_parts_asked_for_change(self):
        person, cid = self.legacy_card()
        client = person.client
        client.patch(f"{API}cards/{cid}", {"items": [{"kind": "Mobile", "value": "+971 50 999 0000"}, {"kind": "Email", "value": "old@example.com"}]}, format="json")
        section = client.post(f"{API}cards/{cid}/sections", {"kind": "products", "data": {"title": "My shop"}}, format="json").data
        old = client.post(f"{API}cards/{cid}/products", {"title": "Old thing", "price": 5, "section_id": section["id"]}, format="json").data
        client.post(f"{API}cards/{cid}/products/{old['id']}/image", {"file": png_upload()}, format="multipart")
        old_file = Product.objects.get(pk=old["id"]).images.first().image.name
        self.assertTrue(default_storage.exists(old_file))
        client.post(f"{API}cards/{cid}/cover", {"file": png_upload()}, format="multipart")
        old_cover = Card.objects.get(pk=cid).cover.name
        self.assertTrue(old_cover)

        res = self.apply(person, cid, {"top": 300, "parts": ["links", "products"]})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["applied"], {"links": 5, "products": 3})
        db = Card.objects.get(pk=cid)
        self.assertEqual([i.kind for i in db.items.all()], ["Mobile", "WhatsApp", "Email", "Website", "Instagram"])
        self.assertFalse(db.items.filter(value="old@example.com").exists())
        self.assertEqual(db.name, "Old Name")  # text, photo, cover and gallery were not asked for
        self.assertEqual(db.cover.name, old_cover)
        self.assertFalse(Product.objects.filter(pk=old["id"]).exists())
        self.assertFalse(default_storage.exists(old_file), "the picture of a replaced product is removed from storage")
        self.assertEqual(db.sections.filter(kind="products").count(), 1)
        self.assertEqual(db.sections.get(kind="products").id.hex, section["id"].replace("-", ""))
        self.assertEqual(db.products.count(), 3)

        res = self.apply(person, cid, {"top": 300, "parts": ["cover", "text"]})
        self.assertEqual(res.data["applied"], {"cover": True, "text": True})
        db = Card.objects.get(pk=cid)
        self.assertNotEqual(db.cover.name, old_cover)
        self.assertFalse(default_storage.exists(old_cover), "the replaced cover is removed from storage")
        self.assertTrue(default_storage.exists(db.cover.name))
        self.assertEqual(db.name, "Mateo Reyes")

    def test_a_part_the_kit_has_nothing_for_leaves_the_card_alone(self):
        person, cid = self.legacy_card()
        self.apply(person, cid)
        res = self.apply(person, cid, {"top": 301})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["applied"], res.data["skipped"]), ({"text": True}, {}))
        db = Card.objects.get(pk=cid)
        self.assertEqual((db.name, db.title, db.company, db.address), ("Plain Page", "Sample", "", ""))
        self.assertEqual((db.items.count(), db.products.count(), db.gallery_images.count()), (5, 3, 2))
        self.assertTrue(db.cover and db.photo)

    def test_validation_and_unknown_styles(self):
        person, cid = self.legacy_card()
        for body in ({}, {"top": None}, {"top": "300"}, {"top": True}, {"top": 3.5}):
            res = self.apply(person, cid, body)
            self.assertEqual(res.status_code, 400, body)
            self.assertIn("top", res.data["error"]["fields"])
        for parts in ([], "cover", ["nothing"], ["cover", 5], {"cover": True}):
            res = self.apply(person, cid, {"top": 300, "parts": parts})
            self.assertEqual(res.status_code, 400, parts)
            self.assertIn("parts", res.data["error"]["fields"])
        res = self.apply(person, cid, {"top": 399})
        self.assertEqual((res.status_code, res.data["error"]["code"]), (404, "not_found"))
        res = person.client.post(self.url(cid), "text", format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Card.objects.get(pk=cid).name, "Old Name")
        res = self.apply(person, cid, {"top": 300, "parts": ["text", "text", "text"]})
        self.assertEqual(res.data["applied"], {"text": True})

    def test_other_people_and_anonymous_are_refused(self):
        person, cid = self.legacy_card()
        stranger = self.signup("stranger@example.com", "Stranger")
        self.assertEqual(self.apply(stranger, cid).status_code, 404)
        self.assertEqual(self.client_for().post(self.url(cid), {"top": 300}, format="json").status_code, 401)
        self.assertEqual(Card.objects.get(pk=cid).name, "Old Name")
        self.assertEqual(person.client.post(f"{API}cards/00000000-0000-4000-8000-000000000000/starter", {"top": 300}, format="json").status_code, 404)


# ---------------------------------------------------------------- plans, extras and limits
class PlanAndLimitTests(StarterCase):
    def test_a_free_trial_card_gets_the_free_parts_and_is_told_to_upgrade_for_the_rest(self):
        person = self.signup("trial@example.com", "Tina Trial")
        cid = self.make_card(person)["id"]
        res = self.apply(person, cid)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["applied"], {"cover": True, "photo": True, "text": True, "links": 5})
        self.assertEqual(res.data["skipped"], {"products": "plan_required", "gallery": "plan_required"})
        self.assertEqual((Product.objects.count(), CardGalleryImage.objects.count(), CardSection.objects.count()), (0, 0, 0))

    def test_a_paid_card_without_the_extras_is_told_which_extra_it_lacks(self):
        person, cid = self.bought_card([])
        res = self.apply(person, cid)
        self.assertEqual(res.data["applied"], {"cover": True, "photo": True, "text": True, "links": 5})
        self.assertEqual(res.data["skipped"], {"products": "extra_required", "gallery": "extra_required"})
        self.assertEqual(Product.objects.count(), 0)

    def test_with_one_extra_only_that_part_is_applied(self):
        person, cid = self.bought_card(["products"], email="p@example.com")
        res = self.apply(person, cid)
        self.assertEqual(res.data["applied"], {"cover": True, "photo": True, "text": True, "links": 5, "products": 3})
        self.assertEqual(res.data["skipped"], {"gallery": "extra_required"})
        person, cid = self.bought_card(["gallery"], email="g@example.com")
        res = self.apply(person, cid)
        self.assertEqual(res.data["applied"], {"cover": True, "photo": True, "text": True, "links": 5, "gallery": 2})
        self.assertEqual(res.data["skipped"], {"products": "extra_required"})

    def test_the_page_styles_switch_off_skips_the_rich_parts(self):
        from staff import flags
        from staff.models import FeatureFlag

        person, cid = self.legacy_card()
        FeatureFlag.objects.create(key="page_styles", state="off")
        flags.clear_cache()
        res = self.apply(person, cid)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["skipped"], {"products": "feature_unavailable", "gallery": "feature_unavailable"})
        self.assertEqual(set(res.data["applied"]), {"cover", "photo", "text", "links"})

    def test_the_button_limit_cuts_the_links_and_says_so(self):
        person, cid = self.bought_card([])
        Extra.objects.filter(code=BASE_EXTRA_CODE).update(limit_value=3)
        card = Card.objects.get(pk=cid)
        self.assertEqual(entitlements.limit_for(card, "buttons"), 3)
        res = self.apply(person, cid, {"top": 300, "parts": ["links"]})
        self.assertEqual((res.data["applied"], res.data["skipped"]), ({"links": 3}, {"links": "limit"}))
        self.assertEqual([i.kind for i in card.items.all()], ["Mobile", "WhatsApp", "Email"])
        Extra.objects.filter(code=BASE_EXTRA_CODE).update(limit_value=1)
        card.items.all().delete()
        self.assertEqual(self.apply(person, cid, {"top": 300, "parts": ["links"]}).data["applied"], {"links": 1})

    def test_the_product_and_picture_limits_cut_what_fits_and_say_so(self):
        person, cid = self.bought_card(["products", "gallery"])
        Extra.objects.filter(code="products").update(limit_value=2)
        Extra.objects.filter(code="gallery").update(limit_value=1)
        card = Card.objects.get(pk=cid)
        self.assertEqual((entitlements.limit_for(card, "products"), entitlements.limit_for(card, "photos")), (2, 1))
        res = self.apply(person, cid, {"top": 300, "parts": ["products", "gallery"]})
        self.assertEqual(res.data["applied"], {"products": 2, "gallery": 1})
        self.assertEqual(res.data["skipped"], {"products": "limit", "gallery": "limit"})
        self.assertEqual([p.title for p in card.products.all()], ["Free first lesson", "Monthly pack"])
        Extra.objects.filter(code="products").update(limit_value=0)
        res = self.apply(person, cid, {"top": 300, "parts": ["products"]})
        self.assertEqual((res.data["applied"], res.data["skipped"]), ({}, {"products": "limit"}))
        self.assertEqual(card.products.count(), 2, "a part that does not fit leaves the old products alone")

    def test_a_card_with_every_section_slot_taken_skips_the_section_it_cannot_make(self):
        person, cid = self.legacy_card()
        card = Card.objects.get(pk=cid)
        for index, kind in enumerate(("hours", "map", "team", "event", "video", "booking", "products", "products")):
            CardSection.objects.create(card=card, kind=kind, order=index)
        # eight sections of every other kind are there; the gallery would be the ninth
        res = self.apply(person, cid, {"top": 300, "parts": ["gallery"]})
        self.assertEqual((res.data["applied"], res.data["skipped"]), ({}, {"gallery": "limit"}))
        self.assertEqual(card.gallery_images.count(), 0)


# ---------------------------------------------------------------- when a part fails
class FailureTests(StarterCase):
    def test_a_part_that_fails_keeps_nothing_of_itself_and_the_others_still_apply(self):
        person, cid = self.legacy_card()
        old = person.client.post(f"{API}cards/{cid}/products", {"title": "Old thing", "price": 5}, format="json").data
        real = apply_module.process_jpeg
        calls = []

        def second_picture_fails(upload, px, prefix):
            calls.append(prefix)
            if len(calls) == 2:
                raise DrfValidationError({"file": ["That file is not a valid image."]})
            return real(upload, px, prefix)

        before = set(default_storage.listdir("products")[1]) if default_storage.exists("products") else set()
        with mock.patch("cards.starter.apply.process_jpeg", side_effect=second_picture_fails):
            res = self.apply(person, cid, {"top": 300, "parts": ["text", "products"]})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["applied"], res.data["skipped"]), ({"text": True}, {"products": "failed"}))
        card = Card.objects.get(pk=cid)
        self.assertEqual(card.name, "Mateo Reyes")
        self.assertEqual([str(p.id) for p in card.products.all()], [old["id"]], "the old products are still there")
        self.assertEqual(ProductImage.objects.count(), 0)
        after = set(default_storage.listdir("products")[1]) if default_storage.exists("products") else set()
        self.assertEqual(after, before, "the picture written before the failure was removed")

    def test_an_unexpected_error_undoes_the_whole_call_and_its_files(self):
        person, cid = self.legacy_card()
        before = set(default_storage.listdir("covers")[1]) if default_storage.exists("covers") else set()
        with mock.patch("cards.starter.apply.replace_items", side_effect=RuntimeError("boom")):
            with self.assertRaises(RuntimeError):
                self.apply(person, cid, {"top": 300, "parts": ["cover", "text", "links"]})
        card = Card.objects.get(pk=cid)
        self.assertEqual((card.name, bool(card.cover)), ("Old Name", False))
        after = set(default_storage.listdir("covers")[1]) if default_storage.exists("covers") else set()
        self.assertEqual(after, before)

    def test_a_photo_that_cannot_be_read_fails_that_part_only(self):
        person, cid = self.legacy_card()
        with mock.patch("cards.starter.kits.read_asset", side_effect=kits.KitError("gone")):
            res = self.apply(person, cid, {"top": 300, "parts": ["cover", "text"]})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.data["applied"], res.data["skipped"]), ({"text": True}, {"cover": "failed"}))


# ---------------------------------------------------------------- companies
@override_settings(STARTER_DIR=STARTER_TMP)
class CompanyRuleTests(OpsTestCase):
    def setUp(self):
        super().setUp()
        kits.clear_cache()
        self.bob = self.add("bob@example.com", "Bob Builder")
        self.url_ = f"{API}cards/{self.bob.card_id}/starter"

    def rules(self, **body):
        res = self.owner.client.patch(self.url("field-rules"), body, format="json")
        self.assertEqual(res.status_code, 200, res.content)

    def apply_as(self, who, body=None):
        return who.client.post(self.url_, body or {"top": 300}, format="json")

    def test_without_rules_an_employee_gets_everything_on_a_company_card(self):
        res = self.apply_as(self.bob)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["applied"], {"cover": True, "photo": True, "text": True, "links": 5, "products": 3, "gallery": 2})
        self.assertEqual(res.data["skipped"], {})

    def test_locked_and_approval_fields_are_left_alone_without_a_change_request(self):
        from operations.models import ChangeRequest

        for permission in ("locked", "approval"):
            self.rules(title=permission, photo="free", button_add="free")
            res = self.apply_as(self.bob)
            self.assertEqual(res.data["skipped"].get("text"), "locked", permission)
            self.assertNotIn("text", res.data["applied"])
        self.assertEqual(ChangeRequest.objects.count(), 0, "applying a kit never asks an admin for anything")
        self.assertNotEqual(Card.objects.get(pk=self.bob.card_id).name, "Mateo Reyes")
        photo_before = Card.objects.get(pk=self.bob.card_id).photo.name
        self.rules(title="free", photo="locked")
        res = self.apply_as(self.bob)
        self.assertEqual(res.data["skipped"], {"photo": "locked"})
        self.assertEqual(set(res.data["applied"]), {"cover", "text", "links", "products", "gallery"})
        self.assertEqual(Card.objects.get(pk=self.bob.card_id).photo.name, photo_before, "a locked photo is left as it is")

    def test_button_rules_mandatory_buttons_allowed_kinds_and_banned_links(self):
        self.rules(button_add="locked")
        res = self.apply_as(self.bob, {"top": 300, "parts": ["links"]})
        self.assertEqual((res.data["applied"], res.data["skipped"]), ({}, {"links": "locked"}))
        self.rules(button_add="free", mandatory_buttons=[{"kind": "Website", "value": "https://acme.example/", "label": "Acme"}])
        res = self.apply_as(self.bob, {"top": 300, "parts": ["links"]})
        self.assertEqual(res.data["skipped"], {"links": "locked"})
        self.rules(mandatory_buttons=[], allowed_kinds=["Mobile", "Email"])
        res = self.apply_as(self.bob, {"top": 300, "parts": ["links"]})
        self.assertEqual((res.data["applied"], res.data["skipped"]), ({"links": 2}, {}))
        self.assertEqual([i.kind for i in Card.objects.get(pk=self.bob.card_id).items.all()], ["Mobile", "Email"])
        self.rules(allowed_kinds=None, banned_domains=["instagram.com"])
        res = self.apply_as(self.bob, {"top": 300, "parts": ["links"]})
        self.assertEqual(res.data["applied"], {"links": 4})
        self.assertNotIn("Instagram", [i.kind for i in Card.objects.get(pk=self.bob.card_id).items.all()])

    def test_the_company_extras_rule_keeps_products_and_gallery_off(self):
        self.rules(extras="none")
        res = self.apply_as(self.bob)
        self.assertEqual(res.data["skipped"], {"products": "feature_unavailable", "gallery": "feature_unavailable"})
        self.rules(extras="some", extra_kinds=["gallery"])
        res = self.apply_as(self.bob)
        self.assertEqual(res.data["skipped"], {"products": "feature_unavailable"})
        self.assertEqual(res.data["applied"]["gallery"], 2)

    def test_an_owner_applying_to_an_employees_card_is_not_held_to_the_rules(self):
        self.rules(title="locked", photo="locked", button_add="locked")
        res = self.apply_as(self.owner)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["applied"], {"cover": True, "photo": True, "text": True, "links": 5, "products": 3, "gallery": 2})

    def test_a_suspended_card_is_refused_to_the_employee_but_not_to_a_manager(self):
        Card.objects.filter(pk=self.bob.card_id).update(status="suspended")
        res = self.apply_as(self.bob)
        self.assertEqual((res.status_code, res.data["error"]["code"]), (403, "forbidden"))
        self.assertNotEqual(Card.objects.get(pk=self.bob.card_id).name, "Mateo Reyes")
        self.assertEqual(self.apply_as(self.owner).status_code, 200)

    def test_an_employee_cannot_reach_another_employees_card(self):
        eve = self.add("eve@example.com", "Eve Employee")
        self.assertEqual(eve.client.post(self.url_, {"top": 300}, format="json").status_code, 404)

    def test_the_company_audit_log_records_what_was_applied(self):
        self.apply_as(self.bob, {"top": 300, "parts": ["text", "links"]})
        event = AuditEvent.objects.filter(action="card.updated").latest("created_at")
        self.assertEqual(event.target_id, str(self.bob.card_id))
        self.assertEqual(event.details, {"fields": ["links", "text"], "via": "starter_kit", "top": 300})
        count = AuditEvent.objects.filter(action="card.updated").count()
        self.apply_as(self.bob, {"top": 301, "parts": ["cover"]})  # nothing to apply: nothing to log
        self.assertEqual(AuditEvent.objects.filter(action="card.updated").count(), count)


# ---------------------------------------------------------------- checking kits
class KitValidationTests(SimpleTestCase):
    def check(self, **over):
        with override_settings(STARTER_DIR=STARTER_TMP):
            kits.clear_cache()
            return kits.validate_kit(str(over.get("top", 300)), full_kit(**over))

    def refused(self, fragment, **over):
        with override_settings(STARTER_DIR=STARTER_TMP):
            kits.clear_cache()
            with self.assertRaises(kits.KitError) as caught:
                kits.validate_kit(str(over.get("top", 300)), full_kit(**over))
        self.assertIn(fragment, str(caught.exception))

    def test_a_good_kit_is_tidied(self):
        kit = self.check(name="  Mateo Reyes ", products=[{"title": "x", "price": "5"}])
        self.assertEqual(kit["name"], "Mateo Reyes")
        self.assertEqual(kit["products"], [{"title": "x", "description": "", "price": "5.00", "currency": "USD", "badge": "", "image": None}])

    def test_every_limit_of_the_app_is_enforced(self):
        self.refused("name is required", name="")
        self.refused("120", name="x" * 121)
        self.refused("120", title="x" * 121)
        self.refused("300", address="x" * 301)
        self.refused("300", bio="x" * 301)
        self.refused("top must be", top=0)
        self.refused("top must be", top=TOP_COUNT + 1)
        self.refused("top must be", top=True)
        self.refused("at most", items=[{"kind": "Mobile", "value": "+971 50 555 0111"}] * (kits.MAX_KIT_ITEMS + 1))
        self.refused("at most", products=[{"title": "x", "price": 1}] * (kits.MAX_KIT_PRODUCTS + 1))
        self.refused("at most", gallery=["gal-a"] * 10)
        self.refused("kind", items=[{"kind": "Fax", "value": "1"}])
        self.refused("kind", items=[{"kind": "DownloadFile", "value": "https://x.test/a.pdf"}])
        self.refused("value", items=[{"kind": "Email", "value": "not an email"}])
        self.refused("value", items=[{"kind": "Website", "value": "javascript:alert(1)"}])
        self.refused("value is required", items=[{"kind": "Mobile", "value": " "}])
        self.refused("label", items=[{"kind": "Mobile", "value": "+971 50 555 0111", "label": "x" * 41}])
        self.refused("title is required", products=[{"title": "", "price": 1}])
        self.refused("80", products=[{"title": "x" * 81, "price": 1}])
        self.refused("300", products=[{"title": "x", "price": 1, "description": "x" * 301}])
        self.refused("20", products=[{"title": "x", "price": 1, "badge": "x" * 21}])
        self.refused("price", products=[{"title": "x", "price": -1}])
        self.refused("price", products=[{"title": "x", "price": "free"}])
        self.refused("currency", products=[{"title": "x", "price": 1, "currency": "US"}])

    def test_pictures_must_be_real_jpeg_files_named_by_a_clean_token(self):
        self.refused("no sample photo", cover="missing")
        self.refused("not a photo token", cover="../kits")
        self.refused("not a photo token", photo="Cover-A")
        self.refused("not a photo token", products=[{"title": "x", "price": 1, "image": "a b"}])
        self.refused("gallery.1", gallery=["gal-a", "missing"])
        (STARTER_TMP / "assets" / "notjpeg.jpg").write_bytes(b"\x89PNG\r\n\x1a\nnope")
        try:
            self.refused("not a JPEG", cover="notjpeg")
        finally:
            (STARTER_TMP / "assets" / "notjpeg.jpg").unlink()

    def test_unknown_keys_are_refused(self):
        self.refused("unknown keys", colour="red")
        self.refused("unknown keys", items=[{"kind": "Mobile", "value": "+971 50 555 0111", "on": False}])
        self.refused("unknown keys", products=[{"title": "x", "price": 1, "stock": 3}])

    def test_the_key_must_match_the_top(self):
        with override_settings(STARTER_DIR=STARTER_TMP):
            with self.assertRaises(kits.KitError):
                kits.validate_kit("301", full_kit(300))

    def test_one_bad_kit_is_left_out_and_listed_while_the_others_load(self):
        folder = Path(tempfile.mkdtemp(prefix="ilaf-test-starter-bad-"))
        try:
            write_folder(folder, [full_kit(300), full_kit(301, name=""), text_only_kit(302)])
            with override_settings(STARTER_DIR=folder):
                kits.clear_cache()
                self.assertEqual(sorted(kits.all_kits()), [300, 302])
                self.assertEqual(len(kits.kit_errors()), 1)
                self.assertIn("kit 301", kits.kit_errors()[0])
                self.assertIsNone(kits.get_kit(301))
        finally:
            kits.clear_cache()
            shutil.rmtree(folder, ignore_errors=True)

    def test_a_missing_or_broken_file_means_no_kits_and_never_an_error(self):
        folder = Path(tempfile.mkdtemp(prefix="ilaf-test-starter-empty-"))
        try:
            with override_settings(STARTER_DIR=folder):
                kits.clear_cache()
                self.assertEqual((kits.all_kits(), kits.kit_errors()), ({}, []))
                (folder / "kits.json").write_text("{not json", encoding="utf-8")
                kits.clear_cache()
                self.assertEqual(kits.all_kits(), {})
                self.assertEqual(len(kits.kit_errors()), 1)
                (folder / "kits.json").write_text("[]", encoding="utf-8")
                kits.clear_cache()
                self.assertEqual(len(kits.kit_errors()), 1)
        finally:
            kits.clear_cache()
            shutil.rmtree(folder, ignore_errors=True)

    def test_the_list_is_read_again_when_the_file_changes(self):
        folder = Path(tempfile.mkdtemp(prefix="ilaf-test-starter-change-"))
        try:
            write_folder(folder, [text_only_kit(300)])
            with override_settings(STARTER_DIR=folder):
                self.assertEqual(sorted(kits.all_kits()), [300])
                write_folder(folder, [text_only_kit(300), text_only_kit(301)])
                (folder / "kits.json").touch()
                kits.clear_cache()
                self.assertEqual(sorted(kits.all_kits()), [300, 301])
        finally:
            kits.clear_cache()
            shutil.rmtree(folder, ignore_errors=True)


class ShippedKitsTests(SimpleTestCase):
    """The kits that ship with the code (backend/cards/starter): every one passes the checks above."""

    def test_the_shipped_kits_are_all_valid(self):
        kits.clear_cache()
        try:
            self.assertEqual(kits.kit_errors(), [])
            for top, kit in kits.all_kits().items():
                self.assertTrue(1 <= top <= TOP_COUNT)
                self.assertEqual(kit["top"], top)
        finally:
            kits.clear_cache()

    def test_every_shipped_photo_is_used_by_a_kit(self):
        kits.clear_cache()
        try:
            used = set()
            for kit in kits.all_kits().values():
                used |= {kit["cover"], kit["photo"], *kit["gallery"], *(p["image"] for p in kit["products"])}
            on_disk = {p.stem for p in kits.assets_dir().glob("*.jpg")}
            self.assertEqual(sorted(on_disk - used), [], "photos nobody uses only add weight to the repository")
        finally:
            kits.clear_cache()
