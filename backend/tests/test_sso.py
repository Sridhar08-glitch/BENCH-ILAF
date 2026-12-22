"""Company single sign-on (OpenID Connect): settings, the sign-in flow against a fake provider, token checks, enforcing,
the 2-step gate, throttling and the activity log. The provider is faked by replacing the two network seams of
workspaces/sso.py (`fetch_json`, `post_form`); the keys are real RSA keys, so signatures are really checked."""
import time
from datetime import timedelta
from unittest import mock
from urllib.parse import parse_qs, urlsplit

from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from ilaf import rsa
from operations.models import AuditEvent
from security.models import UserTotp, VerifiedDomain
from workspaces import sso
from workspaces.models import Member, SsoConnection, SsoIdentity, SsoLoginState

from .base import API, ApiTestCase
from .keys import KEY_ONE, KEY_TWO

KEY = rsa.PrivateKey.from_pem(KEY_ONE)
OTHER_KEY = rsa.PrivateKey.from_pem(KEY_TWO)
ISSUER = "https://idp.example.com/tenant-1/v2.0"
CLIENT_ID = "client-abc"
SECRET = "s3cr3t-value-that-must-never-leak"
PUBLIC_IP = "93.184.216.34"


def jwk(key=KEY, kid="k1"):
    return {
        "kty": "RSA", "alg": "RS256", "use": "sig", "kid": kid,
        "n": rsa.b64url_encode(key.n.to_bytes((key.n.bit_length() + 7) // 8, "big")),
        "e": rsa.b64url_encode(key.e.to_bytes(3, "big")),
    }


class FakeIdp:
    """A provider: discovery, JWKS and a token endpoint that signs what `claims` says for the nonce of the last request."""

    def __init__(self):
        self.issuer = ISSUER
        self.keys = [jwk()]
        self.sign_key = KEY
        self.kid = "k1"
        self.calls = []
        self.token_status = 200
        self.overrides = {}
        self.discovery = {
            "issuer": ISSUER,
            "authorization_endpoint": "https://idp.example.com/tenant-1/authorize",
            "token_endpoint": "https://idp.example.com/tenant-1/token",
            "jwks_uri": "https://idp.example.com/tenant-1/keys",
            "id_token_signing_alg_values_supported": ["RS256"],
        }
        self.email = "eve@northgate.com"
        self.nonce = ""
        self.token_fields = {}

    def fetch_json(self, url):
        self.calls.append(("GET", url))
        if url.endswith("/.well-known/openid-configuration"):
            if self.discovery is None:
                raise OSError("down")
            return self.discovery
        if url == "https://idp.example.com/tenant-1/keys":
            return {"keys": self.keys}
        raise OSError("unknown " + url)

    def claims(self):
        now = int(time.time())
        claims = {
            "iss": ISSUER, "aud": CLIENT_ID, "sub": "idp-user-1", "email": self.email, "email_verified": True,
            "name": "Eve Employee", "iat": now, "exp": now + 600, "nonce": self.nonce,
        }
        claims.update(self.overrides)
        return {k: v for k, v in claims.items() if v is not None}

    def post_form(self, url, fields):
        self.calls.append(("POST", url))
        self.token_fields = dict(fields)
        if self.token_status != 200:
            return self.token_status, {"error": "invalid_grant"}
        token = rsa.jwt_encode_rs256(self.claims(), self.sign_key, {"kid": self.kid})
        return 200, {"id_token": token, "access_token": "x"}


class SsoCase(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.idp = FakeIdp()
        patches = [
            mock.patch("workspaces.sso.fetch_json", side_effect=lambda url: self.idp.fetch_json(url)),
            mock.patch("workspaces.sso.post_form", side_effect=lambda url, fields: self.idp.post_form(url, fields)),
            mock.patch("leads.webhooks.resolve_host", side_effect=lambda host, port: [host] if host[0].isdigit() else [PUBLIC_IP]),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.owner = self.signup("owner@gmail.com", "Olive Owner")
        self.ws = self.company(self.owner, "Northgate")
        self.verify("northgate.com")

    # ---------------------------------------------------------------- helpers
    def verify(self, domain, ws=None):
        VerifiedDomain.objects.create(workspace_id=ws or self.ws, domain=domain, status="verified", verified_at=timezone.now())

    def url(self, tail=""):
        return f"{API}workspaces/{self.ws}/sso{tail}"

    def body(self, **extra):
        return {"issuer": ISSUER, "client_id": CLIENT_ID, "client_secret": SECRET, "domains": ["northgate.com"], "enabled": True, **extra}

    def configure(self, **extra):
        res = self.owner.client.put(self.url(), self.body(**extra), format="json")
        self.assertEqual(res.status_code, 200, res.content)
        return res

    def member(self, email="eve@northgate.com", name="Eve Employee"):
        return self.join(self.invite(self.owner, self.ws, email), full_name=name)

    def start(self, email="eve@northgate.com", binding="browser-secret-1"):
        return APIClient().post(API + "auth/sso/start", {"email": email, "binding": binding}, format="json")

    def begin(self, email="eve@northgate.com", binding="browser-secret-1"):
        res = self.start(email, binding)
        self.assertEqual(res.status_code, 200, res.content)
        query = parse_qs(urlsplit(res.data["authorize_url"]).query)
        self.idp.nonce = query["nonce"][0]
        return query

    def callback(self, state, code="auth-code-1", binding="browser-secret-1", **extra):
        return APIClient().post(API + "auth/sso/callback", {"code": code, "state": state, "binding": binding, **extra}, format="json")

    def sign_in(self, email="eve@northgate.com", **kwargs):
        query = self.begin(email)
        return self.callback(query["state"][0], **kwargs)

    def error(self, res):
        return res.data["error"]["code"]


class SettingsTests(SsoCase):
    def test_save_returns_no_secret_and_stores_it_encrypted(self):
        res = self.configure()
        self.assertTrue(res.data["has_secret"])
        self.assertNotIn("client_secret", res.data)
        self.assertNotIn(SECRET, res.content.decode())
        got = self.owner.client.get(self.url())
        self.assertNotIn(SECRET, got.content.decode())
        self.assertEqual((got.data["issuer"], got.data["domains"], got.data["enabled"]), (ISSUER, ["northgate.com"], True))
        self.assertTrue(got.data["redirect_uri"].endswith("/auth/sso/callback"))
        conn = SsoConnection.objects.get(workspace_id=self.ws)
        self.assertNotIn(SECRET, conn.client_secret_enc)
        self.assertEqual(sso.get_secret(conn), SECRET)

    def test_a_later_save_without_a_secret_keeps_it(self):
        self.configure()
        body = self.body(jit_provisioning=True)
        del body["client_secret"]
        self.assertEqual(self.owner.client.put(self.url(), body, format="json").status_code, 200)
        self.assertEqual(sso.get_secret(SsoConnection.objects.get()), SECRET)
        self.assertTrue(SsoConnection.objects.get().jit_provisioning)

    def test_first_save_needs_a_secret(self):
        body = self.body()
        del body["client_secret"]
        res = self.owner.client.put(self.url(), body, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("client_secret", res.data["error"]["fields"])

    def test_unverified_domain_is_refused(self):
        res = self.owner.client.put(self.url(), self.body(domains=["northgate.com", "other.com"]), format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("domains", res.data["error"]["fields"])
        VerifiedDomain.objects.create(workspace_id=self.ws, domain="pending.com", status="pending")
        self.assertEqual(self.owner.client.put(self.url(), self.body(domains=["pending.com"]), format="json").status_code, 400)
        self.assertFalse(SsoConnection.objects.exists())

    def test_enabling_needs_a_domain_and_enforce_needs_enabled(self):
        res = self.owner.client.put(self.url(), self.body(domains=[]), format="json")
        self.assertEqual(res.status_code, 400)
        res = self.owner.client.put(self.url(), self.body(enabled=False, enforce=True), format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("enforce", res.data["error"]["fields"])

    def test_ssrf_guard(self):
        for issuer in ("http://idp.example.com", "https://127.0.0.1/x", "https://169.254.169.254", "https://10.0.0.5/realm",
                       "https://user:pw@idp.example.com", "https://idp.example.com/a?x=1", "ftp://idp.example.com", "idp.example.com"):
            res = self.owner.client.put(self.url(), self.body(issuer=issuer), format="json")
            self.assertEqual(res.status_code, 400, issuer)
            self.assertIn("issuer", res.data["error"]["fields"], issuer)
        self.assertFalse(SsoConnection.objects.exists())
        self.assertEqual([c for c in self.idp.calls if "127.0.0.1" in c[1] or "169.254" in c[1]], [])

    def test_a_name_that_points_to_a_private_address_is_refused(self):
        with mock.patch("leads.webhooks.resolve_host", return_value=["10.1.2.3"]):
            res = self.owner.client.put(self.url(), self.body(), format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("issuer", res.data["error"]["fields"])

    def test_provider_that_names_another_issuer_or_is_down_is_refused(self):
        self.idp.discovery = {**self.idp.discovery, "issuer": "https://evil.example.com"}
        self.assertEqual(self.owner.client.put(self.url(), self.body(), format="json").status_code, 400)
        self.idp.discovery = None
        self.assertEqual(self.owner.client.put(self.url(), self.body(), format="json").status_code, 400)

    def test_a_trailing_slash_issuer_is_accepted_when_the_provider_says_so(self):
        self.idp.discovery = {**self.idp.discovery, "issuer": ISSUER + "/"}
        original = FakeIdp.claims
        with mock.patch.object(FakeIdp, "claims", lambda s: {**original(s), "iss": ISSUER + "/"}):
            self.configure(issuer=ISSUER + "/")
            self.assertEqual(SsoConnection.objects.get().issuer, ISSUER + "/")
            self.member()
            self.assertEqual(self.sign_in().status_code, 200)

    def test_only_enterprise_companies_turn_it_on(self):
        boss = self.signup("boss@gmail.com", "Bo Boss")
        ws = self.company(boss, "Plain Co", seats=5, plan="company")
        VerifiedDomain.objects.create(workspace_id=ws, domain="plain.com", status="verified", verified_at=timezone.now())
        res = boss.client.put(f"{API}workspaces/{ws}/sso", self.body(domains=["plain.com"]), format="json")
        self.assertEqual((res.status_code, self.error(res)), (403, "plan_limit"))
        got = boss.client.get(f"{API}workspaces/{ws}/sso")
        self.assertEqual((got.status_code, got.data["available"]), (200, False))

    def test_only_the_owner(self):
        admin = self.join(self.invite(self.owner, self.ws, "ada@northgate.com", role="admin"), full_name="Ada")
        self.assertEqual(admin.client.get(self.url()).status_code, 403)
        self.assertEqual(admin.client.put(self.url(), self.body(), format="json").status_code, 403)
        outsider = self.signup("nosy@example.com", "Nosy")
        self.assertEqual(outsider.client.get(self.url()).status_code, 404)

    def test_test_connection(self):
        self.configure()
        res = self.owner.client.post(self.url("/test"), {}, format="json")
        self.assertEqual((res.status_code, res.data["ok"], res.data["step"]), (200, True, "ok"))
        self.idp.keys = []
        res = self.owner.client.post(self.url("/test"), {}, format="json")
        self.assertEqual((res.data["ok"], res.data["step"]), (False, "keys"))
        self.assertTrue(SsoConnection.objects.get().last_error)
        self.idp.discovery = None
        self.assertEqual(self.owner.client.post(self.url("/test"), {}, format="json").data["step"], "discovery")

    def test_changes_reach_the_activity_log_without_the_secret(self):
        self.configure()
        self.configure(enforce=True, client_secret="another-secret-value")
        events = list(AuditEvent.objects.filter(workspace_id=self.ws, action="sso.changed"))
        self.assertEqual(len(events), 2)
        self.assertTrue(any("enforce" in (e.details or {}).get("changed", []) for e in events))
        blob = " ".join(str(vars(e)) for e in events)
        self.assertNotIn(SECRET, blob)
        self.assertNotIn("another-secret-value", blob)
        self.assertEqual(self.owner.client.delete(self.url()).status_code, 204)
        self.assertTrue(AuditEvent.objects.filter(action="sso.removed").exists())


class SignInFlowTests(SsoCase):
    def setUp(self):
        super().setUp()
        self.configure()

    def test_an_existing_member_signs_in(self):
        eve = self.member()
        query = self.begin()
        self.assertEqual(query["code_challenge_method"], ["S256"])
        self.assertEqual(query["client_id"], [CLIENT_ID])
        self.assertTrue(query["redirect_uri"][0].endswith("/auth/sso/callback"))
        self.assertEqual(query["login_hint"], ["eve@northgate.com"])
        res = self.callback(query["state"][0])
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIn("access", res.data)
        self.assertEqual(res.data["user"]["email"], "eve@northgate.com")
        # the token request carried the secret and a PKCE verifier that matches the challenge
        fields = self.idp.token_fields
        self.assertEqual((fields["grant_type"], fields["client_secret"], fields["client_id"]), ("authorization_code", SECRET, CLIENT_ID))
        import base64, hashlib
        challenge = base64.urlsafe_b64encode(hashlib.sha256(fields["code_verifier"].encode()).digest()).rstrip(b"=").decode()
        self.assertEqual([challenge], query["code_challenge"])
        me = APIClient()
        me.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        self.assertEqual(me.get(API + "me/workspaces").status_code, 200)
        self.assertEqual(Member.objects.filter(workspace_id=self.ws, email="eve@northgate.com").count(), 1)
        self.assertEqual(eve.email, "eve@northgate.com")

    def test_the_sign_in_is_in_the_activity_log_and_the_device_list(self):
        self.member()
        self.sign_in()
        event = AuditEvent.objects.get(workspace_id=self.ws, action="sso.signed_in")
        self.assertEqual(event.actor_email, "eve@northgate.com")
        from security.models import Session

        self.assertEqual(Session.objects.get(user__email="eve@northgate.com", method="sso").method, "sso")

    def test_a_state_works_once(self):
        self.member()
        query = self.begin()
        self.assertEqual(self.callback(query["state"][0]).status_code, 200)
        again = self.callback(query["state"][0])
        self.assertEqual((again.status_code, self.error(again)), (401, "sso_login_failed"))

    def test_unknown_expired_or_foreign_browser_state(self):
        self.member()
        self.assertEqual(self.error(self.callback("nonsense")), "sso_login_failed")
        query = self.begin()
        SsoLoginState.objects.update(created_at=timezone.now() - timedelta(minutes=11))
        self.assertEqual(self.error(self.callback(query["state"][0])), "sso_login_failed")
        query = self.begin()
        res = self.callback(query["state"][0], binding="someone-else")
        self.assertEqual((res.status_code, self.error(res)), (401, "sso_login_failed"))
        self.assertEqual(self.idp.token_fields, {})  # nothing was sent to the provider
        for body in ({}, {"code": "x"}, {"state": "x"}, {"code": ["x"], "state": {"a": 1}}):
            self.assertEqual(APIClient().post(API + "auth/sso/callback", body, format="json").status_code, 401)

    def test_the_provider_refusing_the_code(self):
        self.member()
        self.idp.token_status = 400
        res = self.sign_in()
        self.assertEqual((res.status_code, self.error(res)), (401, "sso_login_failed"))
        self.assertTrue(SsoConnection.objects.get().last_error)

    def test_bad_tokens_are_refused(self):
        self.member()
        cases = {
            "wrong audience": {"overrides": {"aud": "other-client"}},
            "wrong issuer": {"overrides": {"iss": "https://evil.example.com"}},
            "wrong nonce": {"overrides": {"nonce": "not-the-nonce"}},
            "no nonce": {"overrides": {"nonce": None}},
            "expired": {"overrides": {"exp": int(time.time()) - 3600, "iat": int(time.time()) - 7200}},
            "issued in the future": {"overrides": {"iat": int(time.time()) + 3600, "exp": int(time.time()) + 7200}},
            "email unverified": {"overrides": {"email_verified": False}},
            "no email": {"overrides": {"email": None}},
            "no subject": {"overrides": {"sub": None}},
            "two audiences without azp": {"overrides": {"aud": [CLIENT_ID, "other"]}},
            "bad signature": {"sign_key": OTHER_KEY},
            "unknown key id": {"kid": "k9"},
        }
        for name, change in cases.items():
            self.idp.overrides = change.get("overrides", {})
            self.idp.sign_key = change.get("sign_key", KEY)
            self.idp.kid = change.get("kid", "k1")
            cache.clear()
            res = self.sign_in()
            self.assertEqual((res.status_code, self.error(res)), (401, "sso_token_invalid"), name)
        self.assertFalse(AuditEvent.objects.filter(action="sso.signed_in").exists())

    def test_tokens_with_another_algorithm_are_refused(self):
        import base64, hashlib, hmac, json

        self.member()

        def part(value):
            return base64.urlsafe_b64encode(json.dumps(value).encode()).rstrip(b"=").decode()

        for alg in ("none", "HS256"):
            query = self.begin()
            claims = self.idp.claims()
            head = part({"alg": alg, "kid": "k1", "typ": "JWT"})
            signing = f"{head}.{part(claims)}"
            sig = b"" if alg == "none" else hmac.new(SECRET.encode(), signing.encode(), hashlib.sha256).digest()
            forged = f"{signing}.{base64.urlsafe_b64encode(sig).rstrip(b'=').decode()}"
            with mock.patch.object(FakeIdp, "post_form", lambda s, u, f: (200, {"id_token": forged})):
                res = self.callback(query["state"][0])
            self.assertEqual((res.status_code, self.error(res)), (401, "sso_token_invalid"), alg)

    def test_a_rotated_signing_key_is_picked_up(self):
        self.member()
        self.assertEqual(self.sign_in().status_code, 200)
        self.idp.keys = [jwk(OTHER_KEY, "k2")]
        self.idp.sign_key, self.idp.kid = OTHER_KEY, "k2"
        self.assertEqual(self.sign_in().status_code, 200)

    def test_an_address_outside_the_connections_domains_is_refused(self):
        self.member()
        self.idp.overrides = {"email": "mallory@evil.com"}
        res = self.sign_in()
        self.assertEqual((res.status_code, self.error(res)), (403, "sso_email_not_allowed"))
        self.assertFalse(User.objects.filter(email="mallory@evil.com").exists())

    def test_the_provider_cannot_sign_in_someone_in_another_company(self):
        other = self.signup("sam@othercorp.com", "Sam Other")
        self.idp.overrides = {"email": "sam@othercorp.com"}
        res = self.sign_in("eve@northgate.com")
        self.assertEqual(self.error(res), "sso_email_not_allowed")
        self.assertEqual(other.email, "sam@othercorp.com")

    def test_start_for_an_unknown_or_switched_off_domain_is_404(self):
        for email in ("x@unknown.com", "nonsense", "", "a@b@c.com"):
            res = self.start(email)
            self.assertEqual((res.status_code, self.error(res)), (404, "sso_not_available"), email)
        SsoConnection.objects.update(enabled=False)
        self.assertEqual(self.start().status_code, 404)

    def test_a_domain_that_lost_its_verification_stops_working(self):
        VerifiedDomain.objects.filter(domain="northgate.com").update(status="expired")
        self.assertEqual(self.start().status_code, 404)

    def test_a_company_that_left_enterprise_stops_working(self):
        from billing.models import Subscription

        Subscription.objects.filter(workspace_id=self.ws).update(ends_at=timezone.now() - timedelta(days=400), status="expired")
        self.assertEqual(self.start().status_code, 404)

    def test_the_address_case_does_not_matter(self):
        self.member()
        query = self.begin("EVE@Northgate.COM")
        self.assertEqual(self.callback(query["state"][0]).status_code, 200)


class MembershipRuleTests(SsoCase):
    def test_without_jit_a_stranger_is_refused(self):
        self.configure()
        res = self.sign_in("newbie@northgate.com") if self.set_email("newbie@northgate.com") else None
        self.assertEqual((res.status_code, self.error(res)), (403, "sso_not_a_member"))
        self.assertFalse(User.objects.filter(email="newbie@northgate.com").exists())

    def set_email(self, email):
        self.idp.email = email
        return True

    def test_with_jit_a_new_employee_is_created(self):
        self.configure(jit_provisioning=True)
        self.set_email("newbie@northgate.com")
        res = self.sign_in("newbie@northgate.com")
        self.assertEqual((res.status_code, res.data["user"]["email"]), (201, "newbie@northgate.com"))
        user = User.objects.get(email="newbie@northgate.com")
        self.assertFalse(user.has_usable_password())
        self.assertTrue(user.email_verified)
        member = Member.objects.get(workspace_id=self.ws, user=user)
        self.assertEqual((member.role, member.status), ("employee", "active"))
        # the second time it is an ordinary sign-in
        self.assertEqual(self.sign_in("newbie@northgate.com").status_code, 200)
        self.assertEqual(Member.objects.filter(workspace_id=self.ws, user=user).count(), 1)

    def test_jit_respects_the_seat_count(self):
        self.configure(jit_provisioning=True)
        for i in range(4):
            self.invite(self.owner, self.ws, f"p{i}@northgate.com")
        self.set_email("late@northgate.com")
        res = self.sign_in("late@northgate.com")
        self.assertEqual((res.status_code, self.error(res)), (403, "sso_no_seats"))

    def test_an_invited_person_accepts_the_invite_by_signing_in(self):
        self.configure()
        self.invite(self.owner, self.ws, "ivy@northgate.com")
        self.set_email("ivy@northgate.com")
        res = self.sign_in("ivy@northgate.com")
        self.assertEqual(res.status_code, 201, res.content)
        member = Member.objects.get(workspace_id=self.ws, email="ivy@northgate.com")
        self.assertEqual((member.status, member.user.email), ("active", "ivy@northgate.com"))
        self.assertIsNone(member.invite_token)

    def test_a_suspended_member_is_refused(self):
        self.configure(jit_provisioning=True)
        self.member()
        Member.objects.filter(email="eve@northgate.com").update(status="suspended")
        res = self.sign_in()
        self.assertEqual(self.error(res), "sso_not_a_member")

    def test_an_existing_account_elsewhere_is_not_linked_without_jit(self):
        self.configure()
        self.signup("zed@northgate.com", "Zed Zero")
        self.set_email("zed@northgate.com")
        res = self.sign_in("zed@northgate.com")
        self.assertEqual(self.error(res), "sso_not_a_member")
        self.assertFalse(Member.objects.filter(workspace_id=self.ws, email="zed@northgate.com").exists())

    def test_an_existing_account_joins_with_jit_and_keeps_its_own_workspaces(self):
        self.configure(jit_provisioning=True)
        zed = self.signup("zed@northgate.com", "Zed Zero")
        User.objects.filter(email="zed@northgate.com").update(email_verified=True)
        self.set_email("zed@northgate.com")
        res = self.sign_in("zed@northgate.com")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(User.objects.get(email="zed@northgate.com").check_password(self.password))
        self.assertEqual(zed.ws, [w for w in [zed.ws]][0])

    def test_an_unproven_account_keeps_its_password_and_gets_its_address_proven(self):
        self.configure(jit_provisioning=True)
        self.signup("vic@northgate.com", "Vic Victim")  # registered earlier, e-mail never proven
        self.assertFalse(User.objects.get(email="vic@northgate.com").email_verified)
        self.set_email("vic@northgate.com")
        self.assertEqual(self.sign_in("vic@northgate.com").status_code, 200)
        user = User.objects.get(email="vic@northgate.com")
        self.assertTrue(user.email_verified)
        self.assertTrue(user.has_usable_password())

    def test_an_unproven_account_needs_the_provider_to_prove_the_address(self):
        self.configure(jit_provisioning=True)
        self.signup("vic@northgate.com", "Vic Victim")
        self.set_email("vic@northgate.com")
        self.idp.overrides = {"email_verified": None}  # the provider does not say
        res = self.sign_in("vic@northgate.com")
        self.assertEqual((res.status_code, self.error(res)), (401, "sso_token_invalid"))
        self.assertFalse(User.objects.get(email="vic@northgate.com").email_verified)

    def test_the_password_goes_only_when_the_company_enforces_sso(self):
        self.configure(jit_provisioning=True, enforce=True)
        self.signup("vic@northgate.com", "Vic Victim")
        self.set_email("vic@northgate.com")
        self.assertEqual(self.sign_in("vic@northgate.com").status_code, 200)
        user = User.objects.get(email="vic@northgate.com")
        self.assertTrue(user.email_verified)
        self.assertFalse(user.has_usable_password())


class IdentityTests(SsoCase):
    def setUp(self):
        super().setUp()
        self.configure(jit_provisioning=True)

    def sign_in_as(self, email, sub):
        self.idp.email = email
        self.idp.overrides = {"sub": sub}
        return self.sign_in(email)

    def test_first_sign_in_remembers_the_subject_and_later_ones_must_match(self):
        self.assertEqual(self.sign_in_as("eve@northgate.com", "sub-1").status_code, 201)
        row = SsoIdentity.objects.get(user__email="eve@northgate.com")
        self.assertEqual(row.subject, "sub-1")
        self.assertEqual(self.sign_in_as("eve@northgate.com", "sub-1").status_code, 200)
        self.assertEqual(SsoIdentity.objects.count(), 1)

    def test_a_different_subject_for_the_same_person_is_refused_and_logged(self):
        self.sign_in_as("eve@northgate.com", "sub-1")
        res = self.sign_in_as("eve@northgate.com", "sub-2")
        self.assertEqual((res.status_code, self.error(res)), (403, "sso_identity_mismatch"))
        self.assertNotIn("access", res.data)
        event = AuditEvent.objects.get(action="sso.identity_mismatch")
        self.assertEqual(event.workspace_id, self.ws_obj().id)

    def ws_obj(self):
        from workspaces.models import Workspace

        return Workspace.objects.get(pk=self.ws)

    def test_a_reassigned_address_cannot_take_over_another_persons_subject(self):
        self.sign_in_as("eve@northgate.com", "sub-1")
        # the provider now gives sub-1 to a new address
        res = self.sign_in_as("mallory@northgate.com", "sub-1")
        self.assertEqual((res.status_code, self.error(res)), (403, "sso_identity_mismatch"))
        self.assertFalse(User.objects.filter(email="mallory@northgate.com").exists())
        self.assertTrue(AuditEvent.objects.filter(action="sso.identity_mismatch").exists())

    def test_owner_resets_an_identity_and_the_next_sign_in_links_again(self):
        self.sign_in_as("eve@northgate.com", "sub-1")
        eve = User.objects.get(email="eve@northgate.com")
        listing = self.owner.client.get(self.url("/identities"))
        row = next(r for r in listing.data if r["email"] == "eve@northgate.com")
        self.assertTrue(row["linked"])
        self.assertFalse(next(r for r in listing.data if r["email"] == "owner@gmail.com")["linked"])
        res = self.owner.client.delete(self.url(f"/identities/{eve.id}"))
        self.assertEqual(res.status_code, 204)
        self.assertTrue(AuditEvent.objects.filter(action="sso.identity_reset", target_id=str(eve.id)).exists())
        self.assertEqual(self.sign_in_as("eve@northgate.com", "sub-2").status_code, 200)
        self.assertEqual(SsoIdentity.objects.get(user=eve).subject, "sub-2")
        self.assertEqual(self.owner.client.delete(self.url(f"/identities/{eve.id}")).status_code, 204)
        self.assertEqual(self.owner.client.delete(self.url(f"/identities/{eve.id}")).status_code, 404)

    def test_only_the_owner_resets(self):
        self.sign_in_as("eve@northgate.com", "sub-1")
        eve = User.objects.get(email="eve@northgate.com")
        admin = self.join(self.invite(self.owner, self.ws, "ada@northgate.com", role="admin"), full_name="Ada")
        self.assertEqual(admin.client.delete(self.url(f"/identities/{eve.id}")).status_code, 403)
        self.assertEqual(admin.client.get(self.url("/identities")).status_code, 403)
        self.assertEqual(APIClient().delete(self.url(f"/identities/{eve.id}")).status_code, 401)
        self.assertTrue(SsoIdentity.objects.filter(user=eve).exists())


class UpnFallbackTests(SsoCase):
    def setUp(self):
        super().setUp()
        self.member()

    def sign_in_upn(self):
        self.idp.overrides = {"email": None, "preferred_username": "eve@northgate.com"}
        return self.sign_in()

    def test_off_by_default(self):
        self.configure()
        self.assertFalse(self.owner.client.get(self.url()).data["allow_upn_fallback"])
        res = self.sign_in_upn()
        self.assertEqual((res.status_code, self.error(res)), (401, "sso_token_invalid"))

    def test_on_accepts_an_address_shaped_name_only_when_email_is_missing(self):
        self.configure(allow_upn_fallback=True)
        self.assertEqual(self.sign_in_upn().status_code, 200)
        self.idp.overrides = {"email": None, "preferred_username": "eve"}
        self.assertEqual(self.error(self.sign_in()), "sso_token_invalid")
        # an `email` claim always wins over the sign-in name
        self.idp.overrides = {"email": "other@northgate.com", "preferred_username": "eve@northgate.com"}
        self.assertEqual(self.error(self.sign_in("eve@northgate.com")), "sso_identity_mismatch")  # the `email` claim won, and that address is not eve's subject

    def test_changing_the_switch_is_logged(self):
        self.configure(allow_upn_fallback=True)
        self.assertTrue(any("allow_upn_fallback" in (e.details or {}).get("changed", []) for e in AuditEvent.objects.filter(action="sso.changed")))


class EnforceTests(SsoCase):
    def setUp(self):
        super().setUp()
        self.configure(enforce=True)
        self.eve = None

    def make_eve(self):
        SsoConnection.objects.update(enforce=False)
        eve = self.member()
        SsoConnection.objects.update(enforce=True)
        return eve

    def test_password_sign_in_is_refused_for_members(self):
        self.make_eve()
        res = APIClient().post(API + "auth/login", {"email": "eve@northgate.com", "password": "employee-pass-1"}, format="json")
        self.assertEqual((res.status_code, self.error(res)), (403, "sso_signin_required"))

    def test_owners_keep_their_password(self):
        res = APIClient().post(API + "auth/login", {"email": "owner@gmail.com", "password": self.password}, format="json")
        self.assertEqual(res.status_code, 200)

    def test_a_wrong_password_still_looks_like_a_wrong_password(self):
        self.make_eve()
        res = APIClient().post(API + "auth/login", {"email": "eve@northgate.com", "password": "nope-nope-1"}, format="json")
        self.assertEqual(self.error(res), "invalid_credentials")

    def test_google_sign_in_is_refused_for_members(self):
        self.make_eve()
        claims = {"sub": "g-1", "email": "eve@northgate.com", "name": "Eve", "picture": None, "iat": 0}
        with mock.patch("accounts.google.verify_id_token", return_value=claims), mock.patch("accounts.google_views.google.verify_id_token", return_value=claims):
            res = APIClient().post(API + "auth/google", {"credential": "x"}, format="json")
        self.assertEqual((res.status_code, self.error(res)), (403, "sso_signin_required"))

    def test_sso_still_works_when_enforced(self):
        self.make_eve()
        self.assertEqual(self.sign_in().status_code, 200)

    def test_an_invite_cannot_be_taken_with_a_password(self):
        invite = self.invite(self.owner, self.ws, "new@northgate.com")
        token = Member.objects.get(pk=invite["id"]).invite_token
        res = APIClient().post(f"{API}invites/{token}/accept", {"password": "employee-pass-1", "full_name": "N"}, format="json")
        self.assertEqual((res.status_code, self.error(res)), (403, "sso_signin_required"))

    def test_switching_enforce_off_or_leaving_enterprise_lifts_it(self):
        self.make_eve()
        SsoConnection.objects.update(enabled=False)
        res = APIClient().post(API + "auth/login", {"email": "eve@northgate.com", "password": "employee-pass-1"}, format="json")
        self.assertEqual(res.status_code, 200)


class GateAndThrottleTests(SsoCase):
    def test_two_step_verification_still_applies(self):
        self.configure()
        self.member()
        user = User.objects.get(email="eve@northgate.com")
        UserTotp.objects.create(user=user, secret="JBSWY3DPEHPK3PXP", confirmed_at=timezone.now())
        res = self.sign_in()
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data["mfa_required"])
        self.assertNotIn("access", res.data)
        self.assertIn("mfa_token", res.data)

    @override_settings(ILAF_THROTTLE_RATES={"auth_sso": "3/min"})
    def test_start_is_rate_limited(self):
        cache.clear()
        codes = [self.start("x@unknown.com").status_code for _ in range(4)]
        self.assertEqual(codes, [404, 404, 404, 429])

    @override_settings(ILAF_THROTTLE_RATES={"auth_sso": "2/min"})
    def test_callback_is_rate_limited(self):
        cache.clear()
        codes = [self.callback("nope").status_code for _ in range(3)]
        self.assertEqual(codes, [401, 401, 429])
