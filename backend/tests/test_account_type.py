from rest_framework.test import APIClient

from accounts.models import User

from .base import API, ApiTestCase


class AccountTypeTests(ApiTestCase):
    def register(self, email, **extra):
        return APIClient().post(API + "auth/register", {"email": email, "password": self.password, "full_name": "Type Tester", **extra}, format="json")

    def test_default_is_individual(self):
        res = self.register("t1@example.com")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["user"]["account_type"], "individual")

    def test_register_saves_the_chosen_type(self):
        for kind in ("home_business", "company", "enterprise"):
            res = self.register(f"{kind}@example.com", account_type=kind)
            self.assertEqual(res.status_code, 201)
            self.assertEqual(User.objects.get(email=f"{kind}@example.com").account_type, kind)

    def test_register_rejects_unknown_type(self):
        res = self.register("bad@example.com", account_type="vip")
        self.assertEqual(res.status_code, 400)
        self.assertIn("account_type", res.data["error"]["fields"])

    def test_type_can_be_changed_later(self):
        client = APIClient()
        res = self.register("later@example.com")
        client.credentials(HTTP_AUTHORIZATION="Bearer " + res.data["access"])
        res = client.patch(API + "auth/me", {"account_type": "home_business"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["account_type"], "home_business")
        self.assertEqual(client.patch(API + "auth/me", {"account_type": "x"}, format="json").status_code, 400)
        self.assertEqual(client.get(API + "auth/me").data["account_type"], "home_business")
