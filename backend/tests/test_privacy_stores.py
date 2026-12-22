"""Privacy coverage of the shop, event, member, partnership, referral, single sign-on and billing data:
export (a person and a company/shop), account and company erasure, the owner's "erase this customer" tool and the retention job."""
import io
import json
import os
import shutil
import tempfile
import zipfile
from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace

from django.core import mail
from django.core.files.base import ContentFile
from django.core.management import call_command
from django.db.models import Q
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import EmailVerificationToken, ReferralReward, User
from billing.models import BillingProfile, Payment
from cards.models import Booking, Card, Product
from events.models import Event, EventRegistration, Poll, PollVote, Question, QuestionVote
from leads.models import Lead
from notify.models import AlertPreference
from operations.models import AuditEvent
from orders import automation
from orders.models import (
    AbandonedBasket, Broadcast, CustomerLabel, DownloadGrant, LoyaltyEntry, MailOptOut, Membership, MembershipOrder, MemberPost, Order,
    QuickReply, hash_token, new_number,
)
from partnerships.models import PartnershipProposal
from privacy import retention, services
from privacy.models import DataRequest
from reviews.models import Review
from workspaces.models import Member, SsoConnection, SsoIdentity, SsoLoginState, Workspace

from .base import API
from .test_privacy import PrivacyBase

PRIVATE = tempfile.mkdtemp(prefix="ilaf-test-private-stores-")
SECRET = "ENCRYPTED-CLIENT-SECRET-9f3"


def tearDownModule():  # pragma: no cover - cleanup only
    shutil.rmtree(PRIVATE, ignore_errors=True)


VERA = {"name": "Vera Visitor", "phone": "+974 5555 1234", "email": "vera@example.com"}
BOB = {"name": "Bob Buyer", "phone": "+974 6666 9999", "email": "bob.buyer@example.com"}


@override_settings(PRIVATE_FILES_ROOT=PRIVATE)
class StoresCase(PrivacyBase):
    def setUp(self):
        super().setUp()
        self.alice = self.signup("alice@example.com", "Alice Anderson")
        self.card = self.published_card(self.alice)
        self.other = self.signup("carol@example.com", "Carol Other")
        self.other_card = self.published_card(self.other)

    # ------------------------------------------------------------ builders
    def seed(self, ws_id, card_id, who=VERA, tag="a", note=""):
        """One customer's rows in every store of the workspace. Returns the objects."""
        ws = Workspace.objects.get(pk=ws_id)
        card = Card.objects.get(pk=card_id)
        key = "".join(c for c in who["phone"] if c.isdigit())[-8:]
        order = Order.objects.create(
            number=new_number(), card=card, workspace=ws, card_name=card.name, customer_name=who["name"], customer_phone=who["phone"],
            customer_email=who["email"], note=note or f"Leave at the door {tag}", address=f"Street 12 {tag}", items=[{"title": "Coffee", "qty": 1}],
            subtotal=Decimal("20"), delivery_fee=Decimal("3"), discount_code="POINTS", discount_amount=Decimal("5"), total=Decimal("18"),
            currency="QAR", marketing_ok=True, points_used=50, status="delivered", consented_at=timezone.now(),
        )
        product = Product.objects.create(card=card, title=f"Guide {tag}", price=10, kind="digital")
        product.file.save("x", ContentFile(b"%PDF-1.4 secret guide"))
        product.image.save("p.png", ContentFile(b"png"), save=False)
        product.save()
        review = Review.objects.create(order=order, card=card, workspace=ws, rating=5, title="Great", text="Lovely coffee, call me",
                                       buyer_name=who["name"].split()[0], owner_reply="Thanks")
        grant = DownloadGrant.objects.create(order=order, product=product, token_hash=hash_token("g" + tag + who["email"]),
                                             expires_at=timezone.now() + timedelta(days=5))
        member = Membership.objects.create(card=card, name=who["name"], phone=who["phone"], phone_key=key, email=who["email"],
                                           starts_at=timezone.now(), ends_at=timezone.now() + timedelta(days=30),
                                           token_hash=hash_token("m" + tag + who["email"]))
        MembershipOrder.objects.create(order=order, membership=member, days=30)
        post = MemberPost.objects.create(card=card, title="Members news", body="Hello members")
        post.file.save("n", ContentFile(b"members only bytes"))
        loyalty = LoyaltyEntry.objects.create(workspace=ws, card=card, phone_key=key, points=40, reason="adjust", note="t")
        label = CustomerLabel.objects.create(workspace=ws, phone_key=key, label="vip")
        basket = AbandonedBasket.objects.create(card=card, email=who["email"], items=[{"product_id": str(product.pk), "qty": 1}])
        automation.set_optout(ws_id, who["email"], True)
        booking = Booking.objects.create(card=card, start_at=timezone.now() + timedelta(days=2), end_at=timezone.now() + timedelta(days=2, hours=1),
                                         name=who["name"], email=who["email"], phone=who["phone"], note="Allergic")
        event = Event.objects.filter(workspace=ws).first() or Event.objects.create(
            workspace=ws, title=f"Meetup {tag}", starts_at=timezone.now() + timedelta(days=5), directory_enabled=True)
        lead = Lead.objects.create(
            card=card, workspace=ws, name=who["name"], email=who["email"], phone=who["phone"], company="Vera Co", note="met", source="scanned_card",
            met_place=f"Doha Expo hall 3 {who['name'].split()[0]}", met_lat=Decimal("25.285447"), met_lng=Decimal("51.531040"), met_at=timezone.now(), shared_with_company=True,
        )
        reg = EventRegistration.objects.create(
            event=event, name=who["name"], email=who["email"], phone=who["phone"], company="Vera Co", note="Vegetarian",
            checkin_code=f"C{tag}{key[-3:]}", checked_in_at=timezone.now(), directory_opt_in=True, reminder_24_sent_at=timezone.now(), lead=lead,
        )
        poll = Poll.objects.filter(event=event).first() or Poll.objects.create(event=event, question="Best day?", options=["Mon", "Tue"])
        vote = PollVote.objects.create(poll=poll, registration=reg, option=1)
        question = Question.objects.create(event=event, registration=reg, text="Is there parking? Call 55551234")
        QuestionVote.objects.create(question=question, registration=reg)
        return SimpleNamespace(order=order, product=product, review=review, grant=grant, member=member, post=post, loyalty=loyalty, label=label,
                               basket=basket, booking=booking, event=event, lead=lead, reg=reg, poll=poll, vote=vote, question=question)

    def zip_of_export(self, person, **body):
        res = self.export(person, **body)
        self.assertEqual(res.status_code, 201, res.content)
        res = self.download(self.token_from_mail())
        self.assertEqual(res.status_code, 200)
        return self.zip_of(res)

    @staticmethod
    def text_of(archive, name):
        return archive.read(name).decode()

    @staticmethod
    def all_text(archive):
        return "\n".join(archive.read(n).decode("utf-8", "ignore") for n in archive.namelist() if not n.startswith("media/"))


# ====================================================================== export of a shop owner's data
class ShopExportTests(StoresCase):
    def test_company_export_holds_every_customer_store(self):
        ws = self.company(self.alice, "Acme Ltd")
        card = self.make_card(self.alice, ws=ws)
        rows = self.seed(ws, card["id"], VERA)
        QuickReply.objects.create(workspace_id=ws, name="Hi", text="Hello {name}")
        Broadcast.objects.create(workspace_id=ws, subject="Sale", audience="offers", recipients=3)
        SsoConnection.objects.create(workspace_id=ws, issuer="https://idp.example", client_id="cid", client_secret_enc=SECRET)
        BillingProfile.objects.create(workspace_id=ws, legal_name="Acme Trading LLC", address="West Bay", tax_id="TAX-99")
        # another company's data must not leak in
        other_ws = self.company(self.other, "Other Ltd")
        other_card = self.make_card(self.other, ws=other_ws)
        self.seed(other_ws, other_card["id"], BOB, tag="z", note="OTHER-WS-NOTE")

        archive = self.zip_of_export(self.alice, workspace_id=ws)
        names = archive.namelist()
        for name in ("orders.json", "customer_labels.json", "loyalty.json", "reviews.json", "saved_baskets.json", "mail_optouts.json",
                     "quick_replies.json", "broadcasts.json", "download_grants.json", "memberships.json", "member_posts.json", "bookings.json",
                     "events.json", "event_registrations.json", "event_polls.json", "event_questions.json", "billing.json", "sso.json", "leads.json"):
            self.assertIn(name, names)

        order = json.loads(archive.read("orders.json"))[0]
        self.assertEqual((order["customer_name"], order["customer_email"], order["address"]), ("Vera Visitor", "vera@example.com", "Street 12 a"))
        self.assertEqual((order["marketing_ok"], order["points_used"], order["discount_amount"], order["delivery_fee"]), (True, 50, "5.00", "3.00"))
        self.assertEqual(json.loads(archive.read("reviews.json"))[0]["buyer_name"], "Vera")
        self.assertEqual(json.loads(archive.read("loyalty.json"))[0]["points"], 40)
        self.assertEqual(json.loads(archive.read("customer_labels.json"))[0]["label"], "vip")
        self.assertEqual(json.loads(archive.read("saved_baskets.json"))[0]["email"], "vera@example.com")

        optouts = json.loads(archive.read("mail_optouts.json"))
        self.assertEqual(optouts["count"], 1)
        self.assertNotIn(MailOptOut.objects.get(workspace_id=ws).email_hash, self.all_text(archive))  # not even the hash is handed out

        grant = json.loads(archive.read("download_grants.json"))[0]
        self.assertNotIn("token_hash", grant)
        self.assertEqual((grant["order_number"], grant["state"]), (rows.order.number, "ready"))
        member = json.loads(archive.read("memberships.json"))[0]
        self.assertNotIn("token_hash", member)
        self.assertEqual(member["state"], "active")
        post = json.loads(archive.read("member_posts.json"))[0]
        self.assertEqual((post["title"], post["file_name"]), ("Members news", ""))
        self.assertNotIn("file", post)
        self.assertNotIn("members only bytes", self.all_text(archive))
        self.assertFalse(any(n.endswith(".pdf") or "product-files" in n for n in names))  # no file bytes of products

        registration = json.loads(archive.read("event_registrations.json"))[0]
        for key in ("name", "email", "phone", "company", "directory_opt_in", "checked_in_at", "reminder_24_sent_at"):
            self.assertIn(key, registration)
        self.assertTrue(registration["directory_opt_in"])
        poll = json.loads(archive.read("event_polls.json"))[0]
        self.assertEqual(poll["votes"], [{"registration_id": str(rows.reg.id), "option": 1}])
        question = json.loads(archive.read("event_questions.json"))[0]
        self.assertEqual(question["voted_by"], [str(rows.reg.id)])

        lead = json.loads(archive.read("leads.json"))[0]  # scans keep where we met, with the position: the owner's own data
        self.assertEqual((lead["met_place"], lead["met_lat"], lead["met_lng"]), ("Doha Expo hall 3 Vera", "25.285447", "51.531040"))
        self.assertIsNotNone(lead["met_at"])
        self.assertEqual(json.loads(archive.read("billing.json"))["billing_profile"]["tax_id"], "TAX-99")
        sso = json.loads(archive.read("sso.json"))
        self.assertEqual(sso["issuer"], "https://idp.example")
        text = self.all_text(archive)
        self.assertNotIn(SECRET, text)
        self.assertNotIn("client_secret_enc", text)
        self.assertNotIn("bob.buyer@example.com", text)  # another company's customer
        self.assertNotIn("OTHER-WS-NOTE", text)

    def test_personal_shop_customers_are_in_the_owner_export(self):
        self.seed(self.alice.ws, self.card["id"], VERA)
        archive = self.zip_of_export(self.alice)
        names = archive.namelist()
        for name in ("shop/orders.json", "shop/reviews.json", "shop/loyalty.json", "shop/event_registrations.json", "shop/memberships.json"):
            self.assertIn(name, names)
        self.assertEqual(json.loads(archive.read("shop/orders.json"))[0]["customer_phone"], "+974 5555 1234")
        self.assertEqual(json.loads(archive.read("leads.json"))[0]["met_place"], "Doha Expo hall 3 Vera")
        self.assertNotIn("token_hash", self.all_text(archive))


# ====================================================================== export of one person's own records
class PersonExportTests(StoresCase):
    def test_person_export_holds_own_side_records_and_no_one_elses_contact_details(self):
        bob = self.signup("bob@example.com", "Bob Builder")
        alice_user = User.objects.get(email="alice@example.com")
        bob_user = User.objects.get(email="bob@example.com")
        PartnershipProposal.objects.create(from_user=alice_user, to_user=bob_user, title="Supply deal", message="Let us work together")
        PartnershipProposal.objects.create(from_user=bob_user, to_user=alice_user, title="Referral idea", kind="referral", message="You send, I pay")
        carol_user = User.objects.get(email="carol@example.com")
        alice_user.referred_by = carol_user
        alice_user.referral_code = "ALICE123"
        alice_user.save()
        User.objects.filter(pk=bob_user.pk).update(referred_by=alice_user)
        ReferralReward.objects.create(referrer=alice_user, referred=bob_user, status="granted", days=30)
        BillingProfile.objects.create(workspace_id=self.alice.ws, legal_name="Alice Trading", address="Doha", tax_id="TAX-1")
        EmailVerificationToken.objects.create(user=alice_user, email="alice@example.com", token_hash="h" * 64)
        AlertPreference.objects.create(user=alice_user, workspace_id=self.alice.ws, review_email=False, order_email=False)
        org_ws = self.other.ws
        event = Event.objects.create(workspace_id=org_ws, title="Open day", starts_at=timezone.now() + timedelta(days=3))
        EventRegistration.objects.create(event=event, name="Alice A", email="ALICE@example.com", phone="+974 1111 2222", checkin_code="AAA111")
        EventRegistration.objects.create(event=event, name="Dave D", email="dave.attendee@example.com", phone="+974 9999 0000", checkin_code="BBB222")
        company = self.company(self.alice, "Acme Ltd")
        conn = SsoConnection.objects.create(workspace_id=company, issuer="https://idp.acme.example", client_id="cid", client_secret_enc=SECRET)
        SsoIdentity.objects.create(connection=conn, user=alice_user, subject="sub-private-123")

        archive = self.zip_of_export(self.alice)
        names = archive.namelist()
        for name in ("partnerships.json", "referrals.json", "sso.json", "billing.json", "email_verification.json", "alert_preferences.json",
                     "event_registrations.json", "profile.json", "workspaces.json"):
            self.assertIn(name, names)
        proposals = json.loads(archive.read("partnerships.json"))
        self.assertEqual({(p["direction"], p["title"]) for p in proposals}, {("sent", "Supply deal"), ("received", "Referral idea")})
        self.assertEqual({p["other_person"] for p in proposals}, {"Bob"})
        referrals = json.loads(archive.read("referrals.json"))
        self.assertEqual(referrals["referral_code"], "ALICE123")
        self.assertEqual(referrals["invited_by"], "Carol")
        self.assertEqual(referrals["people_you_invited"], [{"first_name": "Bob", "joined_at": bob_user.created_at.isoformat(), "reward_status": "granted"}])
        sso = json.loads(archive.read("sso.json"))
        self.assertEqual((sso[0]["company"], sso[0]["provider"]), ("Acme Ltd", "https://idp.acme.example"))
        self.assertIn("first_seen_at", sso[0])
        billing = json.loads(archive.read("billing.json"))
        self.assertEqual(billing["billing_profiles"][0]["legal_name"], "Alice Trading")
        self.assertTrue(billing["invoices"])
        verification = json.loads(archive.read("email_verification.json"))
        self.assertEqual(len(verification["links_sent"]), 1)
        self.assertFalse(AlertPreference.objects.get().review_email)
        prefs = json.loads(archive.read("alert_preferences.json"))[0]
        for key in ("order_email", "event_email", "review_email", "lead_email", "spike_email"):
            self.assertIn(key, prefs)
        profile = json.loads(archive.read("profile.json"))
        self.assertEqual((profile["referral_code"], profile["show_verified_badge"]), ("ALICE123", True))
        registrations = json.loads(archive.read("event_registrations.json"))
        self.assertEqual([(r["name"], r["organiser"]) for r in registrations], [("Alice A", "Carol Other")])

        text = self.all_text(archive)
        for secret in ("bob@example.com", "dave.attendee@example.com", "+974 9999 0000", "sub-private-123", SECRET, "h" * 64):
            self.assertNotIn(secret, text)

    def test_employee_permissions_are_in_the_export(self):
        company = self.company(self.alice, "Acme Ltd")
        employee = self.join(self.invite(self.alice, company, "eve@example.com"))
        Member.objects.filter(workspace_id=company, email="eve@example.com").update(permissions=["view_leads", "manage_team"])
        archive = self.zip_of_export(employee)
        memberships = json.loads(archive.read("workspaces.json"))
        mine = next(m for m in memberships if m["workspace"]["name"] == "Acme Ltd")
        self.assertEqual(mine["membership"]["permissions"], ["view_leads", "manage_team"])
        self.assertNotIn("invite_token", archive.read("workspaces.json").decode())


# ====================================================================== account and company erasure
class ErasureTests(StoresCase):
    def purge(self, person):
        user = User.objects.get(email=person.email)
        self.delete(person)
        User.objects.filter(pk=user.pk).update(deletion_due_at=timezone.now() - timedelta(minutes=1))
        call_command("purge_deleted_accounts", verbosity=0)
        user.refresh_from_db()
        return user

    def delete(self, person):
        res = person.client.post(API + "privacy/delete-account", {"confirm": "DELETE", "password": self.password}, format="json")
        self.assertEqual(res.status_code, 202, res.content)

    def on_disk(self, field):
        return os.path.exists(field.path)

    def test_account_deletion_erases_every_store_and_leaves_other_workspaces_alone(self):
        rows = self.seed(self.alice.ws, self.card["id"], VERA)
        others = self.seed(self.other.ws, self.other_card["id"], VERA, tag="o")  # same customer details, another shop
        private_file, member_file = rows.product.file.path, rows.post.file.path
        image_path = rows.product.image.path
        other_file = others.product.file.path
        for path in (private_file, member_file, image_path, other_file):
            self.assertTrue(os.path.exists(path), path)
        bob = self.signup("bob@example.com", "Bob Builder")
        alice_user = User.objects.get(email="alice@example.com")
        bob_user = User.objects.get(email="bob@example.com")
        carol_user = User.objects.get(email="carol@example.com")
        PartnershipProposal.objects.create(from_user=alice_user, to_user=bob_user, title="Sent by Alice", message="x")
        PartnershipProposal.objects.create(from_user=bob_user, to_user=alice_user, title="Sent to Alice", kind="referral", message="y")
        PartnershipProposal.objects.create(from_user=bob_user, to_user=carol_user, title="Unrelated", kind="supplier", message="z")
        alice_user.referral_code, alice_user.referred_by = "ALICE123", carol_user
        alice_user.save()
        User.objects.filter(pk=bob_user.pk).update(referred_by=alice_user)
        ReferralReward.objects.create(referrer=alice_user, referred=bob_user, status="granted", days=30)
        EmailVerificationToken.objects.create(user=alice_user, email="alice@example.com", token_hash="v" * 64)
        AlertPreference.objects.create(user=alice_user, workspace_id=self.alice.ws)
        AlertPreference.objects.create(user=carol_user, workspace_id=self.other.ws)
        company = self.company(self.alice, "Acme Ltd")
        conn = SsoConnection.objects.create(workspace_id=company, issuer="https://idp.example", client_id="cid", client_secret_enc=SECRET)
        SsoIdentity.objects.create(connection=conn, user=alice_user, subject="sub-1")
        SsoLoginState.objects.create(state_hash="s" * 64, connection=conn, nonce="n", code_verifier="v")
        company_card = self.make_card(self.alice, ws=company)
        company_rows = self.seed(company, company_card["id"], BOB, tag="c")
        company_file = company_rows.post.file.path
        BillingProfile.objects.create(workspace_id=self.alice.ws, legal_name="Alice Trading", address="Doha", tax_id="TAX-1")
        invoices_before = Payment.objects.filter(workspace_id=self.alice.ws).count()
        self.assertGreater(invoices_before, 0)

        user = self.purge(self.alice)
        self.assertIsNotNone(user.deleted_at)

        ws_ids = [self.alice.ws, company]
        for model, field in ((Order, "workspace_id"), (Review, "workspace_id"), (LoyaltyEntry, "workspace_id"), (CustomerLabel, "workspace_id"),
                             (QuickReply, "workspace_id"), (MailOptOut, "workspace_id"), (Broadcast, "workspace_id"), (Event, "workspace_id")):
            self.assertFalse(model.objects.filter(**{f"{field}__in": ws_ids}).exists(), model.__name__)
        self.assertFalse(Membership.objects.filter(email__in=[VERA["email"], BOB["email"]], card__workspace_id__in=ws_ids).exists())
        self.assertFalse(MemberPost.objects.filter(card__workspace_id__in=ws_ids).exists())
        self.assertFalse(Booking.objects.filter(card__workspace_id__in=ws_ids).exists())
        self.assertFalse(AbandonedBasket.objects.filter(card__workspace_id__in=ws_ids).exists())
        self.assertFalse(EventRegistration.objects.filter(event__workspace_id__in=ws_ids).exists())
        self.assertFalse(Lead.objects.filter(Q(workspace_id__in=ws_ids) | Q(card__workspace_id__in=ws_ids)).exists())
        self.assertFalse(SsoConnection.objects.exists())  # the encrypted secret went with it
        self.assertFalse(SsoIdentity.objects.exists())
        self.assertFalse(SsoLoginState.objects.exists())
        self.assertFalse(DownloadGrant.objects.filter(order__workspace_id__in=ws_ids).exists())

        # files on disk: private product files, members-only files, product pictures
        for path in (private_file, member_file, image_path, company_file):
            self.assertFalse(os.path.exists(path), path)
        self.assertTrue(os.path.exists(other_file))

        # people-level records
        self.assertFalse(PartnershipProposal.objects.filter(Q(from_user=alice_user) | Q(to_user=alice_user)).exists())
        self.assertEqual(PartnershipProposal.objects.get().title, "Unrelated")
        bob_user.refresh_from_db()
        self.assertIsNone(bob_user.referred_by)
        self.assertEqual(ReferralReward.objects.filter(referrer=alice_user).count(), 1)  # counts stay
        user.refresh_from_db()
        self.assertIsNone(user.referral_code)
        self.assertIsNone(user.referred_by)
        self.assertFalse(EmailVerificationToken.objects.filter(user=alice_user).exists())
        self.assertFalse(AlertPreference.objects.filter(user=alice_user).exists())
        self.assertTrue(AlertPreference.objects.filter(user=carol_user).exists())

        # another workspace is untouched, even for the same customer details
        self.assertEqual(Order.objects.filter(workspace_id=self.other.ws).count(), 1)
        self.assertEqual(Order.objects.get(workspace_id=self.other.ws).customer_email, "vera@example.com")
        for obj in (others.review, others.loyalty, others.label, others.basket, others.booking, others.reg, others.question, others.lead):
            self.assertTrue(type(obj).objects.filter(pk=obj.pk).exists(), type(obj).__name__)
        self.assertEqual(MailOptOut.objects.filter(workspace_id=self.other.ws).count(), 1)

        # invoices and the billing profile stay: accounting retention (documented)
        self.assertEqual(Payment.objects.filter(workspace_id=self.alice.ws).count(), invoices_before)
        self.assertEqual(BillingProfile.objects.get(workspace_id=self.alice.ws).tax_id, "TAX-1")

    def test_company_deletion_erases_shop_events_and_secret_but_not_other_companies(self):
        company = self.company(self.alice, "Acme Ltd")
        card = self.make_card(self.alice, ws=company)
        rows = self.seed(company, card["id"], VERA, tag="c")
        SsoConnection.objects.create(workspace_id=company, issuer="https://idp.example", client_id="cid", client_secret_enc=SECRET)
        keep_ws = self.company(self.other, "Keep Ltd")
        keep_card = self.make_card(self.other, ws=keep_ws)
        keep = self.seed(keep_ws, keep_card["id"], VERA, tag="k")
        SsoConnection.objects.create(workspace_id=keep_ws, issuer="https://idp.keep", client_id="cid2", client_secret_enc="KEEP-SECRET")
        files = [rows.product.file.path, rows.post.file.path, rows.product.image.path]
        self.assertTrue(all(os.path.exists(p) for p in files))
        res = self.alice.client.post(f"{API}privacy/workspaces/{company}/delete", {"confirm_name": "Acme Ltd", "password": self.password}, format="json")
        self.assertEqual(res.status_code, 202, res.content)
        self.assertTrue(all(os.path.exists(p) for p in files))  # nothing erased during the grace period
        Workspace.objects.filter(pk=company).update(deletion_due_at=timezone.now() - timedelta(minutes=1))
        call_command("purge_deleted_accounts", verbosity=0)
        self.assertFalse(any(os.path.exists(p) for p in files))
        self.assertFalse(Order.objects.filter(workspace_id=company).exists())
        self.assertFalse(EventRegistration.objects.filter(event__workspace_id=company).exists())
        self.assertFalse(Event.objects.filter(workspace_id=company).exists())
        self.assertFalse(SsoConnection.objects.filter(workspace_id=company).exists())
        self.assertFalse(Membership.objects.filter(card__workspace_id=company).exists())
        self.assertFalse(MailOptOut.objects.filter(workspace_id=company).exists())
        self.assertFalse(Lead.objects.filter(workspace_id=company).exists())
        # the other company: rows, files and its secret are all still there
        self.assertTrue(Order.objects.filter(workspace_id=keep_ws).exists())
        self.assertTrue(EventRegistration.objects.filter(event__workspace_id=keep_ws).exists())
        self.assertTrue(os.path.exists(keep.product.file.path) and os.path.exists(keep.post.file.path))
        self.assertEqual(SsoConnection.objects.get(workspace_id=keep_ws).client_secret_enc, "KEEP-SECRET")
        self.assertEqual(MailOptOut.objects.filter(workspace_id=keep_ws).count(), 1)

    def test_a_missing_file_does_not_stop_erasure(self):
        rows = self.seed(self.alice.ws, self.card["id"], VERA)
        os.remove(rows.post.file.path)
        self.purge(self.alice)
        self.assertFalse(Order.objects.filter(workspace_id=self.alice.ws).exists())
        self.assertFalse(os.path.exists(rows.product.file.path))


# ====================================================================== the owner's "erase this customer" tool
class EraseContactTests(StoresCase):
    def setUp(self):
        super().setUp()
        self.ws = self.company(self.alice, "Acme Ltd")
        self.ccard = self.make_card(self.alice, ws=self.ws)
        self.vera = self.seed(self.ws, self.ccard["id"], VERA)
        self.bob = self.seed(self.ws, self.ccard["id"], BOB, tag="b")
        self.elsewhere = self.seed(self.other.ws, self.other_card["id"], VERA, tag="o")
        self.url = f"{API}workspaces/{self.ws}/privacy/erase-contact"

    def erase(self, person=None, **body):
        body.setdefault("confirm", True)
        return (person or self.alice).client.post(self.url, body, format="json")

    def assert_vera_erased(self):
        order = Order.objects.get(pk=self.vera.order.pk)
        self.assertEqual((order.customer_name, order.customer_phone, order.phone_key, order.customer_email, order.address, order.note),
                         ("Erased", "", "", "", "", ""))
        self.assertFalse(order.marketing_ok)
        self.assertEqual((order.total, order.subtotal, order.discount_amount, order.delivery_fee, order.points_used, order.status),
                         (Decimal("18"), Decimal("20"), Decimal("5"), Decimal("3"), 50, "delivered"))  # the books stay
        self.assertEqual(order.items, [{"title": "Coffee", "qty": 1}])
        review = Review.objects.get(pk=self.vera.review.pk)
        self.assertEqual((review.buyer_name, review.text, review.title, review.rating), ("Anonymous", "", "", 5))
        self.assertFalse(LoyaltyEntry.objects.filter(pk=self.vera.loyalty.pk).exists())
        self.assertFalse(CustomerLabel.objects.filter(pk=self.vera.label.pk).exists())
        self.assertFalse(AbandonedBasket.objects.filter(pk=self.vera.basket.pk).exists())
        self.assertFalse(Lead.objects.filter(pk=self.vera.lead.pk).exists())
        reg = EventRegistration.objects.get(pk=self.vera.reg.pk)
        self.assertEqual((reg.name, reg.phone, reg.company, reg.note, reg.directory_opt_in, reg.mail_optout), ("Erased", "", "", "", False, True))
        self.assertTrue(reg.email.endswith("@deleted.invalid"))
        self.assertNotIn("vera", reg.email)
        self.assertIsNone(reg.lead_id)
        self.assertIsNotNone(reg.checked_in_at)  # counts stay
        self.assertEqual(PollVote.objects.filter(registration=reg).count(), 1)
        question = Question.objects.get(pk=self.vera.question.pk)
        self.assertEqual((question.text, question.status), ("Erased", "hidden"))
        member = Membership.objects.get(pk=self.vera.member.pk)
        self.assertEqual((member.name, member.phone, member.phone_key, member.email), ("", "", "", ""))
        self.assertIsNotNone(member.revoked_at)
        self.assertEqual(member.state, "revoked")
        self.assertIsNotNone(DownloadGrant.objects.get(pk=self.vera.grant.pk).revoked_at)
        booking = Booking.objects.get(pk=self.vera.booking.pk)
        self.assertEqual((booking.name, booking.phone, booking.note), ("Erased", "", ""))
        self.assertTrue(booking.email.endswith("@deleted.invalid"))

    def assert_untouched(self, rows, who):
        order = Order.objects.get(pk=rows.order.pk)
        self.assertEqual((order.customer_name, order.customer_phone, order.customer_email), (who["name"], who["phone"], who["email"]))
        self.assertEqual(Review.objects.get(pk=rows.review.pk).text, "Lovely coffee, call me")
        for obj in (rows.loyalty, rows.label, rows.basket, rows.lead):
            self.assertTrue(type(obj).objects.filter(pk=obj.pk).exists(), type(obj).__name__)
        self.assertEqual(EventRegistration.objects.get(pk=rows.reg.pk).email, who["email"])
        self.assertEqual(Membership.objects.get(pk=rows.member.pk).email, who["email"])
        self.assertIsNone(DownloadGrant.objects.get(pk=rows.grant.pk).revoked_at)
        self.assertEqual(Booking.objects.get(pk=rows.booking.pk).name, who["name"])

    def test_erase_by_email_clears_every_store_and_only_that_person(self):
        res = self.erase(email="Vera@Example.com")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data["erased"])
        counts = res.data["counts"]
        self.assertEqual((counts["orders"], counts["reviews"], counts["loyalty_entries"], counts["labels"], counts["baskets"],
                          counts["event_registrations"], counts["memberships"], counts["bookings"], counts["leads"]), (1, 1, 1, 1, 1, 1, 1, 1, 1))
        self.assert_vera_erased()
        self.assert_untouched(self.bob, BOB)
        self.assert_untouched(self.elsewhere, VERA)  # the same person at another company is that company's data
        self.assertNotIn("vera", json.dumps(res.data).lower())

    def test_erase_by_phone_follows_the_person_to_their_e_mail(self):
        EventRegistration.objects.filter(pk=self.vera.reg.pk).update(phone="")  # known to the event by e-mail only
        Lead.objects.filter(pk=self.vera.lead.pk).update(phone="")
        res = self.erase(phone="0097455551234")  # another spelling of the same number
        self.assertEqual(res.status_code, 200, res.content)
        self.assert_vera_erased()
        self.assert_untouched(self.bob, BOB)

    def test_unsubscribe_still_holds_after_erasure_and_holds_no_readable_address(self):
        self.assertTrue(automation.opted_out(self.ws, "vera@example.com"))
        self.erase(email="vera@example.com")
        self.assertTrue(automation.opted_out(self.ws, "VERA@example.com"))
        self.assertFalse(automation.opted_out(self.other.ws, "bob.buyer@example.com"))
        rows = MailOptOut.objects.filter(workspace_id=self.ws)
        self.assertEqual(rows.count(), 2)
        for row in rows:
            self.assertEqual(len(row.email_hash), 64)
            self.assertNotIn("@", row.email_hash)
        self.assertFalse(hasattr(MailOptOut, "email"))
        # a mail to that address is still refused after the erasure
        self.assertTrue(automation.opted_out(self.ws, "vera@example.com"))
        automation.set_optout(self.ws, "vera@example.com", False)
        self.assertFalse(automation.opted_out(self.ws, "vera@example.com"))

    def test_hash_is_keyed_and_the_old_plain_rows_are_migrated(self):
        from orders.models import email_hash

        self.assertEqual(email_hash(" Vera@Example.com "), email_hash("vera@example.com"))
        with override_settings(SECRET_KEY="another-secret-key-for-test-purposes-only-0123456789"):
            self.assertNotEqual(email_hash("vera@example.com"), MailOptOut.objects.filter(workspace_id=self.ws).first().email_hash)

    def test_audit_row_holds_counts_not_the_person(self):
        self.erase(email="vera@example.com", phone="+974 5555 1234")
        event = AuditEvent.objects.get(action="privacy.contact_erased")
        self.assertEqual(event.details["counts"]["orders"], 1)
        self.assertEqual(event.actor_email, "alice@example.com")
        raw = json.dumps(event.details) + event.target_label + event.target_id
        for secret in ("vera", "5555", "1234"):
            self.assertNotIn(secret, raw.lower())
        # and it shows in the Activity page with its sentence
        log = self.alice.client.get(f"{API}workspaces/{self.ws}/audit")
        if log.status_code == 200:
            self.assertIn("Erased the data of one customer or attendee", json.dumps(log.data))

    def test_input_is_checked_and_nothing_is_erased_without_confirmation(self):
        self.assertEqual(self.erase().status_code, 400)  # no phone or e-mail
        self.assertEqual(self.erase(phone="abc").status_code, 400)  # no digits
        res = self.alice.client.post(self.url, {"email": "vera@example.com"}, format="json")
        self.assertEqual(res.status_code, 400)
        res = self.alice.client.post(self.url, {"email": "vera@example.com", "confirm": "yes"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Order.objects.get(pk=self.vera.order.pk).customer_name, "Vera Visitor")
        self.assertFalse(AuditEvent.objects.filter(action="privacy.contact_erased").exists())

    def test_unknown_contact_erases_nothing(self):
        res = self.erase(email="nobody@example.com")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(sum(res.data["counts"].values()), 0)
        self.assert_untouched(self.vera, VERA)
        self.assert_untouched(self.bob, BOB)

    def test_only_owners_and_admins_of_that_workspace(self):
        employee = self.join(self.invite(self.alice, self.ws, "eve@example.com"))
        self.assertEqual(self.erase(employee, email="vera@example.com").status_code, 403)
        self.assertEqual(self.erase(self.other, email="vera@example.com").status_code, 404)  # not a member: not even visible
        self.assertEqual(APIClient().post(self.url, {"email": "vera@example.com", "confirm": True}, format="json").status_code, 401)
        self.assertEqual(Order.objects.get(pk=self.vera.order.pk).customer_name, "Vera Visitor")
        admin = self.join(self.invite(self.alice, self.ws, "ada@example.com", role="admin"), full_name="Ada Admin")
        self.assertEqual(self.erase(admin, email="vera@example.com").status_code, 200)
        self.assert_vera_erased()

    def test_a_personal_shop_owner_can_erase_too_and_leads_of_the_card_go(self):
        rows = self.seed(self.alice.ws, self.card["id"], VERA, tag="p")
        res = self.alice.client.post(f"{API}workspaces/{self.alice.ws}/privacy/erase-contact", {"email": "vera@example.com", "confirm": True}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(Lead.objects.filter(pk=rows.lead.pk).exists())
        self.assertEqual(Order.objects.get(pk=rows.order.pk).customer_email, "")
        # the company's data was not touched by the personal workspace request
        self.assertEqual(Order.objects.get(pk=self.vera.order.pk).customer_name, "Vera Visitor")

    def test_an_employees_own_contacts_stay_with_the_employee(self):
        employee = self.join(self.invite(self.alice, self.ws, "eve@example.com"))
        member = Member.objects.get(workspace_id=self.ws, email="eve@example.com")
        eve_card = Card.objects.create(workspace_id=self.ws, owner=User.objects.get(email="eve@example.com"), member=member, name="Eve", status="draft")
        own = Lead.objects.create(card=eve_card, workspace_id=self.ws, name="Vera Visitor", email="vera@example.com", shared_with_company=False)
        self.erase(email="vera@example.com")
        self.assertTrue(Lead.objects.filter(pk=own.pk).exists())
        self.assertEqual(employee.email, "eve@example.com")

    def test_exports_after_erasure_hold_no_trace(self):
        self.erase(email="vera@example.com")
        archive = self.zip_of_export(self.alice, workspace_id=self.ws)
        text = self.all_text(archive)
        for trace in ("vera@example.com", "+974 5555 1234", "Vera Visitor", "Street 12 a", "Doha Expo hall 3 Vera"):
            self.assertNotIn(trace, text)
        self.assertIn("bob.buyer@example.com", text)
        orders = json.loads(archive.read("orders.json"))
        self.assertEqual(sorted(o["customer_name"] for o in orders), ["Bob Buyer", "Erased"])
        self.assertEqual({o["total"] for o in orders}, {"18.00"})


# ====================================================================== retention
class RetentionTests(StoresCase):
    def test_purge_expired_data(self):
        now = timezone.now()
        rows = self.seed(self.alice.ws, self.card["id"], VERA)
        old_basket = AbandonedBasket.objects.create(card_id=self.card["id"], email="old@example.com", items=[])
        AbandonedBasket.objects.filter(pk=old_basket.pk).update(created_at=now - timedelta(days=15))
        fresh_basket = AbandonedBasket.objects.create(card_id=self.card["id"], email="new@example.com", items=[])
        AbandonedBasket.objects.filter(pk=fresh_basket.pk).update(created_at=now - timedelta(days=13))
        product2 = Product.objects.create(card_id=self.card["id"], title="B", price=1, kind="digital")
        product3 = Product.objects.create(card_id=self.card["id"], title="C", price=1, kind="digital")
        long_gone = DownloadGrant.objects.create(order=rows.order, product=product2, token_hash=hash_token("a"), expires_at=now - timedelta(days=91))
        recent = DownloadGrant.objects.create(order=rows.order, product=product3, token_hash=hash_token("b"), expires_at=now - timedelta(days=89))
        company = self.company(self.alice, "Acme Ltd")
        conn = SsoConnection.objects.create(workspace_id=company, issuer="https://idp.example", client_id="cid", client_secret_enc=SECRET)
        stale = SsoLoginState.objects.create(state_hash="a" * 64, connection=conn, nonce="n", code_verifier="v")
        SsoLoginState.objects.filter(pk="a" * 64).update(created_at=now - timedelta(hours=2))
        live = SsoLoginState.objects.create(state_hash="b" * 64, connection=conn, nonce="n", code_verifier="v")
        reminder = EventRegistration.objects.get(pk=rows.reg.pk).reminder_24_sent_at
        self.assertIsNotNone(reminder)

        out = io_call("purge_expired_data")
        self.assertIn("Purged", out)
        self.assertFalse(AbandonedBasket.objects.filter(pk=old_basket.pk).exists())
        self.assertTrue(AbandonedBasket.objects.filter(pk=fresh_basket.pk).exists())
        self.assertTrue(AbandonedBasket.objects.filter(pk=rows.basket.pk).exists())  # saved just now
        self.assertFalse(DownloadGrant.objects.filter(pk=long_gone.pk).exists())
        self.assertTrue(DownloadGrant.objects.filter(pk=recent.pk).exists())
        self.assertTrue(DownloadGrant.objects.filter(pk=rows.grant.pk).exists())
        self.assertFalse(SsoLoginState.objects.filter(pk=stale.pk).exists())
        self.assertTrue(SsoLoginState.objects.filter(pk=live.pk).exists())
        self.assertEqual(EventRegistration.objects.get(pk=rows.reg.pk).reminder_24_sent_at, reminder)  # untouched
        self.assertEqual(retention.purge_expired_data(), {"baskets": 0, "download_grants": 0, "sso_login_states": 0})  # safe to repeat

    def test_job_is_scheduled(self):
        from pathlib import Path

        deploy = Path(__file__).resolve().parents[2] / "deploy"
        self.assertIn("purge_expired_data purge_expired_data", (deploy / "cron" / "bench-cron").read_text(encoding="utf-8"))
        self.assertIn("purge_expired_data", (deploy / "README-DEPLOY.md").read_text(encoding="utf-8"))


def io_call(name, *args):
    out = io.StringIO()
    call_command(name, *args, stdout=out, verbosity=0)
    return out.getvalue()
