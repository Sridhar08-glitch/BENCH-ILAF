"""E-mail the thank-you and rating link 3 days after an order was delivered (once per order). Run hourly:

    15 * * * *  cd /path/to/backend && .venv/bin/python manage.py send_order_followups

Safe to run any number of times: each order is followed up once, and only when the owner switched it on."""
from django.core.management.base import BaseCommand

from orders import automation


class Command(BaseCommand):
    help = "Send the after-delivery follow-up mails that are due."

    def handle(self, *args, **options):
        self.stdout.write(f"Sent: {automation.send_order_followups()} follow-up mails.")
