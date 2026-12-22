"""Health endpoints, request id, public body limit, and the backup commands."""
import os
import tempfile
import time
from io import StringIO
from pathlib import Path
from unittest import mock

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, TestCase, override_settings

from staff.management.commands import backup_database as bd


class ApiHealthTests(TestCase):
    def test_public_health(self):
        res = self.client.get("/api/v1/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual((body["status"], body["db"]), ("ok", "ok"))
        self.assertIn("time", body)
        self.assertIn("no-cache", res["Cache-Control"])
        self.assertEqual(self.client.post("/api/v1/health").status_code, 405)

    def test_public_health_503_when_db_fails(self):
        with mock.patch("ilaf.health._database_ok", return_value=False):
            res = self.client.get("/api/v1/health")
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.json()["db"], "fail")

    @override_settings(HEALTH_TOKEN="")
    def test_deep_is_off_without_token(self):
        self.assertEqual(self.client.get("/api/v1/health/deep").status_code, 404)

    @override_settings(HEALTH_TOKEN="s3cret-token")
    def test_deep_needs_token(self):
        self.assertEqual(self.client.get("/api/v1/health/deep").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/health/deep", HTTP_X_HEALTH_TOKEN="wrong").status_code, 403)

    def test_deep_reports_checks(self):
        with override_settings(HEALTH_TOKEN="s3cret-token", MEDIA_ROOT=tempfile.mkdtemp()):
            res = self.client.get("/api/v1/health/deep", HTTP_X_HEALTH_TOKEN="s3cret-token")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["checks"], {"db": "ok", "cache": "ok", "storage": "ok"})
        self.assertEqual(body["webhook_queue"]["pending"], 0)
        self.assertIn(body["status"], ("ok", "degraded"))

    def test_deep_503_when_storage_fails(self):
        with override_settings(HEALTH_TOKEN="s3cret-token"), mock.patch("ilaf.health._check_storage", return_value=False):
            res = self.client.get("/api/v1/health/deep", HTTP_X_HEALTH_TOKEN="s3cret-token")
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.json()["status"], "error")


class RequestIdTests(TestCase):
    def test_response_has_request_id(self):
        res = self.client.get("/api/v1/health")
        self.assertEqual(len(res["X-Request-ID"]), 32)

    def test_safe_id_is_kept_and_unsafe_replaced(self):
        self.assertEqual(self.client.get("/api/v1/health", HTTP_X_REQUEST_ID="abc-12345678")["X-Request-ID"], "abc-12345678")
        self.assertNotEqual(self.client.get("/api/v1/health", HTTP_X_REQUEST_ID="bad id x")["X-Request-ID"], "bad id x")

    def test_5xx_is_logged_with_id(self):
        with mock.patch("ilaf.health._database_ok", return_value=True), \
                mock.patch("ilaf.health._body", return_value=None), self.assertLogs("ilaf.request", "ERROR") as logs:
            self.client.raise_request_exception = False
            res = self.client.get("/api/v1/health", HTTP_X_REQUEST_ID="trace-0000001")
        self.assertEqual(res.status_code, 500)
        self.assertTrue(any("answered 500" in line for line in logs.output))


class BodyLimitTests(TestCase):
    @override_settings(PUBLIC_BODY_MAX_BYTES=100)
    def test_big_public_body_is_refused(self):
        res = self.client.post("/api/v1/public/cards/x/leads", data='{"a":"' + "x" * 300 + '"}', content_type="application/json")
        self.assertEqual(res.status_code, 413)
        self.assertEqual(res.json()["error"]["code"], "payload_too_large")

    @override_settings(PUBLIC_BODY_MAX_BYTES=100)
    def test_small_public_body_passes_through(self):
        res = self.client.post("/api/v1/public/cards/x/leads", data="{}", content_type="application/json")
        self.assertNotEqual(res.status_code, 413)


class BackupCommandTests(SimpleTestCase):
    DB = {"NAME": "bench", "HOST": "db.local", "PORT": "5433", "USER": "bench", "PASSWORD": "hunter2"}

    def test_args_hold_no_password(self):
        cmd = bd.build_command(self.DB, Path("/b/db_1.dump"))
        self.assertEqual(cmd[:3], ["pg_dump", "-Fc", "--no-owner"])
        for part in ("-h", "db.local", "-p", "5433", "-U", "bench", "-d", "bench"):
            self.assertIn(part, cmd)
        self.assertNotIn("hunter2", " ".join(cmd))
        self.assertEqual(bd.build_env(self.DB, {})["PGPASSWORD"], "hunter2")

    def test_prune_keeps_recent(self):
        with tempfile.TemporaryDirectory() as d:
            old, new, other = Path(d, "db_old.dump"), Path(d, "db_new.dump"), Path(d, "notes.txt")
            for f in (old, new, other):
                f.write_text("x")
            past = time.time() - 20 * 86400
            os.utime(old, (past, past))
            os.utime(other, (past, past))
            self.assertEqual(bd.prune(d, 14), ["db_old.dump"])
            self.assertTrue(new.exists() and other.exists() and not old.exists())

    def test_sqlite_is_skipped(self):
        out = StringIO()
        with mock.patch("staff.management.commands.backup_database.connection") as conn, mock.patch("subprocess.run") as run:
            conn.vendor = "sqlite"
            call_command("backup_database", stdout=out)
        run.assert_not_called()
        self.assertIn("Skipped", out.getvalue())

    def _postgres(self, conn):
        conn.vendor = "postgresql"
        conn.settings_dict = self.DB

    def test_run_calls_pg_dump_and_never_prints_password(self):
        out = StringIO()
        with tempfile.TemporaryDirectory() as d:
            def fake_run(cmd, env, capture_output, text):
                Path(cmd[cmd.index("-f") + 1]).write_text("dump")
                self.assertEqual(env["PGPASSWORD"], "hunter2")
                return mock.Mock(returncode=0, stderr="")

            with mock.patch("staff.management.commands.backup_database.connection") as conn, mock.patch("subprocess.run", side_effect=fake_run):
                self._postgres(conn)
                call_command("backup_database", "--dir", d, stdout=out)
            self.assertEqual(len(list(Path(d).glob("db_*.dump"))), 1)
        self.assertNotIn("hunter2", out.getvalue())

    def test_failure_raises_and_leaves_no_file(self):
        with tempfile.TemporaryDirectory() as d:
            with mock.patch("staff.management.commands.backup_database.connection") as conn, \
                    mock.patch("subprocess.run", return_value=mock.Mock(returncode=1, stderr="boom")):
                self._postgres(conn)
                with self.assertRaises(CommandError):
                    call_command("backup_database", "--dir", d)
            self.assertEqual(list(Path(d).iterdir()), [])

    def test_backup_media_archives_and_prunes(self):
        with tempfile.TemporaryDirectory() as media, tempfile.TemporaryDirectory() as d:
            Path(media, "a.txt").write_text("hi")
            stale = Path(d, "media_20200101_000000.tar.gz")
            stale.write_text("x")
            past = time.time() - 40 * 86400
            os.utime(stale, (past, past))
            with override_settings(MEDIA_ROOT=media):
                call_command("backup_media", "--dir", d, stdout=StringIO())
            self.assertFalse(stale.exists())
            self.assertEqual(len(list(Path(d).glob("media_*.tar.gz"))), 1)
