"""Rebuild the Trending table of the people network. Run every hour from cron:

    manage.py refresh_trending

Scores come from the anonymous visit events of the last 7 days (week) and 30 days (month); see `network.discover` for the exact rules and
their limits (a card's own owner cannot be told apart from other visitors). The old rows of a period are replaced in one transaction,
so a reader never sees a half-built table. Running it twice does no harm. The same run also refreshes the "plan is live" flag and the
search text of listed cards, and removes the network events older than 3 days and the typing pings older than 2 minutes.
"""
from django.core.management.base import BaseCommand

from network import discover, services


class Command(BaseCommand):
    help = "Rebuild the Trending table of the people network (hourly)."

    def handle(self, *args, **options):
        written = discover.refresh()
        pruned = services.prune_events()
        self.stdout.write(f"Trending: {written.get('week', 0)} cards this week, {written.get('month', 0)} this month; removed {pruned} old events.")
