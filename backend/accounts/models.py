import hashlib
import uuid

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models


class UserManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, email, password=None, **extra):
        if not email:
            raise ValueError("An email address is required.")
        user = self.model(email=email.strip().lower(), **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra):
        extra.setdefault("is_staff", True)
        extra.setdefault("is_superuser", True)
        return self.create_user(email, password, **extra)


ACCOUNT_TYPES = [("individual", "individual"), ("home_business", "home_business"), ("company", "company"), ("enterprise", "enterprise")]

STAFF_ROLES = [("none", "none"), ("read_only", "read_only"), ("support", "support"), ("admin", "admin")]


class User(AbstractBaseUser, PermissionsMixin):
    """An account that signs in with an email address (no username)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=120, blank=True)
    photo = models.ImageField(upload_to="users/", blank=True, null=True)
    # What the person said they use BENCH for at sign-up (it picks the dashboard layout; plans still decide what is allowed).
    account_type = models.CharField(max_length=14, choices=ACCOUNT_TYPES, default="individual")
    # The person's chosen language ("en", "ar"); empty until they choose one. Drives their e-mails and the web app.
    language = models.CharField(max_length=5, blank=True, default="")
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    # True once the address is proven (a Google sign-in, an e-mailed reset or invite link).
    # A password sign-up is not proven, so Google never links itself to such an account.
    email_verified = models.BooleanField(default=False)
    # Verified profiles: a proven person may show a small "Verified person" badge on their personal card and in Discover.
    show_verified_badge = models.BooleanField(default=True)
    # The Google account linked to this user (the stable "sub" id, never the address).
    google_sub = models.CharField(max_length=64, unique=True, null=True, blank=True)
    google_email = models.EmailField(blank=True)
    # Account deletion: the account is disabled at once and erased when the grace period ends.
    deletion_due_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)
    # The person's place in the product team's own back office (see the staff app). Customers have "none".
    staff_role = models.CharField(max_length=10, choices=STAFF_ROLES, default="none")
    # Consent to product-update e-mails (announcements). Transactional e-mails never depend on it.
    product_updates = models.BooleanField(default=False)
    # The people network (see the network app): set by our team, it shuts the person out of every network endpoint.
    network_banned = models.BooleanField(default=False)
    # Who may message this person ("connections": only accepted connections) and who may send them a connection request.
    network_messages = models.CharField(max_length=12, default="connections")
    network_requests = models.CharField(max_length=10, default="everyone")
    # Referral programme (see accounts/referrals.py): the person's own short code (made on first use) and who invited them.
    referral_code = models.CharField(max_length=8, unique=True, null=True, blank=True)
    referred_by = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="referred_users")

    objects = UserManager()
    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    def __str__(self):
        return self.email


class PasswordResetToken(models.Model):
    """A single-use reset token. Only the hash is stored, so a database leak cannot reset passwords."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="reset_tokens")
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    used_at = models.DateTimeField(null=True, blank=True)

    @staticmethod
    def hash_token(token):
        return hashlib.sha256(token.encode("utf-8")).hexdigest()


class EmailVerificationToken(models.Model):
    """A single-use "prove this e-mail address" token, e-mailed to the account's own address. Only the hash is stored.
    `email` is the address the link was sent to, so a link stops working if the account address changed meanwhile."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="verification_tokens")
    email = models.EmailField()
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    used_at = models.DateTimeField(null=True, blank=True)

    @staticmethod
    def hash_token(token):
        return hashlib.sha256(token.encode("utf-8")).hexdigest()


class ReferralReward(models.Model):
    """One reward for one referred person (unique, so it is given at most once). `pending`: the referrer has no workspace with a
    plan yet, the month is kept and given with their first plan payment. `capped`/`blocked`: no reward (yearly cap, same e-mail)."""

    STATUSES = [(s, s) for s in ("pending", "granted", "capped", "blocked")]

    referrer = models.ForeignKey(User, on_delete=models.CASCADE, related_name="referral_rewards")
    referred = models.OneToOneField(User, on_delete=models.CASCADE, related_name="referral_reward")
    status = models.CharField(max_length=8, choices=STATUSES, default="pending")
    days = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    granted_at = models.DateTimeField(null=True, blank=True)
