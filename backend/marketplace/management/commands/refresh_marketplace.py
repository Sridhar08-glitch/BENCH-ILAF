"""Refresh the "plan is live and includes the store" flag and the search text of every marketplace listing. Run every hour from cron:

    manage.py refresh_marketplace
"""
from django.core.management.base import BaseCommand

from marketplace import services


class Command(BaseCommand):
    help = "Refresh the paused flag and search text of the marketplace listings (hourly)."

    def handle(self, *args, **options):
        self.stdout.write(f"Marketplace: {services.sweep()} listings changed.")
