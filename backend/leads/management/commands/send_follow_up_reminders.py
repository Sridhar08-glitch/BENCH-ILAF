"""Send the follow-up reminders that are due. Run it every 15 minutes or so (a scheduled task); running it twice does no harm."""
from django.core.management.base import BaseCommand

from leads.reminders import send_due_reminders


class Command(BaseCommand):
    help = "E-mail people about contacts whose follow-up date has come."

    def handle(self, *args, **options):
        self.stdout.write(f"Reminded about {send_due_reminders()} contact(s).")
