"""Send the automatic event reminders (24 hours and 1 hour before the start). Run from cron every 10 minutes:

    */10 * * * *  cd /path/to/backend && .venv/bin/python manage.py send_event_reminders

Safe to run any number of times: each person gets each reminder once. `--dry-run` only counts."""
from django.core.management.base import BaseCommand

from events import reminders


class Command(BaseCommand):
    help = "E-mail the people registered for an event 24 hours and 1 hour before it starts."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Count what would go out, send and record nothing.")

    def handle(self, *args, **options):
        counts = reminders.send_due(dry_run=options["dry_run"])
        label = "Would send" if options["dry_run"] else "Sent"
        self.stdout.write(f"{label}: {counts['24']} reminders (24 hours), {counts['1']} reminders (1 hour).")
