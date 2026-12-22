"""The team QR download and the record of people who left a company."""
import io
import zipfile

from accounts.models import User

from .base import API, body
from .ops_base import OpsTestCase


class TeamQrAndFormerMembersTests(OpsTestCase):
    def setUp(self):
        super().setUp()
        self.eve = self.add("eve@example.com", "Eve Employee")
        self.sam = self.add("sam@example.com", "Sam Seller")
        res = self.owner.client.post(f"{API}cards/{self.eve.card_id}/publish")
        self.assertEqual(res.status_code, 200, res.content)

    def test_manager_gets_a_zip_with_one_png_per_published_card_and_a_list(self):
        res = self.owner.client.get(f"{API}workspaces/{self.ws}/cards/qr.zip")
        self.assertEqual(res.status_code, 200)
        archive = zipfile.ZipFile(io.BytesIO(body(res)))
        names = archive.namelist()
        self.assertIn("list.csv", names)
        pngs = [n for n in names if n.endswith(".png")]
        self.assertEqual(len(pngs), 1)  # only Eve's card is published
        self.assertTrue(archive.read(pngs[0]).startswith(b"\x89PNG"))
        self.assertIn("eve@example.com", archive.read("list.csv").decode("utf-8"))
        self.assertIn("qr.exported", self.audit_actions())

    def test_employee_cannot_download_it(self):
        self.assertEqual(self.eve.client.get(f"{API}workspaces/{self.ws}/cards/qr.zip").status_code, 403)

    def test_removed_person_is_recorded_as_a_former_member_and_keeps_their_account(self):
        res = self.owner.client.delete(f"{API}workspaces/{self.ws}/members/{self.eve.member_id}")
        self.assertEqual(res.status_code, 204, res.content)
        listing = self.owner.client.get(f"{API}workspaces/{self.ws}/former-members")
        self.assertEqual(listing.status_code, 200)
        rows = listing.data["results"]
        self.assertEqual([r["email"] for r in rows], ["eve@example.com"])
        self.assertTrue(rows[0]["has_account"])
        self.assertTrue(User.objects.filter(email="eve@example.com", is_active=True).exists())
        self.assertEqual(self.eve.client.get(f"{API}workspaces/{self.ws}/former-members").status_code, 404)

    def test_an_unaccepted_invite_leaves_no_record(self):
        pending = self.invited("late@example.com", "Late Person")
        self.assertEqual(self.owner.client.delete(f"{API}workspaces/{self.ws}/members/{pending.member_id}").status_code, 204)
        self.assertEqual(self.owner.client.get(f"{API}workspaces/{self.ws}/former-members").data["results"], [])
