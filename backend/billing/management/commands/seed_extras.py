from django.core.management.base import BaseCommand

from billing import catalogue


class Command(BaseCommand):
    help = "Create the temporary placeholder extras (prices and limits). Existing rows keep what staff edited unless --reset is given."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="Overwrite existing extras with the placeholder defaults.")

    def handle(self, *args, **options):
        created, updated = catalogue.seed(reset=options["reset"])
        self.stdout.write(f"Extras created: {created}, reset: {updated}")
