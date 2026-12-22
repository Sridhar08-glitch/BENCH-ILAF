"""Digital products, free downloads, download links, memberships and members-only posts."""
import io
import re
import shutil
import tempfile
import time
import zipfile
from datetime import timedelta
from pathlib import Path
from unittest import mock

from django.conf import settings
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connections
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from cards.models import Product
from leads.models import Lead
from orders import digital, private_files
from orders.models import DownloadGrant, MemberPost, Membership, Order, hash_token

from .base import API, body
from .test_orders import OrderCase
from .test_plan_features import put_on, refused

PRIVATE = tempfile.mkdtemp(prefix="ilaf-test-private-")
PDF = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"
PNG = bytes.fromhex("89504e470d0a1a0a") + b"\x00" * 40
JPG = bytes.fromhex("ffd8ffe0") + b"\x00" * 40


def make_zip(names=("a.txt",)):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for n in names:
            z.writestr(n, "hello")
    return buf.getvalue()


def upload(name, data, content_type="application/octet-stream"):
    return SimpleUploadedFile(name, data, content_type=content_type)


def tearDownModule():  # pragma: no cover - cleanup only
    shutil.rmtree(PRIVATE, ignore_errors=True)


@override_settings(PRIVATE_FILES_ROOT=PRIVATE)
class DigitalCase(OrderCase):
    def setUp(self):
        super().setUp()
        # A streamed file answer fires request_finished when it is closed, and Django then closes "old" connections: inside a
        # test's transaction on PostgreSQL that kills the test's own connection. A live server never runs inside a transaction.
        # The test client reconnects that receiver after every plain request, so unplug what it calls instead.
        keep = mock.patch.object(type(connections["default"]), "close_if_unusable_or_obsolete", lambda self: None)
        keep.start()
        self.addCleanup(keep.stop)
        self.ws_url = f"{API}workspaces/{self.person.ws}/"
        self.products_url = f"{API}cards/{self.card['id']}/products"
        self.code = self.card["public_code"]

    def product(self, kind="digital", price="20", with_file=True, filename="guide.pdf", data=PDF, **extra):
        res = self.person.client.post(self.products_url, {"title": f"Item {kind}", "price": price, "kind": kind, **extra}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        if with_file and kind in ("digital", "free_download"):
            up = self.person.client.post(f"{self.products_url}/{res.data['id']}/file", {"file": upload(filename, data)}, format="multipart")
            self.assertEqual(up.status_code, 200, up.content)
            return up.data
        return res.data

    def order_of(self, product_id, **extra):
        res = self.place(items=[{"product_id": product_id, "qty": 1}], **extra)
        self.assertEqual(res.status_code, 201, res.content)
        return Order.objects.get(number=res.data["number"])

    def patch(self, order, **fields):
        res = self.person.client.patch(f"{self.ws_url}orders/{order.id}", fields, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        order.refresh_from_db()
        return res

    def token_from_mail(self, prefix="/download/"):
        text = next(m for m in mail.outbox if "vera@example.com" in m.to and prefix in m.body).body
        return re.search(re.escape(prefix) + r"([A-Za-z0-9_-]+)", text).group(1)

    def download(self, token):
        return APIClient().get(f"{API}public/downloads/{token}")


class FileValidationTests(DigitalCase):
    def up(self, product, name, data):
        return self.person.client.post(f"{self.products_url}/{product['id']}/file", {"file": upload(name, data)}, format="multipart")

    def setUp(self):
        super().setUp()
        self.item = self.product("digital", with_file=False)

    def test_good_files_are_accepted_by_extension_and_content(self):
        for name, data in (("a.pdf", PDF), ("a.zip", make_zip()), ("a.docx", make_zip(["word/document.xml"])), ("a.png", PNG), ("a.jpg", JPG),
                           ("a.mp4", b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 20), ("a.mp3", b"ID3\x03" + b"\x00" * 20), ("a.txt", b"hello\nworld")):
            res = self.up(self.item, name, data)
            self.assertEqual(res.status_code, 200, (name, res.content))
            self.assertEqual(res.data["file"]["name"], name)

    def test_executables_scripts_html_and_svg_are_refused(self):
        for name, data in (("run.exe", b"MZ\x90\x00" + b"\x00" * 40), ("a.pdf", b"MZ\x90\x00" + PDF), ("tool.sh", b"#!/bin/sh\necho hi"),
                           ("a.txt", b"#!/bin/sh\necho hi"), ("page.html", b"<html></html>"), ("a.txt", b"<!DOCTYPE html><html>"),
                           ("pic.svg", b"<svg xmlns='http://www.w3.org/2000/svg'></svg>"), ("a.txt", b"<svg onload=alert(1)>"),
                           ("a.bin", b"abc"), ("noext", b"abc"), ("a.pdf.exe", PDF), ("a.js", b"alert(1)"), ("a.elf.pdf", b"\x7fELF" + PDF)):
            res = self.up(self.item, name, data)
            self.assertEqual(res.status_code, 400, (name, res.content))
        self.assertFalse(Product.objects.get(pk=self.item["id"]).file)

    def test_content_must_match_the_extension(self):
        for name, data in (("a.pdf", PNG), ("a.png", PDF), ("a.jpg", PNG), ("a.zip", PDF), ("a.docx", PDF), ("a.mp4", PDF), ("a.mp3", PDF), ("a.txt", PDF + b"\x00")):
            self.assertEqual(self.up(self.item, name, data).status_code, 400, name)

    def test_size_limit_and_empty_file(self):
        with override_settings(DIGITAL_FILE_MAX_BYTES=100):
            self.assertEqual(self.up(self.item, "a.pdf", PDF + b"x" * 200).status_code, 400)
        self.assertEqual(self.up(self.item, "a.pdf", b"").status_code, 400)
        self.assertEqual(settings.DIGITAL_FILE_MAX_BYTES, 25 * 1024 * 1024)

    def test_physical_products_take_no_file(self):
        physical = self.person.client.post(self.products_url, {"title": "Mug", "price": "5"}, format="json").data
        self.assertEqual(physical["kind"], "physical")
        self.assertEqual(self.up(physical, "a.pdf", PDF).status_code, 400)

    def test_file_is_private_and_never_in_a_public_address(self):
        item = self.up(self.item, "guide.pdf", PDF).data
        row = Product.objects.get(pk=item["id"])
        path = Path(row.file.path).resolve()
        self.assertTrue(str(path).startswith(str(Path(PRIVATE).resolve())))
        self.assertFalse(str(path).startswith(str(Path(settings.MEDIA_ROOT).resolve())))
        self.assertNotIn(".pdf", row.file.name)  # the stored name is random, not the buyer-facing one
        with self.assertRaises(ValueError):
            row.file.url
        self.assertEqual(APIClient().get("/media/" + row.file.name).status_code, 404)
        public = APIClient().get(f"{API}public/cards/{self.code}/products").content.decode()
        self.assertNotIn(row.file.name, public)
        self.assertIn("guide.pdf", public)  # only the name is shown to the buyer
        self.assertNotIn(row.file.name, str(self.person.client.get(self.products_url).content))

    def test_display_name_is_cleaned(self):
        self.assertEqual(private_files.clean_display_name("../../etc/pass wd.PDF", "pdf"), "pass wd.pdf")
        self.assertEqual(private_files.clean_display_name("a" * 300 + ".pdf", "pdf")[-4:], ".pdf")
        self.assertLessEqual(len(private_files.clean_display_name("a" * 300 + ".pdf", "pdf")), 100)

    def test_removing_the_file_and_the_product_removes_it_from_disk(self):
        item = self.up(self.item, "guide.pdf", PDF).data
        row = Product.objects.get(pk=item["id"])
        path = Path(row.file.path)
        self.assertTrue(path.exists())
        res = self.person.client.delete(f"{self.products_url}/{item['id']}/file")
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(res.data["file"])
        self.assertFalse(path.exists())
        item = self.up(self.item, "guide.pdf", PDF).data
        path = Path(Product.objects.get(pk=item["id"]).file.path)
        self.person.client.delete(f"{self.products_url}/{item['id']}")
        self.assertFalse(path.exists())


class ProductKindTests(DigitalCase):
    def test_old_products_are_physical_and_kind_rules(self):
        self.assertEqual(self.coffee.get("kind"), "physical")
        self.assertEqual(Product.objects.get(pk=self.coffee["id"]).kind, "physical")
        res = self.person.client.post(self.products_url, {"title": "x", "kind": "robot"}, format="json")
        self.assertEqual(res.status_code, 400)
        free = self.person.client.post(self.products_url, {"title": "Free", "price": "9", "kind": "free_download", "stock": 4}, format="json").data
        self.assertEqual((free["price"], free["stock"], free["max_qty"]), ("0.00", None, 1))

    def test_membership_duration_is_checked(self):
        for bad in (0, 3651, "x", True):
            res = self.person.client.post(self.products_url, {"title": "M", "kind": "membership", "duration_days": bad}, format="json")
            self.assertEqual(res.status_code, 400, bad)
            self.assertIn("duration_days", res.data["error"]["fields"])
        ok = self.person.client.post(self.products_url, {"title": "M", "kind": "membership", "duration_days": 90}, format="json")
        self.assertEqual((ok.status_code, ok.data["duration_days"]), (201, 90))
        default = self.person.client.post(self.products_url, {"title": "M2", "kind": "membership"}, format="json").data
        self.assertEqual(default["duration_days"], 30)

    def test_incomplete_products_are_not_sold(self):
        item = self.product("digital", with_file=False)
        public = APIClient().get(f"{API}public/cards/{self.code}/products").data["products"]
        self.assertNotIn(item["id"], [p["id"] for p in public])
        res = self.place(items=[{"product_id": item["id"], "qty": 1}])
        self.assertEqual(res.status_code, 400)

    def test_public_json_shows_kind_and_file_name(self):
        item = self.product("digital")
        member = self.product("membership", duration_days=365)
        public = {p["id"]: p for p in APIClient().get(f"{API}public/cards/{self.code}/products").data["products"]}
        self.assertEqual((public[item["id"]]["kind"], public[item["id"]]["file_name"]), ("digital", "guide.pdf"))
        self.assertEqual((public[member["id"]]["kind"], public[member["id"]]["duration_days"]), ("membership", 365))


class CartRulesTests(DigitalCase):
    def setUp(self):
        super().setUp()
        res = self.person.client.put(f"{API}cards/{self.card['id']}/store-settings", {"delivery_fee": "7", "min_order": "15"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)

    def test_digital_only_cart_has_no_fee_and_no_address(self):
        item = self.product("digital", price="20")
        order = self.order_of(item["id"], address="Street 1")
        self.assertEqual((order.delivery_fee, order.address, order.total), (0, "", 20))

    def test_mixed_cart_keeps_fee_and_address(self):
        item = self.product("digital", price="20")
        res = self.place(items=[{"product_id": item["id"], "qty": 1}, {"product_id": self.coffee["id"], "qty": 1}], address="Street 1")
        order = Order.objects.get(number=res.data["number"])
        self.assertEqual((order.delivery_fee, order.address, order.total), (7, "Street 1", 39.5))

    def test_minimum_order_still_applies_to_digital_items(self):
        item = self.product("digital", price="10")
        res = self.place(items=[{"product_id": item["id"], "qty": 1}])
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["error"]["code"], "below_minimum_order")

    def test_quantity_is_one(self):
        item = self.product("digital", price="20")
        self.assertEqual(self.place(items=[{"product_id": item["id"], "qty": 2}]).status_code, 400)

    def test_closed_shop_still_refuses(self):
        item = self.product("digital", price="20")
        self.person.client.put(f"{API}cards/{self.card['id']}/store-settings", {"closed": True}, format="json")
        self.assertEqual(self.place(items=[{"product_id": item["id"], "qty": 1}]).status_code, 409)


class DeliveryTests(DigitalCase):
    def setUp(self):
        super().setUp()
        self.item = self.product("digital", price="20")

    def test_nothing_is_sent_until_paid_then_once(self):
        order = self.order_of(self.item["id"])
        self.assertEqual(DownloadGrant.objects.count(), 0)
        receipt = next(m for m in mail.outbox if "vera@example.com" in m.to)
        self.assertIn("after the shop confirms your payment", receipt.body)
        self.assertNotIn("/download/", receipt.body)
        status = APIClient().get(f"{API}public/orders/{order.number}", {"phone": "+974 5555 1234"}).data
        self.assertEqual((status["downloads"], status["waiting_digital"]), ([], ["Item digital"]))
        mail.outbox.clear()
        self.patch(order, payment_status="paid")
        self.assertEqual(DownloadGrant.objects.count(), 1)
        sent = [m for m in mail.outbox if "vera@example.com" in m.to]
        self.assertEqual(len(sent), 1)
        self.assertIn("/download/", sent[0].body)
        mail.outbox.clear()
        self.patch(order, status="confirmed")
        self.patch(order, status="delivered")
        self.assertEqual(DownloadGrant.objects.count(), 1)
        self.assertEqual([m for m in mail.outbox if "/download/" in m.body], [])

    def test_confirming_also_releases(self):
        order = self.order_of(self.item["id"])
        self.patch(order, status="confirmed")
        self.assertEqual(DownloadGrant.objects.count(), 1)

    def test_token_is_stored_hashed_and_download_streams_safely(self):
        order = self.order_of(self.item["id"])
        self.patch(order, payment_status="paid")
        token = self.token_from_mail()
        grant = DownloadGrant.objects.get()
        self.assertNotEqual(grant.token_hash, token)
        self.assertEqual(grant.token_hash, hash_token(token))
        info = APIClient().get(f"{API}public/downloads/{token}/info")
        self.assertEqual((info.status_code, info.data["file_name"], info.data["downloads_left"]), (200, "guide.pdf", 5))
        res = self.download(token)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(b"".join(res.streaming_content), PDF)
        self.assertEqual(res["Content-Type"], "application/pdf")
        self.assertIn("attachment", res["Content-Disposition"])
        self.assertEqual(res["X-Content-Type-Options"], "nosniff")
        grant.refresh_from_db()
        self.assertEqual(grant.downloads, 1)
        self.assertEqual(APIClient().get(f"{API}public/downloads/{token}/info").data["downloads_left"], 4)

    def test_all_bad_tokens_get_the_same_answer(self):
        order = self.order_of(self.item["id"])
        self.patch(order, payment_status="paid")
        good = self.token_from_mail()
        grant = DownloadGrant.objects.get()
        unknown = self.download("x" * 43)
        answers = {unknown.status_code: body(unknown)}
        self.assertEqual(unknown.status_code, 404)
        DownloadGrant.objects.filter(pk=grant.pk).update(expires_at=timezone.now() - timedelta(minutes=1))
        expired = self.download(good)
        DownloadGrant.objects.filter(pk=grant.pk).update(expires_at=timezone.now() + timedelta(days=1), downloads=5)
        used = self.download(good)
        DownloadGrant.objects.filter(pk=grant.pk).update(downloads=0, revoked_at=timezone.now())
        revoked = self.download(good)
        for res in (expired, used, revoked):
            self.assertEqual((res.status_code, body(res)), (404, body(unknown)))
        for res in (APIClient().get(f"{API}public/downloads/{good}/info"),):
            self.assertEqual(res.status_code, 404)

    def test_max_downloads(self):
        order = self.order_of(self.item["id"])
        self.patch(order, payment_status="paid")
        token = self.token_from_mail()
        for _ in range(5):
            res = self.download(token)
            self.assertEqual(res.status_code, 200)
            res.close()
        self.assertEqual(self.download(token).status_code, 404)

    def test_cancel_revokes_and_refund_revokes(self):
        order = self.order_of(self.item["id"])
        self.patch(order, payment_status="paid")
        token = self.token_from_mail()
        self.patch(order, status="cancelled")
        self.assertIsNotNone(DownloadGrant.objects.get().revoked_at)
        self.assertEqual(self.download(token).status_code, 404)
        order2 = self.order_of(self.item["id"])
        self.patch(order2, payment_status="paid")
        self.patch(order2, payment_status="refunded")
        self.assertIsNotNone(DownloadGrant.objects.get(order=order2).revoked_at)

    def test_owner_resend_and_revoke(self):
        order = self.order_of(self.item["id"])
        self.patch(order, payment_status="paid")
        old = self.token_from_mail()
        grant = DownloadGrant.objects.get()
        listed = self.person.client.get(f"{self.ws_url}orders/{order.id}").data["downloads"]
        self.assertEqual((listed[0]["state"], listed[0]["downloads_left"]), ("ready", 5))
        self.assertNotIn("token", listed[0])
        mail.outbox.clear()
        res = self.person.client.post(f"{self.ws_url}orders/{order.id}/downloads/{grant.id}/resend")
        self.assertEqual(res.status_code, 200, res.content)
        new = self.token_from_mail()
        self.assertNotEqual(old, new)
        self.assertEqual(self.download(old).status_code, 404)
        r = self.download(new)
        self.assertEqual(r.status_code, 200)
        r.close()
        res = self.person.client.post(f"{self.ws_url}orders/{order.id}/downloads/{grant.id}/revoke")
        self.assertEqual(res.data["state"], "revoked")
        self.assertEqual(self.download(new).status_code, 404)
        self.patch(order, status="cancelled")
        self.assertEqual(self.person.client.post(f"{self.ws_url}orders/{order.id}/downloads/{grant.id}/resend").status_code, 400)

    def test_status_page_shows_downloads_after_the_phone_check(self):
        order = self.order_of(self.item["id"])
        self.patch(order, payment_status="paid")
        grant = DownloadGrant.objects.get()
        url = f"{API}public/orders/{order.number}"
        self.assertEqual(APIClient().get(url, {"phone": "+974 1111 1111"}).status_code, 404)
        data = APIClient().get(url, {"phone": "+974 5555 1234"}).data
        self.assertEqual((data["downloads"][0]["id"], data["downloads"][0]["state"]), (str(grant.id), "ready"))
        self.assertNotIn("token", str(data["downloads"]))
        link = f"{url}/downloads/{grant.id}"
        self.assertEqual(APIClient().get(link, {"phone": "+974 1111 1111"}).status_code, 404)
        res = APIClient().get(link, {"phone": "5555 1234"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(b"".join(res.streaming_content), PDF)
        grant.refresh_from_db()
        self.assertEqual(grant.downloads, 1)

    def test_arabic_mail(self):
        order = self.order_of(self.item["id"])
        Order.objects.filter(pk=order.pk).update(lang="ar")
        mail.outbox.clear()
        self.patch(order, payment_status="paid")
        sent = next(m for m in mail.outbox if "vera@example.com" in m.to)
        self.assertRegex(sent.subject, r"[؀-ۿ]")
        self.assertIn('dir="rtl"', sent.alternatives[0][0])
        self.assertIn("/download/", sent.body)

    def test_other_company_cannot_touch_the_grants(self):
        order = self.order_of(self.item["id"])
        self.patch(order, payment_status="paid")
        grant = DownloadGrant.objects.get()
        other = self.signup("other@example.com", "Other Owner")
        self.buy(other, "business")
        url = f"{API}workspaces/{other.ws}/orders/{order.id}/downloads/{grant.id}/revoke"
        self.assertEqual(other.client.post(url).status_code, 404)
        self.assertEqual(other.client.post(f"{API}workspaces/{self.person.ws}/orders/{order.id}/downloads/{grant.id}/revoke").status_code, 404)
        self.assertIsNone(DownloadGrant.objects.get().revoked_at)


class FreeDownloadTests(DigitalCase):
    def setUp(self):
        super().setUp()
        self.item = self.product("free_download", price="0", filename="checklist.pdf")

    def test_email_is_required(self):
        res = self.place(items=[{"product_id": self.item["id"], "qty": 1}], email="")
        self.assertEqual(res.status_code, 400)
        self.assertIn("email", res.data["error"]["fields"])
        self.assertEqual(Order.objects.count(), 0)
        res = self.place(items=[{"product_id": self.item["id"], "qty": 1}], email="nope")
        self.assertEqual(res.status_code, 400)

    def test_consent_is_required(self):
        self.assertEqual(self.place(items=[{"product_id": self.item["id"], "qty": 1}], consent=False).status_code, 400)

    def test_delivered_at_once_and_creates_a_download_lead(self):
        order = self.order_of(self.item["id"], address="Street 1")
        self.assertEqual(order.total, 0)
        self.assertEqual(order.address, "")
        self.assertEqual(DownloadGrant.objects.count(), 1)
        sent = [m for m in mail.outbox if "vera@example.com" in m.to and "/download/" in m.body]
        self.assertEqual(len(sent), 1)
        lead = Lead.objects.get()
        self.assertEqual((lead.source, lead.email), ("download", "vera@example.com"))
        res = self.download(self.token_from_mail())
        self.assertEqual(res.status_code, 200)
        res.close()
        mail.outbox.clear()
        self.patch(order, payment_status="paid")
        self.patch(order, status="confirmed")
        self.assertEqual(DownloadGrant.objects.count(), 1)
        self.assertEqual([m for m in mail.outbox if "/download/" in m.body], [])


class MembershipTests(DigitalCase):
    def setUp(self):
        super().setUp()
        self.plan = self.product("membership", price="50", duration_days=30)
        self.posts_url = f"{API}cards/{self.card['id']}/member-posts"
        self.members_url = f"{API}cards/{self.card['id']}/memberships"
        self.area = f"{API}public/members/{self.code}"

    def buy_membership(self, **extra):
        order = self.order_of(self.plan["id"], **extra)
        self.patch(order, payment_status="paid")
        return order

    def member_token(self):
        text = [m for m in mail.outbox if "/m/" in m.body][-1].body
        return re.search(r"/m/" + self.code + r"\?access=([A-Za-z0-9_-]+)", text).group(1)

    def post(self, title="Welcome", body_text="Hello members https://example.com/x", **extra):
        res = self.person.client.post(self.posts_url, {"title": title, "body": body_text, **extra}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def test_email_is_required_and_nothing_before_payment(self):
        self.assertEqual(self.place(items=[{"product_id": self.plan["id"], "qty": 1}], email="").status_code, 400)
        order = self.order_of(self.plan["id"])
        self.assertEqual(Membership.objects.count(), 0)
        self.patch(order, status="new")
        self.assertEqual(Membership.objects.count(), 0)

    def test_membership_is_created_once_with_a_hashed_token_and_mail(self):
        mail.outbox.clear()
        order = self.buy_membership()
        self.patch(order, status="confirmed")
        self.patch(order, status="delivered")
        row = Membership.objects.get()
        self.assertEqual(row.phone_key, "55551234")
        self.assertAlmostEqual((row.ends_at - row.starts_at).days, 30, delta=1)
        sent = [m for m in mail.outbox if "/m/" in m.body]
        self.assertEqual(len(sent), 1)
        token = self.member_token()
        self.assertEqual(row.token_hash, hash_token(token))
        self.assertNotIn(token, row.token_hash)

    def test_second_order_extends_the_live_membership(self):
        self.buy_membership()
        row = Membership.objects.get()
        first_end = row.ends_at
        old = self.member_token()
        mail.outbox.clear()
        self.buy_membership(phone="0097455551234")
        self.assertEqual(Membership.objects.count(), 1)
        row.refresh_from_db()
        self.assertEqual((row.ends_at - first_end).days, 30)
        new = self.member_token()
        self.assertNotEqual(old, new)
        self.assertEqual(APIClient().post(self.area, {"token": old}, format="json").status_code, 404)
        self.assertEqual(APIClient().post(self.area, {"token": new}, format="json").status_code, 200)

    def test_members_see_posts_newest_first_and_files(self):
        old = self.post("Old")
        MemberPost.objects.filter(pk=old["id"]).update(published_at=timezone.now() - timedelta(days=5))
        new = self.post("New")
        pinned = self.post("Pinned", pinned=True)
        with_file = self.person.client.post(f"{self.posts_url}/{new['id']}/file", {"file": upload("notes.pdf", PDF)}, format="multipart")
        self.assertEqual(with_file.status_code, 200, with_file.content)
        self.buy_membership()
        token = self.member_token()
        res = APIClient().post(self.area, {"token": token}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual([p["title"] for p in res.data["posts"]], ["Pinned", "New", "Old"])
        self.assertEqual((res.data["state"], res.data["days_left"]), ("active", 30))
        self.assertEqual(res.data["posts"][1]["file"]["name"], "notes.pdf")
        file_url = f"{self.area}/posts/{new['id']}/file"
        got = APIClient().post(file_url, {"token": token}, format="json")
        self.assertEqual(got.status_code, 200)
        self.assertEqual(b"".join(got.streaming_content), PDF)
        self.assertEqual(got["X-Content-Type-Options"], "nosniff")
        self.assertEqual(APIClient().post(file_url, {"token": "y" * 43}, format="json").status_code, 404)
        self.assertEqual(APIClient().post(file_url, {}, format="json").status_code, 404)
        self.assertEqual(APIClient().get(file_url).status_code, 405)

    def test_non_members_and_wrong_tokens_see_nothing(self):
        self.post()
        self.buy_membership()
        good = self.member_token()
        for payload in ({}, {"token": ""}, {"token": "z" * 43}, {"token": good[:-1] + ("a" if good[-1] != "a" else "b")}, {"token": 5}, {"token": [good]}):
            res = APIClient().post(self.area, payload, format="json")
            self.assertEqual(res.status_code, 404, payload)
            self.assertNotIn("Welcome", res.content.decode())
        self.assertEqual(APIClient().get(self.area).status_code, 405)
        # a token of one card does not open another card
        other_card = self.published_card(self.person, name="Second")
        self.assertEqual(APIClient().post(f"{API}public/members/{other_card['public_code']}", {"token": good}, format="json").status_code, 404)
        # the public card never lists members or posts
        public = APIClient().get(f"{API}public/cards/{self.code}").content.decode()
        self.assertNotIn("Welcome", public)
        self.assertNotIn("Vera", public)

    def test_expired_and_revoked(self):
        self.post()
        self.buy_membership()
        token = self.member_token()
        row = Membership.objects.get()
        Membership.objects.filter(pk=row.pk).update(ends_at=timezone.now() - timedelta(days=1))
        res = APIClient().post(self.area, {"token": token}, format="json")
        self.assertEqual((res.status_code, res.data["state"], res.data["posts"]), (200, "expired", []))
        self.assertEqual(res.data["days_left"], 0)
        self.assertNotIn("Welcome", res.content.decode())
        Membership.objects.filter(pk=row.pk).update(ends_at=timezone.now() + timedelta(days=2))
        self.assertEqual(APIClient().post(self.area, {"token": token}, format="json").data["state"], "active")
        res = self.person.client.patch(f"{self.members_url}/{row.id}", {"action": "revoke"}, format="json")
        self.assertEqual(res.data["status"], "revoked")
        self.assertEqual(APIClient().post(self.area, {"token": token}, format="json").status_code, 404)

    def test_expired_member_cannot_fetch_files(self):
        post = self.post()
        self.person.client.post(f"{self.posts_url}/{post['id']}/file", {"file": upload("n.pdf", PDF)}, format="multipart")
        self.buy_membership()
        token = self.member_token()
        Membership.objects.update(ends_at=timezone.now() - timedelta(seconds=5))
        self.assertEqual(APIClient().post(f"{self.area}/posts/{post['id']}/file", {"token": token}, format="json").status_code, 404)

    def test_cancelled_order_takes_the_days_back(self):
        order = self.buy_membership()
        self.patch(order, status="cancelled")
        row = Membership.objects.get()
        self.assertEqual(row.state, "revoked")

    def test_owner_list_extend_resend_and_csv(self):
        self.buy_membership()
        row = Membership.objects.get()
        listed = self.person.client.get(self.members_url).data
        self.assertEqual((listed[0]["name"], listed[0]["email"], listed[0]["status"]), ("Visitor Vera", "vera@example.com", "active"))
        self.assertNotIn("token", str(listed))
        end = row.ends_at
        res = self.person.client.patch(f"{self.members_url}/{row.id}", {"action": "extend"}, format="json")
        self.assertEqual(res.status_code, 200)
        row.refresh_from_db()
        self.assertEqual((row.ends_at - end).days, 30)
        mail.outbox.clear()
        self.assertEqual(self.person.client.patch(f"{self.members_url}/{row.id}", {"action": "resend"}, format="json").status_code, 200)
        self.assertEqual(len([m for m in mail.outbox if "/m/" in m.body]), 1)
        self.assertEqual(self.person.client.patch(f"{self.members_url}/{row.id}", {"action": "nope"}, format="json").status_code, 400)
        csv = self.person.client.get(f"{self.members_url}/export")
        self.assertEqual(csv.status_code, 200)
        text = body(csv).decode("utf-8-sig")
        self.assertTrue(text.startswith("name,phone,email"))
        self.assertIn("vera@example.com", text)

    def test_csv_export_is_safe_against_formulas(self):
        Membership.objects.create(card_id=self.card["id"], name="=HYPERLINK(1)", email="a@b.test", starts_at=timezone.now(), ends_at=timezone.now() + timedelta(days=1), token_hash="a" * 64)
        text = body(self.person.client.get(f"{self.members_url}/export")).decode("utf-8-sig")
        self.assertNotIn(",=HYPERLINK", text)

    def test_reminders_once_per_period(self):
        self.buy_membership()
        row = Membership.objects.get()
        mail.outbox.clear()
        self.assertEqual(digital.send_reminders(), 0)  # 30 days left
        Membership.objects.filter(pk=row.pk).update(ends_at=timezone.now() + timedelta(days=2))
        self.assertEqual(digital.send_reminders(), 1)
        self.assertEqual(digital.send_reminders(), 0)
        call_command("send_membership_reminders", verbosity=0)
        self.assertEqual(len([m for m in mail.outbox if "vera@example.com" in m.to]), 1)
        # renewed and ending soon again: reminded again
        Membership.objects.filter(pk=row.pk).update(ends_at=timezone.now() + timedelta(days=1))
        self.assertEqual(digital.send_reminders(), 1)
        Membership.objects.filter(pk=row.pk).update(ends_at=timezone.now() - timedelta(days=1))
        self.assertEqual(digital.send_reminders(), 0)  # already ended
        Membership.objects.filter(pk=row.pk).update(ends_at=timezone.now() + timedelta(days=1), revoked_at=timezone.now(), reminded_end=None)
        self.assertEqual(digital.send_reminders(), 0)  # revoked

    def test_reminder_is_in_arabic_when_the_buyer_used_arabic(self):
        Membership.objects.create(
            card_id=self.card["id"], name="Sara", email="sara@example.com", lang="ar", starts_at=timezone.now() - timedelta(days=27),
            ends_at=timezone.now() + timedelta(days=2), token_hash="b" * 64,
        )
        mail.outbox.clear()
        self.assertEqual(digital.send_reminders(), 1)
        self.assertRegex(mail.outbox[0].subject, r"[؀-ۿ]")
        self.assertIn('dir="rtl"', mail.outbox[0].alternatives[0][0])

    def test_post_validation(self):
        for bad in ({"title": ""}, {"title": "x" * 121}, {"title": "ok", "body": "x" * 5001}, {"title": "ok", "pinned": "yes"}, {"title": "ok", "body": 5}):
            self.assertEqual(self.person.client.post(self.posts_url, bad, format="json").status_code, 400, bad)
        post = self.post(body_text="<b>bold</b> <script>x</script>")
        self.assertEqual(post["body"], "<b>bold</b> <script>x</script>")  # kept as plain text, the pages never render it as HTML
        res = self.person.client.patch(f"{self.posts_url}/{post['id']}", {"title": "Changed", "pinned": True}, format="json")
        self.assertEqual((res.data["title"], res.data["pinned"]), ("Changed", True))
        self.assertEqual(self.person.client.delete(f"{self.posts_url}/{post['id']}").status_code, 204)
        self.assertEqual(MemberPost.objects.count(), 0)

    def test_workspace_isolation_and_permissions(self):
        post = self.post()
        row = Membership.objects.create(card_id=self.card["id"], name="V", starts_at=timezone.now(), ends_at=timezone.now() + timedelta(days=9), token_hash="c" * 64)
        other = self.signup("other@example.com", "Other Owner")
        self.buy(other, "business")
        for method, url, payload in (
            ("get", self.posts_url, None), ("post", self.posts_url, {"title": "x"}), ("get", self.members_url, None),
            ("patch", f"{self.members_url}/{row.id}", {"action": "revoke"}), ("get", f"{self.members_url}/export", None),
            ("patch", f"{self.posts_url}/{post['id']}", {"title": "hack"}), ("delete", f"{self.posts_url}/{post['id']}", None),
        ):
            res = getattr(other.client, method)(url, payload, format="json") if payload is not None else getattr(other.client, method)(url)
            self.assertEqual(res.status_code, 404, (method, url))
        self.assertEqual(APIClient().get(self.posts_url).status_code, 401)
        self.assertEqual(APIClient().get(self.members_url).status_code, 401)
        self.assertEqual(MemberPost.objects.get().title, "Welcome")
        self.assertIsNone(Membership.objects.get().revoked_at)


class PlanGateTests(DigitalCase):
    def test_owner_writes_need_the_store_feature(self):
        ws = self.company(self.person, "Acme Ltd")
        card = self.published_card(self.person, ws=ws, name="Olivia")
        put_on(ws, ["analytics_full"])
        for method, url, payload in (
            ("post", f"{API}cards/{card['id']}/member-posts", {"title": "x"}),
            ("patch", f"{API}cards/{card['id']}/memberships/{Membership._meta.pk.to_python('00000000-0000-0000-0000-000000000001')}", {"action": "revoke"}),
            ("post", f"{API}cards/{card['id']}/products", {"title": "x", "kind": "digital"}),
        ):
            refused(self, getattr(self.person.client, method)(url, payload, format="json"), "store")
        # reading stays possible
        self.assertEqual(self.person.client.get(f"{API}cards/{card['id']}/member-posts").status_code, 200)
        self.assertEqual(self.person.client.get(f"{API}cards/{card['id']}/memberships").status_code, 200)
        put_on(ws, ["store"])
        self.assertEqual(self.person.client.post(f"{API}cards/{card['id']}/member-posts", {"title": "x"}, format="json").status_code, 201)
