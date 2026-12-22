"""Pack the pictures folder (MEDIA_ROOT) into BACKUP_DIR/media_YYYYmmdd_HHMMSS.tar.gz and delete archives older than the retention days.

    python manage.py backup_media [--dir PATH] [--keep-days 28]

Private files (design request files, exports) are not under MEDIA_ROOT and are not included here.
"""
import tarfile
import time
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "tar.gz the media folder into BACKUP_DIR and delete archives older than the retention days."

    def add_arguments(self, parser):
        parser.add_argument("--dir", default="")
        parser.add_argument("--keep-days", type=int, default=28)

    def handle(self, *args, **opts):
        media = Path(settings.MEDIA_ROOT)
        if not media.is_dir():
            self.stdout.write("Skipped: the media folder does not exist yet.")
            return
        directory = Path(opts["dir"] or settings.BACKUP_DIR)
        directory.mkdir(parents=True, exist_ok=True)
        out_file = directory / f"media_{time.strftime('%Y%m%d_%H%M%S')}.tar.gz"
        try:
            with tarfile.open(out_file, "w:gz") as tar:
                tar.add(media, arcname="media")
        except OSError as exc:
            out_file.unlink(missing_ok=True)
            raise CommandError(f"Could not write the archive: {exc}")
        now = time.time()
        removed = 0
        for path in directory.glob("media_*.tar.gz"):
            if path != out_file and now - path.stat().st_mtime > opts["keep_days"] * 86400:
                path.unlink()
                removed += 1
        self.stdout.write(f"Media archive written: {out_file} ({out_file.stat().st_size} bytes). Removed {removed} old archive(s).")
