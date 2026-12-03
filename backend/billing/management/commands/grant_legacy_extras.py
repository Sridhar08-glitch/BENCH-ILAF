"""Give the customers who paid for a Personal or Business plan before extras existed every extra they could use, for free, until the
period they already paid for ends (nobody loses a feature in the middle of a term).

Each card of a personal workspace with a live legacy plan gets a complimentary card purchase that ends with the plan's period, and one
complimentary row per extra. Idempotent: a card that already has a purchase is skipped. Run it once after migrating. While the setting
LEGACY_PLANS_INCLUDE_EXTRAS is on (the default) a live legacy plan also includes every extra by itself; switch it off after this
command ran and the extras then end with each customer's current period.
"""
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from billing.catalogue import CARD_PLAN_CODE
from billing.entitlements import GATED_CODES
from billing.models import CardExtra, CardPurchase, Extra, Subscription
from billing.services import _sub_live, plan_is_paid


class Command(BaseCommand):
    help = "Give current paid personal workspaces the extras they could use before, free until their current period ends."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Only count what would be granted.")

    def handle(self, *args, **options):
        now = timezone.now()
        extras = list(Extra.objects.filter(code__in=GATED_CODES, kind__in=("section", "feature")))
        subs = Subscription.objects.select_related("workspace", "plan").filter(workspace__kind="personal")
        cards = granted = 0
        for sub in subs:
            if not plan_is_paid(sub.plan) or sub.plan_id == CARD_PLAN_CODE or not _sub_live(sub, now):
                continue
            for card in sub.workspace.cards.filter(purchase__isnull=True):
                cards += 1
                if options["dry_run"]:
                    continue
                with transaction.atomic():
                    purchase = CardPurchase.objects.create(
                        workspace=sub.workspace, card=card, card_name=card.name[:120], status="active", price_minor=0,
                        currency=sub.plan.currency, interval="year", started_at=now, paid_until=sub.ends_at,
                    )
                    CardExtra.objects.bulk_create([
                        CardExtra(purchase=purchase, extra=e, quantity=1, price_minor=0, currency=e.currency, started_at=now,
                                  ends_at=sub.ends_at, complimentary=True)
                        for e in extras
                    ])
                granted += 1
        self.stdout.write(f"Cards found: {cards}, granted: {granted}")
