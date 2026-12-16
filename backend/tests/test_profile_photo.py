"""The signed-in person's own profile photo: upload, replace, remove."""
import io
import os

from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from accounts.models import User

from .base import API, ApiTestCase, png_upload

URL = API + "auth/me/photo"


def path_of(user_id):
    user = User.objects.get(pk=user_id)
    return user.photo.path if user.photo else None


class ProfilePhotoTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.person = self.signup()

    def upload(self, file, person=None):
        return (person or self.person).client.post(URL, {"file": file}, format="multipart")

    def test_upload_stores_a_512_square_jpeg_and_returns_the_person(self):
        res = self.upload(png_upload((1200, 600)))
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data["photo_url"].startswith("https://api.test/media/users/"))
        self.assertRegex(res.data["photo_url"].rsplit("/", 1)[-1], r"^u[0-9a-f]{8}-[0-9a-f]{32}\.jpg$")
        with Image.open(path_of(self.person.user["id"])) as img:
            self.assertEqual((img.format, img.size), ("JPEG", (512, 512)))
        self.assertEqual(self.person.client.get(API + "auth/me").data["photo_url"], res.data["photo_url"])

    def test_gps_metadata_is_stripped(self):
        source = Image.new("RGB", (200, 200), (10, 100, 200))
        exif = Image.Exif()
        exif[0x8825] = {1: "N"}
        exif[0x010F] = "Camera"
        buffer = io.BytesIO()
        source.save(buffer, format="JPEG", exif=exif)
        file = SimpleUploadedFile("p.jpg", buffer.getvalue(), content_type="image/jpeg")
        self.assertEqual(self.upload(file).status_code, 200)
        with Image.open(path_of(self.person.user["id"])) as img:
            self.assertEqual(len(img.getexif()), 0)

    def test_wrong_type_is_refused(self):
        gif = io.BytesIO()
        Image.new("RGB", (20, 20)).save(gif, format="GIF")
        res = self.upload(SimpleUploadedFile("a.gif", gif.getvalue(), content_type="image/gif"))
        self.assertEqual(res.status_code, 400)
        self.assertIsNone(path_of(self.person.user["id"]))

    def test_not_an_image_is_refused(self):
        res = self.upload(SimpleUploadedFile("a.png", b"this is not a picture at all", content_type="image/png"))
        self.assertEqual(res.status_code, 400)
        self.assertIsNone(path_of(self.person.user["id"]))

    def test_missing_file_is_refused(self):
        res = self.person.client.post(URL, {}, format="multipart")
        self.assertEqual(res.status_code, 400)

    def test_too_big_is_refused(self):
        from django.test import override_settings

        with override_settings(MAX_UPLOAD_BYTES=50):
            res = self.upload(png_upload((300, 300)))
        self.assertEqual(res.status_code, 400)
        self.assertIsNone(path_of(self.person.user["id"]))

    def test_replacing_deletes_the_old_file(self):
        self.upload(png_upload((300, 300)))
        old = path_of(self.person.user["id"])
        self.assertTrue(os.path.exists(old))
        self.assertEqual(self.upload(png_upload((300, 300), color=(1, 2, 3))).status_code, 200)
        new = path_of(self.person.user["id"])
        self.assertNotEqual(old, new)
        self.assertFalse(os.path.exists(old))
        self.assertTrue(os.path.exists(new))

    def test_remove_deletes_the_file_and_clears_the_url(self):
        self.upload(png_upload((300, 300)))
        old = path_of(self.person.user["id"])
        res = self.person.client.delete(URL)
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(res.data["photo_url"])
        self.assertFalse(os.path.exists(old))
        self.assertEqual(self.person.client.delete(URL).status_code, 200)  # safe to repeat

    def test_signed_out_people_cannot_use_it(self):
        anon = APIClient()
        self.assertEqual(anon.post(URL, {"file": png_upload((50, 50))}, format="multipart").status_code, 401)
        self.assertEqual(anon.delete(URL).status_code, 401)

    def test_one_person_cannot_change_anothers_photo(self):
        other = self.signup("bob@example.com", "Bob Brown")
        self.upload(png_upload((100, 100)))
        mine = path_of(self.person.user["id"])
        self.assertEqual(self.upload(png_upload((100, 100)), other).status_code, 200)
        self.assertEqual(path_of(self.person.user["id"]), mine)  # Alice's photo untouched
        other.client.delete(URL)
        self.assertTrue(os.path.exists(mine))
        self.assertTrue(path_of(self.person.user["id"]))
        self.assertIsNone(path_of(other.user["id"]))
