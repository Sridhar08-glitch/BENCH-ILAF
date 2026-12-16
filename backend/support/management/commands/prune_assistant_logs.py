"""Delete the help assistant's question log after 180 days. Run once a day from cron:

    manage.py prune_assistant_logs [--days 180]

The log (support.BotLog) keeps a trimmed question (no email addresses, no long digit runs), the language, the role and plan kind,
the topic and whether it helped. It is only there so staff can see which questions had no answer."""
from django.core.management.base import BaseCommand

from support.assistant import service


class Command(BaseCommand):
    help = "Delete help assistant log rows older than 180 days."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=service.RETENTION_DAYS)

    def handle(self, *args, **options):
        days = max(30, options["days"])
        deleted = service.prune(days=days)
        self.stdout.write(f"Assistant log: deleted {deleted} rows older than {days} days")
