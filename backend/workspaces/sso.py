"""Company single sign-on with OpenID Connect (Enterprise feature `sign_in_rules`).

Works with any standards-following provider (Microsoft Entra ID, Google Workspace, Okta, Auth0, Keycloak): the owner enters the
issuer URL, client id and client secret; everything else comes from `{issuer}/.well-known/openid-configuration`.

The flow is the authorization code flow with PKCE, a one-time `state` and a `nonce`:

1. `start_login`: the web app sends the e-mail. The domain picks the company's connection. A `SsoLoginState` row (state hash,
   nonce, PKCE verifier, a hash of a random value only that browser holds) is saved on the SERVER, valid 10 minutes, so no cookie
   (and no cross-site cookie trouble) is needed. The answer is the provider's authorize URL.
2. The provider redirects the browser to the WEB app (`/auth/sso/callback?code&state`), which POSTs code and state to the API.
3. `complete_login`: the row is consumed (single use), the code is exchanged at the token endpoint (client secret, PKCE
   verifier), and the ID token is verified completely: RS256 signature against the provider's cached JWKS, `iss`, `aud` (and
   `azp`), `exp`, `iat`, `nonce`, an `email` claim that is not marked unverified, and an e-mail domain the connection lists
   (and the company still has verified). Then the account is found or created (`resolve_member`) and the normal sign-in
   steps (2-step gate, tokens) follow in accounts/sso_views.py.

Security notes
- Every address this module calls (discovery, token endpoint, JWKS) passes the same SSRF guard as the company webhooks
  (`leads.webhooks.check_target`: https only, public addresses only, the connection is pinned to the checked address, redirects are never
  followed). The authorize URL is only shown to the browser, so it needs https and nothing more.
- Only RS256 is accepted (what Entra, Google, Okta, Auth0 and Keycloak sign with by default). `none`, HS256 and unknown
  algorithms are refused, so the secret can never be used as an HMAC key by an attacker.
- Listed domains must be e-mail domains the company verified (security.company, mailbox proof). A domain that loses its
  verification stops working at once, because it is checked again at every sign-in.
- The client secret is encrypted with crm.crypto (keys from CRM_ENCRYPTION_KEY or SECRET_KEY) and is never returned.
- A person with an existing account is let in only when they are already a member here (or were invited), or when JIT is on.
  Their account is never linked to another company's. An existing account whose e-mail was never proven loses its password
  (otherwise whoever pre-registered the address could keep using it).
"""
import base64
import hashlib
import hmac
import http.client
import json
import re
import secrets
import time
import urllib.parse
from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone

from crm import crypto
from ilaf import rsa
from ilaf.errors import ApiError, validation_error
from leads import webhooks

from .models import Member, SsoConnection, SsoIdentity, SsoLoginState

STATE_LIFETIME = timedelta(minutes=10)
DISCOVERY_MAX_AGE = timedelta(hours=24)
JWKS_CACHE_SECONDS = 3600
LEEWAY_SECONDS = 60
HTTP_TIMEOUT = 5
BODY_CAP = 256 * 1024
SCOPES = "openid email profile"
CALLBACK_PATH = "/auth/sso/callback"
MAX_DOMAINS = 10  # the text "Use up to 10 domains." below names the same number


def redirect_uri():
    return settings.WEB_BASE_URL.rstrip("/") + CALLBACK_PATH


# ---------------------------------------------------------------- errors (fixed messages; Arabic in ilaf/locale_ar_errors.py)
def not_available():
    return ApiError("sso_not_available", "Single sign-on is not set up for this email address.", 404)


def login_failed():
    return ApiError("sso_login_failed", "We could not complete the single sign-on. Please start again.", 401)


def token_invalid():
    return ApiError("sso_token_invalid", "The sign-in from your company could not be verified. Please try again.", 401)


def provider_down():
    return ApiError("sso_provider_unavailable", "Your company's sign-in service did not answer. Please try again.", 503)


def email_not_allowed():
    return ApiError("sso_email_not_allowed", "This email address is not part of your company's single sign-on.", 403)


def not_a_member():
    return ApiError("sso_not_a_member", "You are not a member of this company yet. Ask your admin to invite you.", 403)


def no_seats():
    return ApiError("sso_no_seats", "Your company has no free seats left. Ask your admin to add seats.", 403)


def identity_mismatch():
    return ApiError(
        "sso_identity_mismatch",
        "This sign-in does not match the account linked to it. Ask your company owner to reset your single sign-on link.", 403,
    )


def sso_required():
    return ApiError(
        "sso_signin_required", "Your company requires single sign-on. Use the Sign in with SSO link.", 403,
    )


# ---------------------------------------------------------------- secret
def set_secret(conn, plain):
    conn.client_secret_enc = crypto.encrypt(plain)


def get_secret(conn):
    try:
        return crypto.decrypt(conn.client_secret_enc)
    except crypto.CannotDecrypt:
        return ""


# ---------------------------------------------------------------- HTTP (the seams tests replace: fetch_json, post_form)
def _request(method, url, body=None, headers=None):
    parts, port, ip = webhooks.check_target(url)
    conn_class = webhooks._PinnedHTTPS if parts.scheme == "https" else webhooks._PinnedHTTP
    conn = conn_class(parts.hostname, ip, port, HTTP_TIMEOUT)
    path = parts.path or "/"
    if parts.query:
        path += "?" + parts.query
    deadline = time.monotonic() + HTTP_TIMEOUT * 2
    try:
        conn.request(method, path, body=body, headers={"Accept": "application/json", **(headers or {})})
        response = conn.getresponse()
        chunks, size = [], 0
        while size <= BODY_CAP:
            if time.monotonic() > deadline:
                raise TimeoutError("deadline")
            chunk = response.read(4096)
            if not chunk:
                break
            chunks.append(chunk)
            size += len(chunk)
        if size > BODY_CAP:
            raise ValueError("answer too large")
        return response.status, b"".join(chunks).decode("utf-8", "replace")
    finally:
        conn.close()


def _json_answer(status, text):
    try:
        data = json.loads(text)
    except ValueError:
        data = None
    return status, data


def fetch_json(url):
    """GET `url` and return the decoded JSON object. Raises webhooks.UnsafeTarget for a forbidden address and OSError or
    ValueError for anything that goes wrong on the way."""
    status, data = _json_answer(*_request("GET", url))
    if status != 200 or not isinstance(data, dict):
        raise ValueError(f"unexpected answer {status}")
    return data


def post_form(url, fields):
    """POST a form and return (status, decoded JSON or None)."""
    body = urllib.parse.urlencode(fields)
    return _json_answer(*_request("POST", url, body, {"Content-Type": "application/x-www-form-urlencoded"}))


NETWORK_ERRORS = (OSError, ValueError, http.client.HTTPException, TimeoutError)


# ---------------------------------------------------------------- the issuer address
def clean_issuer(raw):
    """The issuer as stored: an https address without credentials, query or fragment. Raises a field error otherwise."""
    value = (raw or "").strip()
    try:
        parts = urllib.parse.urlsplit(value)
        hostname = parts.hostname
        parts.port  # noqa: B018 - raises ValueError for a bad port
    except ValueError:
        raise validation_error({"issuer": ["Enter the full issuer address, such as https://login.example.com."]})
    allowed = ("https", "http") if webhooks.allow_private_targets() else ("https",)
    if parts.scheme not in allowed or not hostname:
        raise validation_error({"issuer": ["The issuer must be a web address starting with https://"]})
    if parts.username or parts.password or parts.query or parts.fragment:
        raise validation_error({"issuer": ["Remove the user name, password, question mark and # part from the issuer address."]})
    if len(value) > 300:
        raise validation_error({"issuer": ["That address is too long."]})
    try:
        webhooks.check_target(value)
    except webhooks.UnsafeTarget as exc:
        raise validation_error({"issuer": [str(exc)]})
    return value


def discovery_url(issuer):
    return issuer.rstrip("/") + "/.well-known/openid-configuration"


def read_discovery(issuer):
    """Fetch and validate the provider's configuration. Returns the dict or raises validation_error on the issuer field."""
    try:
        doc = fetch_json(discovery_url(issuer))
    except webhooks.UnsafeTarget as exc:
        raise validation_error({"issuer": [str(exc)]})
    except NETWORK_ERRORS:
        raise validation_error({"issuer": ["We could not read the sign-in settings from that address. Check the issuer address."]})
    if str(doc.get("issuer", "")).rstrip("/") != issuer.rstrip("/"):
        raise validation_error({"issuer": ["The provider answered with a different issuer. Copy the issuer exactly as the provider shows it."]})
    for key in ("authorization_endpoint", "token_endpoint", "jwks_uri"):
        value = doc.get(key)
        if not isinstance(value, str) or not value.startswith(("https://", "http://" if webhooks.allow_private_targets() else "https://")):
            raise validation_error({"issuer": ["The provider's settings are incomplete (they have no address for sign-in)."]})
    algs = doc.get("id_token_signing_alg_values_supported")
    if isinstance(algs, list) and "RS256" not in algs:
        raise validation_error({"issuer": ["The provider does not sign with RS256, which is what this product supports."]})
    return {k: doc[k] for k in ("issuer", "authorization_endpoint", "token_endpoint", "jwks_uri") if k in doc}


def discovery_of(conn, refresh=False):
    """The cached provider configuration, refreshed when older than a day (a stale copy is used when the provider is down)."""
    fresh = conn.discovery and conn.discovery_checked_at and timezone.now() - conn.discovery_checked_at < DISCOVERY_MAX_AGE
    if fresh and not refresh:
        return conn.discovery
    try:
        doc = read_discovery(conn.issuer)
    except ApiError:
        if conn.discovery:
            return conn.discovery
        raise provider_down()
    conn.discovery, conn.discovery_checked_at = doc, timezone.now()
    conn.save(update_fields=["discovery", "discovery_checked_at"])
    return doc


# ---------------------------------------------------------------- saving
def _domains_clean(workspace, raw):
    from security import company

    if not isinstance(raw, list):
        raise validation_error({"domains": ["Send the domains as a list."]})
    out = []
    for item in raw:
        domain = company.normalise_domain(str(item or ""))
        if domain and domain not in out:
            out.append(domain)
    if len(out) > MAX_DOMAINS:
        raise validation_error({"domains": ["Use up to 10 domains."]})
    verified = set(company.verified_domains(workspace))
    unverified = [d for d in out if d not in verified]
    if unverified:
        raise validation_error({"domains": ["Verify these domains first (Settings > Security), then pick them here."]})
    return out


def connection_json(workspace, conn):
    """What the owner sees. The secret is never included, only whether one is saved."""
    from billing.services import enterprise_allowed

    base = {"redirect_uri": redirect_uri(), "available": enterprise_allowed(workspace)}
    if conn is None:
        return {**base, "configured": False, "issuer": "", "client_id": "", "has_secret": False, "domains": [], "enabled": False,
                "jit_provisioning": False, "enforce": False, "allow_upn_fallback": False, "last_error": "", "checked_at": None}
    return {
        **base, "configured": True, "issuer": conn.issuer, "client_id": conn.client_id, "has_secret": bool(conn.client_secret_enc),
        "domains": list(conn.domains or []), "enabled": conn.enabled, "jit_provisioning": conn.jit_provisioning,
        "enforce": conn.enforce, "allow_upn_fallback": conn.allow_upn_fallback, "last_error": conn.last_error,
        "checked_at": conn.discovery_checked_at.isoformat().replace("+00:00", "Z") if conn.discovery_checked_at else None,
    }


def save_connection(request, workspace, data):
    """Create or change the connection from the owner's PUT body. Returns the SsoConnection.

    Turning things on needs Enterprise; switching them off stays possible on any plan."""
    from billing.services import require_enterprise
    from operations import audit

    if workspace.kind != "company":
        raise validation_error({"issuer": ["Single sign-on is only available on company workspaces."]})
    conn = SsoConnection.objects.filter(workspace=workspace).first()
    old = connection_json(workspace, conn)
    enabled = bool(data.get("enabled", conn.enabled if conn else False))
    enforce = bool(data.get("enforce", conn.enforce if conn else False))
    jit = bool(data.get("jit_provisioning", conn.jit_provisioning if conn else False))
    upn = bool(data.get("allow_upn_fallback", conn.allow_upn_fallback if conn else False))
    if conn is None or enabled or enforce or jit or upn:
        require_enterprise(workspace)
    issuer = clean_issuer(data["issuer"] if "issuer" in data else (conn.issuer if conn else ""))
    client_id = str(data.get("client_id", conn.client_id if conn else "") or "").strip()
    if not client_id or len(client_id) > 300:
        raise validation_error({"client_id": ["Enter the client id (application id) from your provider."]})
    domains = _domains_clean(workspace, data.get("domains", conn.domains if conn else []))
    new_secret = str(data.get("client_secret") or "").strip()
    if len(new_secret) > 500:
        raise validation_error({"client_secret": ["That secret is too long."]})
    if not new_secret and not (conn and conn.client_secret_enc):
        raise validation_error({"client_secret": ["Enter the client secret from your provider."]})
    if (enabled or enforce) and not domains:
        raise validation_error({"domains": ["Pick at least one verified domain to turn single sign-on on."]})
    if enforce and not enabled:
        raise validation_error({"enforce": ["Turn single sign-on on before you require it."]})
    discovery = read_discovery(issuer)  # also proves the provider is reachable and public
    with transaction.atomic():
        conn = conn or SsoConnection(workspace=workspace)
        conn.issuer = discovery["issuer"] if discovery["issuer"].rstrip("/") == issuer.rstrip("/") else issuer
        conn.client_id = client_id
        if new_secret:
            set_secret(conn, new_secret)
        conn.domains, conn.enabled, conn.enforce, conn.jit_provisioning = domains, enabled, enforce, jit
        conn.allow_upn_fallback = upn
        conn.discovery, conn.discovery_checked_at, conn.last_error = discovery, timezone.now(), ""
        conn.save()
    new = connection_json(workspace, conn)
    changed = sorted(k for k in ("issuer", "client_id", "domains", "enabled", "jit_provisioning", "enforce", "allow_upn_fallback") if old[k] != new[k])
    if new_secret:
        changed.append("client_secret")  # only the fact, never the value
    if changed:
        audit.log(request, workspace, "sso.changed", "sso", conn.id, conn.issuer, {"changed": changed})
    return conn


def delete_connection(request, workspace):
    from operations import audit

    conn = SsoConnection.objects.filter(workspace=workspace).first()
    if conn is None:
        return False
    audit.log(request, workspace, "sso.removed", "sso", conn.id, conn.issuer, {})
    conn.delete()
    return True


def identities_json(workspace):
    """Every active member with whether a provider identity is remembered for them."""
    conn = SsoConnection.objects.filter(workspace=workspace).first()
    known = {i.user_id: i for i in SsoIdentity.objects.filter(connection=conn)} if conn else {}
    out = []
    for m in Member.objects.filter(workspace=workspace, status="active", user__isnull=False).select_related("user"):
        row = known.get(m.user_id)
        out.append({
            "user_id": str(m.user_id), "email": m.user.email, "full_name": m.user.full_name, "linked": row is not None,
            "first_seen_at": row.first_seen_at.isoformat().replace("+00:00", "Z") if row else None,
            "last_seen_at": row.last_seen_at.isoformat().replace("+00:00", "Z") if row else None,
        })
    return out


def reset_identity(request, workspace, user_id):
    from operations import audit

    row = SsoIdentity.objects.filter(connection__workspace=workspace, user_id=user_id).select_related("user").first()
    if row is None:
        raise ApiError("not_found", "Not found.", 404)
    audit.log(request, workspace, "sso.identity_reset", "member", row.user_id, row.user.email, {})
    row.delete()


def check_connection(conn):
    """Fetch the provider's settings and its signing keys again. Returns {"ok", "step", "message"} and records last_error."""
    try:
        doc = read_discovery(conn.issuer)
    except ApiError as exc:
        message = " ".join(exc.detail.get("issuer", [])) if isinstance(exc.detail, dict) else str(exc.detail)
        return _tested(conn, False, "discovery", message or "Could not read the provider's settings.")
    conn.discovery, conn.discovery_checked_at = doc, timezone.now()
    try:
        keys = fetch_keys(doc["jwks_uri"])
    except webhooks.UnsafeTarget as exc:
        return _tested(conn, False, "keys", str(exc))
    except NETWORK_ERRORS:
        return _tested(conn, False, "keys", "The provider's signing keys could not be read.")
    if not keys:
        return _tested(conn, False, "keys", "The provider published no signing keys.")
    return _tested(conn, True, "ok", "")


def _tested(conn, ok, step, message):
    conn.last_error = "" if ok else message[:200]
    conn.save(update_fields=["discovery", "discovery_checked_at", "last_error"])
    return {"ok": ok, "step": step, "message": message}


# ---------------------------------------------------------------- the provider's signing keys
def fetch_keys(jwks_uri):
    doc = fetch_json(jwks_uri)
    keys = doc.get("keys")
    return [k for k in keys if isinstance(k, dict)] if isinstance(keys, list) else []


def _key_for(jwks_uri, kid):
    cache_key = "sso_jwks:" + hashlib.sha256(jwks_uri.encode()).hexdigest()
    for force in (False, True):  # a key that is not cached yet may be a freshly rotated one
        keys = None if force else cache.get(cache_key)
        if keys is None:
            try:
                keys = fetch_keys(jwks_uri)
            except NETWORK_ERRORS + (webhooks.UnsafeTarget,):
                raise provider_down()
            cache.set(cache_key, keys, JWKS_CACHE_SECONDS)
        for jwk in keys:
            if jwk.get("kid") == kid and jwk.get("kty") == "RSA" and jwk.get("use", "sig") == "sig":
                try:
                    return rsa.PublicKey.from_jwk(jwk)
                except rsa.RsaError:
                    return None
    return None


# ---------------------------------------------------------------- the ID token
def verify_id_token(conn, token, nonce, now=None):
    """The verified claims of an ID token for this connection, or ApiError."""
    if not isinstance(token, str) or not token or len(token) > 12000:
        raise token_invalid()
    try:
        header, claims, signing_input, signature = rsa.jwt_split(token)
    except rsa.RsaError:
        raise token_invalid()
    if header.get("alg") != "RS256" or not header.get("kid"):
        raise token_invalid()
    key = _key_for(discovery_of(conn)["jwks_uri"], str(header["kid"]))
    if key is None or not rsa.verify(signing_input, signature, key):
        raise token_invalid()
    now = int(now if now is not None else time.time())
    if str(claims.get("iss", "")) != conn.issuer:
        raise token_invalid()
    aud = claims.get("aud")
    audiences = aud if isinstance(aud, list) else [aud]
    if conn.client_id not in audiences:
        raise token_invalid()
    if len(audiences) > 1 and claims.get("azp") != conn.client_id:
        raise token_invalid()
    try:
        exp = int(claims.get("exp", 0))
        iat = int(claims.get("iat", now))
    except (TypeError, ValueError):
        raise token_invalid()
    if exp + LEEWAY_SECONDS < now or iat - LEEWAY_SECONDS > now:
        raise token_invalid()
    if not nonce or not hmac.compare_digest(str(claims.get("nonce") or ""), nonce):
        raise token_invalid()
    sub = str(claims.get("sub") or "")
    shape = r"[^@\s]+@[^@\s]+\.[^@\s]+"
    email = str(claims.get("email") or "").strip().lower()
    if not email and conn.allow_upn_fallback:
        # Entra often sends no `email`; the owner may accept the sign-in name when it looks like an address (admins can change it).
        upn = str(claims.get("preferred_username") or "").strip().lower()
        email = upn if re.fullmatch(shape, upn) else ""
    if not sub or not re.fullmatch(shape, email):
        raise token_invalid()
    if claims.get("email_verified") in (False, "false"):
        raise token_invalid()
    return {
        "sub": sub, "email": email, "name": str(claims.get("name") or "").strip()[:120],
        "email_verified": claims.get("email_verified") in (True, "true"),
    }


# ---------------------------------------------------------------- finding the connection
def _domain_of(email):
    return email.rsplit("@", 1)[-1].strip().lower() if "@" in email else ""


def active_domains(conn):
    """The connection's domains that the company still has verified."""
    from security import company

    verified = set(company.verified_domains(conn.workspace))
    return [d for d in (conn.domains or []) if d in verified]


def usable(conn):
    from billing.services import enterprise_allowed

    ws = conn.workspace
    return conn.enabled and ws.deleted_at is None and enterprise_allowed(ws)


def connection_for_email(email):
    domain = _domain_of(email)
    if not domain:
        return None
    for conn in SsoConnection.objects.filter(enabled=True).select_related("workspace"):
        if domain in active_domains(conn) and usable(conn):
            return conn
    return None


def workspace_enforces(workspace):
    """True when this company requires single sign-on (invites cannot be accepted with a password or Google)."""
    conn = SsoConnection.objects.filter(workspace=workspace, enabled=True, enforce=True).first()
    return conn is not None and usable(conn)


def enforced_for(user):
    """True when a company that requires single sign-on has this person as a non-owner member (owners keep password and Google
    sign-in, so a broken provider setting can never lock the company out of its own account)."""
    rows = Member.objects.filter(
        user=user, status="active", workspace__sso_connection__enabled=True, workspace__sso_connection__enforce=True,
        workspace__deleted_at__isnull=True,
    ).exclude(role="owner").select_related("workspace__sso_connection")
    return any(usable(m.workspace.sso_connection) for m in rows)


# ---------------------------------------------------------------- the flow
def _hash(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _challenge(verifier):
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")


def start_login(email, binding=""):
    """Returns the provider's authorize URL for this e-mail address, or raises 404 `sso_not_available`.

    Trade-off: a 404 tells a caller that a domain has no SSO (and a 200 that it has). The alternative, answering the same for
    every address, would leave people at a provider that rejects them. Company domains are public anyway; the route is throttled
    (`auth_sso`) and the answer reveals nothing about people or accounts."""
    email = (email or "").strip().lower()
    conn = connection_for_email(email) if len(email) <= 254 else None
    if conn is None:
        raise not_available()
    doc = discovery_of(conn)
    state, nonce, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(24), secrets.token_urlsafe(48)
    SsoLoginState.objects.filter(created_at__lt=timezone.now() - STATE_LIFETIME).delete()
    SsoLoginState.objects.create(
        state_hash=_hash(state), connection=conn, nonce=nonce, code_verifier=verifier, email=email,
        binding_hash=_hash(str(binding)[:200]) if binding else "",
    )
    query = urllib.parse.urlencode({
        "response_type": "code", "client_id": conn.client_id, "redirect_uri": redirect_uri(), "scope": SCOPES,
        "state": state, "nonce": nonce, "code_challenge": _challenge(verifier), "code_challenge_method": "S256",
        "login_hint": email,
    })
    sep = "&" if "?" in doc["authorization_endpoint"] else "?"
    return doc["authorization_endpoint"] + sep + query


def complete_login(code, state, binding=""):
    """Exchange the code and verify the ID token. Returns (connection, claims)."""
    if not isinstance(code, str) or not isinstance(state, str) or not code or not state or len(code) > 4000 or len(state) > 200:
        raise login_failed()
    row = SsoLoginState.objects.select_related("connection__workspace").filter(state_hash=_hash(state)).first()
    if row is None or SsoLoginState.objects.filter(pk=row.pk).delete()[0] != 1:  # single use, even when two calls race
        raise login_failed()
    if timezone.now() - row.created_at > STATE_LIFETIME:
        raise login_failed()
    if row.binding_hash and not hmac.compare_digest(row.binding_hash, _hash(str(binding)[:200])):
        raise login_failed()
    conn = row.connection
    if not usable(conn):
        raise not_available()
    doc = discovery_of(conn)
    try:
        status, answer = post_form(doc["token_endpoint"], {
            "grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri(), "client_id": conn.client_id,
            "client_secret": get_secret(conn), "code_verifier": row.code_verifier,
        })
    except webhooks.UnsafeTarget:
        raise provider_down()
    except NETWORK_ERRORS:
        _remember(conn, "The provider did not answer at the token address.")
        raise provider_down()
    if status != 200 or not isinstance(answer, dict) or not answer.get("id_token"):
        _remember(conn, "The provider refused the code. Check the client id, the client secret and the redirect address.")
        raise login_failed()
    try:
        claims = verify_id_token(conn, answer["id_token"], row.nonce)
    except ApiError as exc:
        if exc.status_code == 401:
            _remember(conn, "The sign-in token from the provider did not pass the checks.")
        raise
    if _domain_of(claims["email"]) not in active_domains(conn):
        raise email_not_allowed()
    if conn.last_error:
        _remember(conn, "")
    return conn, claims


def _remember(conn, message):
    SsoConnection.objects.filter(pk=conn.pk).update(last_error=message[:200])


def _refuse_identity(request, conn, user, claims):
    from operations import audit

    audit.log(
        request, conn.workspace, "sso.identity_mismatch", "member", user.id if user else "", claims["email"],
        {}, actor=user,
    )
    raise identity_mismatch()


def _check_identity(request, conn, user, claims):
    """Trust on first use: a known person must come back with the same provider id, and a provider id belongs to one person."""
    owner_of_sub = SsoIdentity.objects.filter(connection=conn, subject=claims["sub"]).first()
    if user is None:
        if owner_of_sub is not None:
            _refuse_identity(request, conn, None, claims)
        return
    mine = SsoIdentity.objects.filter(connection=conn, user=user).first()
    if (mine is not None and mine.subject != claims["sub"]) or (owner_of_sub is not None and owner_of_sub.user_id != user.id):
        _refuse_identity(request, conn, user, claims)


def _remember_identity(request, conn, user, claims):
    now = timezone.now()
    row = SsoIdentity.objects.filter(connection=conn, user=user).first()
    if row is not None:
        SsoIdentity.objects.filter(pk=row.pk).update(last_seen_at=now)
        return
    try:
        with transaction.atomic():
            SsoIdentity.objects.create(connection=conn, user=user, subject=claims["sub"], first_seen_at=now, last_seen_at=now)
    except IntegrityError:  # the same provider id was linked to someone else a moment ago
        _refuse_identity(request, conn, user, claims)


def resolve_member(conn, claims, request=None):
    """The (user, member, created) for a verified identity, following the rules in the module note, or ApiError."""
    from accounts.models import User
    from accounts.services import create_account

    from .services import accept_member, seats_left

    ws, email = conn.workspace, claims["email"]
    existing = User.objects.filter(email__iexact=email, deleted_at__isnull=True).first()
    _check_identity(request, conn, existing, claims)
    if existing is not None and not existing.email_verified and not claims.get("email_verified"):
        raise token_invalid()  # an account whose address was never proven needs the provider to prove it
    with transaction.atomic():
        user = existing
        member = None
        if user is not None:
            member = Member.objects.filter(workspace=ws, user=user).first()
        if member is None:
            member = Member.objects.filter(workspace=ws, email__iexact=email).first()
        if member is not None and member.status == "suspended":
            raise not_a_member()
        if member is None and not conn.jit_provisioning:
            raise not_a_member()
        if member is None or member.status == "invited":
            if member is None and seats_left(ws) < 1:
                raise no_seats()
        created = False
        if user is None:
            try:
                user = create_account(email, None, claims["name"] or email.split("@")[0].title(), email_verified=True)
            except IntegrityError:
                raise login_failed()
            created = True
        elif not user.email_verified:
            # The provider has proven the mailbox. The password stays, except when the company requires single sign-on:
            # then whoever registered the address earlier cannot keep a way in.
            user.email_verified = True
            fields = ["email_verified"]
            if conn.enforce:
                from accounts.services import revoke_refresh_tokens

                user.set_unusable_password()
                fields.append("password")
                user.save(update_fields=fields)
                revoke_refresh_tokens(user)
            else:
                user.save(update_fields=fields)
        if member is None:
            member = Member.objects.create(
                workspace=ws, user=user, email=user.email, full_name=user.full_name, role="employee", status="active",
                joined_at=timezone.now(),
            )
        elif member.status == "invited":
            accept_member(member, user, "")
        elif member.user_id is None:  # cannot happen for an active seat, kept so a damaged row never signs the wrong person in
            raise not_a_member()
    _remember_identity(request, conn, user, claims)
    return user, member, created
