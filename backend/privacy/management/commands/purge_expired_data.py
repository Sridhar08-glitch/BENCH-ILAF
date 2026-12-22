from django.core.management.base import BaseCommand

from privacy import retention


class Command(BaseCommand):
    help = "Delete short-lived personal data: baskets older than 14 days, download grants 90 days after expiry, old SSO attempts. Run daily."

    def handle(self, *args, **options):
        counts = retention.purge_expired_data()
        self.stdout.write("Purged " + ", ".join(f"{n} {name.replace('_', ' ')}" for name, n in counts.items()) + ".")
