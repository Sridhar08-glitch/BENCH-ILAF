"""Give every card that renews soon the catalogue prices of today, so a price change staff made reaches existing buyers at their
next renewal and not before. Cards on a Stripe subscription also get the new price on their subscription items. Run daily."""
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from billing import purchases
from billing.models import CardPurchase


class Command(BaseCommand):
    help = "Refresh the price snapshots of card purchases that renew within the next days (default 7)."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=7)

    def handle(self, *args, **options):
        now = timezone.now()
        soon = CardPurchase.objects.filter(status="active", paid_until__gte=now, paid_until__lte=now + timedelta(days=options["days"]))
        changed = 0
        for purchase in soon:
            changed += bool(purchases.refresh_snapshots(purchase, push=True))
        self.stdout.write(f"Card purchases refreshed: {changed}")
