"""Back up the PostgreSQL database with pg_dump into BACKUP_DIR, then delete dumps older than the retention days.

    python manage.py backup_database [--dir PATH] [--keep-days 14] [--dry-run]

The connection comes from DATABASE_URL (Django's DATABASES setting). The password is handed to pg_dump through the
PGPASSWORD environment variable and is never printed or put on the command line. SQLite (development) is skipped with a
clear message. Old files are deleted only after the new dump exists and is not empty. deploy/backup_db.sh does the same on
the server with extra checks; this command is the portable version (cron, containers, Windows).
"""
import os
import subprocess
import time
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection

PREFIX = "db_"


def build_command(db, out_file):
    """The pg_dump argument list (no password in it)."""
    cmd = ["pg_dump", "-Fc", "--no-owner", "-f", str(out_file)]
    if db.get("HOST"):
        cmd += ["-h", str(db["HOST"])]
    if db.get("PORT"):
        cmd += ["-p", str(db["PORT"])]
    if db.get("USER"):
        cmd += ["-U", str(db["USER"])]
    cmd += ["-d", str(db["NAME"])]
    return cmd


def build_env(db, base=None):
    env = dict(os.environ if base is None else base)
    if db.get("PASSWORD"):
        env["PGPASSWORD"] = str(db["PASSWORD"])
    return env


def prune(directory, keep_days, now=None):
    """Delete db_*.dump files older than keep_days. Returns the names removed."""
    now = time.time() if now is None else now
    removed = []
    for path in Path(directory).glob(f"{PREFIX}*.dump"):
        if now - path.stat().st_mtime > keep_days * 86400:
            path.unlink()
            removed.append(path.name)
    return sorted(removed)


class Command(BaseCommand):
    help = "pg_dump the database into BACKUP_DIR and delete dumps older than the retention days."

    def add_arguments(self, parser):
        parser.add_argument("--dir", default="")
        parser.add_argument("--keep-days", type=int, default=None)
        parser.add_argument("--dry-run", action="store_true", help="Show the plan, run nothing.")

    def handle(self, *args, **opts):
        if connection.vendor != "postgresql":
            self.stdout.write(f"Skipped: the database is {connection.vendor}, backup_database only handles PostgreSQL. Copy the file by hand in development.")
            return
        db = connection.settings_dict
        directory = Path(opts["dir"] or settings.BACKUP_DIR)
        keep = settings.BACKUP_KEEP_DAYS if opts["keep_days"] is None else opts["keep_days"]
        out_file = directory / f"{PREFIX}{time.strftime('%Y%m%d_%H%M%S')}.dump"
        cmd = build_command(db, out_file)
        if opts["dry_run"]:
            self.stdout.write("Would run: " + " ".join(cmd) + f"  (then delete dumps older than {keep} days in {directory})")
            return
        directory.mkdir(parents=True, exist_ok=True)
        try:
            result = subprocess.run(cmd, env=build_env(db), capture_output=True, text=True)
        except FileNotFoundError:
            raise CommandError("pg_dump was not found. Install the PostgreSQL client tools.")
        if result.returncode != 0 or not out_file.exists() or out_file.stat().st_size == 0:
            out_file.unlink(missing_ok=True)
            # pg_dump's message never contains the password; still cap its length.
            raise CommandError("pg_dump failed: " + (result.stderr or "").strip()[:300])
        removed = prune(directory, keep)
        self.stdout.write(f"Backup written: {out_file} ({out_file.stat().st_size} bytes). Removed {len(removed)} old dump(s).")
