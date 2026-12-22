"""Public wallet passes: the Apple .pkpass (signed with a throw-away certificate made in the test with the openssl
program) and the Google save link. Tests that need openssl are skipped where the program is missing."""
import hashlib
import io
import json
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APIClient

from ilaf import rsa
from wallet import apple, passes

from .base import API, ApiTestCase
from .keys import KEY_TWO
from .test_wallet import ISSUER, PUBLIC, SA_EMAIL, WALLET, decode

OPENSSL = shutil.which("openssl")
TEAM, TYPE = "ABCDE12345", "pass.com.example.bench"


def run(*args):
    return subprocess.run([OPENSSL, *args], check=True, capture_output=True)


def make_certs(folder):
    """A test CA ("WWDR"), and a pass certificate signed by it, with its key. Returns the settings that point at them."""
    d = Path(folder)
    run("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(d / "ca.key"), "-out", str(d / "ca.pem"),
        "-days", "2", "-subj", "/CN=Test WWDR")
    run("req", "-newkey", "rsa:2048", "-nodes", "-keyout", str(d / "pass.key"), "-out", str(d / "pass.csr"), "-subj", f"/CN={TYPE}")
    run("x509", "-req", "-in", str(d / "pass.csr"), "-CA", str(d / "ca.pem"), "-CAkey", str(d / "ca.key"), "-CAcreateserial",
        "-out", str(d / "pass.pem"), "-days", "2")
    run("pkey", "-in", str(d / "pass.key"), "-out", str(d / "pass-enc.key"), "-aes256", "-passout", "pass:secret-1")
    return dict(
        APPLE_PASS_TYPE_ID=TYPE, APPLE_TEAM_ID=TEAM, APPLE_PASS_CERT_PATH=str(d / "pass.pem"),
        APPLE_PASS_KEY_PATH=str(d / "pass.key"), APPLE_PASS_KEY_PASSWORD="", APPLE_WWDR_CERT_PATH=str(d / "ca.pem"),
    )


class PublicWalletBase(ApiTestCase):
    def setUp(self):
        super().setUp()
        cache.clear()
        apple._cache.clear()
        passes._key_cache.clear()
        self.alice = self.signup("alice@example.com", "Alice Anderson")
        self.buy(self.alice)
        self.card = self.published_card(self.alice, name="Alice Anderson", title="Designer", company="Studio North")
        res = self.alice.client.patch(f"{API}cards/{self.card['id']}", {"items": [
            {"kind": "Mobile", "value": "+971 50 123 4567", "label": "", "on": True},
            {"kind": "Email", "value": "alice@studio.com", "label": "", "on": True},
        ], "vc": {"phones": False, "emails": False}}, format="json")
        assert res.status_code == 200, res.content
        self.anon = APIClient()
        self.key = self.card["public_code"]

    def get(self, path):
        return self.anon.get(f"{API}public/cards/{self.key}/wallet/{path}")


@override_settings(APPLE_PASS_TYPE_ID="", APPLE_TEAM_ID="", APPLE_PASS_CERT_PATH="", APPLE_PASS_KEY_PATH="",
                   APPLE_WWDR_CERT_PATH="", GOOGLE_WALLET_ISSUER_ID="", GOOGLE_WALLET_SERVICE_ACCOUNT_JSON="",
                   GOOGLE_WALLET_SERVICE_ACCOUNT_FILE="")
class NotConfiguredTests(PublicWalletBase):
    def test_both_answer_404_and_the_card_says_so(self):
        for path in ("apple.pkpass", "google"):
            res = self.get(path)
            self.assertEqual(res.status_code, 404, path)
            self.assertEqual(res.json()["error"]["code"], "wallet_not_configured")
        card = self.anon.get(f"{API}public/cards/{self.key}").json()["card"]
        self.assertEqual(card["wallet"], {"apple": False, "google": False})


@override_settings(APPLE_PASS_TYPE_ID="", **WALLET)
class GoogleTests(PublicWalletBase):
    def test_link_is_a_signed_jwt_and_hides_what_the_card_hides(self):
        res = self.get("google")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIn("max-age=300", res["Cache-Control"])
        header, claims, valid = decode(res.json()["url"], PUBLIC)
        self.assertTrue(valid)
        self.assertEqual((header["alg"], claims["iss"], claims["aud"], claims["typ"]), ("RS256", SA_EMAIL, "google", "savetowallet"))
        obj = claims["payload"]["genericObjects"][0]
        self.assertEqual(obj["id"], f"{ISSUER}.{self.key}")
        self.assertEqual(obj["header"]["defaultValue"]["value"], "Alice Anderson")
        text = json.dumps(claims)
        self.assertNotIn("alice@studio.com", text)
        self.assertNotIn("123 4567", text)
        card = self.anon.get(f"{API}public/cards/{self.key}").json()["card"]
        self.assertEqual(card["wallet"], {"apple": False, "google": True})

    def test_signature_fails_under_another_key(self):
        _, _, valid = decode(self.get("google").json()["url"], rsa.PrivateKey.from_pem(KEY_TWO).public())
        self.assertFalse(valid)

    def test_unknown_and_unpublished_cards_are_404(self):
        self.assertEqual(self.anon.get(f"{API}public/cards/nope-nope/wallet/google").status_code, 404)
        self.alice.client.post(f"{API}cards/{self.card['id']}/unpublish")
        self.assertEqual(self.get("google").status_code, 404)


class AppleTests(PublicWalletBase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.folder = tempfile.mkdtemp(prefix="bench-pass-")
        cls.certs = make_certs(cls.folder) if OPENSSL else {}

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.folder, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        if not OPENSSL:
            self.skipTest("the openssl program is not installed")
        super().setUp()
        enter = override_settings(**self.certs)
        enter.enable()
        self.addCleanup(enter.disable)

    def pkpass(self):
        res = self.get("apple.pkpass")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res["Content-Type"], "application/vnd.apple.pkpass")
        self.assertIn("max-age=300", res["Cache-Control"])
        return zipfile.ZipFile(io.BytesIO(res.content))

    def test_pass_zip_manifest_and_pass_json(self):
        z = self.pkpass()
        names = set(z.namelist())
        self.assertTrue({"pass.json", "manifest.json", "signature", "icon.png"} <= names, names)
        manifest = json.loads(z.read("manifest.json"))
        self.assertEqual(set(manifest), names - {"manifest.json", "signature"})
        for name, digest in manifest.items():
            self.assertEqual(hashlib.sha1(z.read(name)).hexdigest(), digest, name)
        data = json.loads(z.read("pass.json"))
        self.assertEqual((data["passTypeIdentifier"], data["teamIdentifier"], data["formatVersion"]), (TYPE, TEAM, 1))
        self.assertEqual(data["serialNumber"], self.key)
        self.assertEqual(data["generic"]["primaryFields"][0]["value"], "Alice Anderson")
        self.assertEqual(data["generic"]["secondaryFields"][0]["value"], "Designer")
        self.assertEqual(data["generic"]["auxiliaryFields"][0]["value"], "Studio North")
        barcode = data["barcodes"][0]
        self.assertEqual(barcode["format"], "PKBarcodeFormatQR")
        self.assertEqual(barcode["message"], f"https://web.test/c/{self.key}?s=qr")
        self.assertRegex(data["backgroundColor"], r"^rgb\(\d+, \d+, \d+\)$")
        text = json.dumps(data)
        self.assertNotIn("alice@studio.com", text)
        self.assertNotIn("123 4567", text)

    def verify(self, manifest):
        d = Path(self.folder)
        (d / "manifest.json").write_bytes(manifest)
        return subprocess.run(
            [OPENSSL, "smime", "-verify", "-binary", "-inform", "DER", "-in", str(d / "signature"), "-content", str(d / "manifest.json"),
             "-CAfile", str(d / "ca.pem"), "-purpose", "any", "-out", str(d / "out.bin")], capture_output=True)

    def test_signature_verifies_as_pkcs7(self):
        z = self.pkpass()
        (Path(self.folder) / "signature").write_bytes(z.read("signature"))
        done = self.verify(z.read("manifest.json"))
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertNotEqual(self.verify(z.read("manifest.json") + b" ").returncode, 0)

    def test_card_json_flags_and_password_protected_key(self):
        card = self.anon.get(f"{API}public/cards/{self.key}").json()["card"]
        self.assertEqual(card["wallet"]["apple"], True)
        d = Path(self.folder)
        with override_settings(APPLE_PASS_KEY_PATH=str(d / "pass-enc.key"), APPLE_PASS_KEY_PASSWORD="secret-1"):
            apple._cache.clear()
            self.assertEqual(self.get("apple.pkpass").status_code, 200)
        with override_settings(APPLE_PASS_KEY_PATH=str(d / "pass-enc.key"), APPLE_PASS_KEY_PASSWORD="wrong"):
            apple._cache.clear()
            self.assertEqual(self.get("apple.pkpass").status_code, 404)

    def test_unpublished_card_gives_no_pass(self):
        self.alice.client.post(f"{API}cards/{self.card['id']}/unpublish")
        self.assertEqual(self.get("apple.pkpass").status_code, 404)

    def test_missing_wwdr_file_is_not_configured(self):
        with override_settings(APPLE_WWDR_CERT_PATH=str(Path(self.folder) / "missing.pem")):
            apple._cache.clear()
            res = self.get("apple.pkpass")
            self.assertEqual((res.status_code, res.json()["error"]["code"]), (404, "wallet_not_configured"))
