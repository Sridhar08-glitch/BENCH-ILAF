"""E-mail the renewal reminder to members whose access ends within 3 days (once per period). Run daily:

    10 7 * * *  cd /path/to/backend && .venv/bin/python manage.py send_membership_reminders

Safe to run any number of times: each membership is reminded once for each end date (a renewal moves the date, so the next period is
reminded again). Nothing goes out without an e-mail address or after the owner revoked the access."""
from django.core.management.base import BaseCommand

from orders import digital


class Command(BaseCommand):
    help = "Send the membership renewal reminders that are due."

    def handle(self, *args, **options):
        self.stdout.write(f"Sent: {digital.send_reminders()} membership reminders.")
