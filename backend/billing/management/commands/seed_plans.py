from django.core.management.base import BaseCommand

from billing.models import Plan
from billing.plan_data import PLANS


class Command(BaseCommand):
    help = "Create the starting plans (billing/plan_data.py). Existing plans keep their edited prices unless --reset is given."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="Overwrite existing plans with the defaults.")

    def handle(self, *args, **options):
        created = updated = 0
        for data in PLANS:
            defaults = {k: v for k, v in data.items() if k != "code"}
            if options["reset"]:
                _, was_created = Plan.objects.update_or_create(code=data["code"], defaults=defaults)
            else:
                _, was_created = Plan.objects.get_or_create(code=data["code"], defaults=defaults)
            created += was_created
            updated += (not was_created) and options["reset"]
        # The per-card plan and the extras catalogue (placeholder prices) come with the plans; edited prices are kept.
        from billing import catalogue

        catalogue.seed(reset=False)
        if options["verbosity"] > 0:
            self.stdout.write(f"Plans created: {created}, reset: {updated}")
