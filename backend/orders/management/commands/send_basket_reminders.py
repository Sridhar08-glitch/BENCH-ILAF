"""E-mail the one reminder for baskets a buyer saved 2 to 24 hours ago, and delete saved baskets older than 14 days. Run hourly:

    0 * * * *  cd /path/to/backend && .venv/bin/python manage.py send_basket_reminders

Safe to run any number of times: each basket is reminded once."""
from django.core.management.base import BaseCommand

from orders import automation


class Command(BaseCommand):
    help = "Send the one reminder for saved baskets and clear old ones."

    def handle(self, *args, **options):
        self.stdout.write(f"Sent: {automation.send_basket_reminders()} basket reminders.")
