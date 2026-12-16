"""Daily e-mail alerts about card views, and the leftover "N new leads" mails. Run once a day from cron, for example:

    30 6 * * *  cd /path/to/backend && .venv/bin/python manage.py send_milestone_alerts

* View milestones (100, 500, 1000, 5000, 10000 total views): one mail per card and milestone, ever (a row in `MilestoneLog` with a
  unique key). When a card jumps over several milestones in a day, one mail is sent for the highest and the lower ones are logged
  as passed. Running the command again sends nothing twice.
* View spikes (only for people who switched them on): yesterday (UTC) had at least 20 views and at least 3 times the average of the
  14 days before it. One mail per card per day (`SpikeLog`).
* Lead alerts waiting for their 5 minute gap (the "N new leads" batch) are sent too, so a quiet card never keeps them back.

`--baseline` records the milestones every card has reached now and sends nothing: use it once when the feature is first switched on,
so old cards do not all get a mail for a milestone they passed long ago. `--dry-run` only counts.
"""
from datetime import datetime, time, timedelta, timezone as dt_tz

from django.core.management.base import BaseCommand
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from analytics.models import Event, event_count
from cards.models import Card
from notify import alerts
from notify.models import MilestoneLog, SpikeLog


class Command(BaseCommand):
    help = "Send the view milestone and view spike e-mails, and the batched lead alerts."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Count what would go out, send and record nothing.")
        parser.add_argument("--baseline", action="store_true", help="Record the milestones reached so far without sending mail.")
        parser.add_argument("--day", help="The day to check for spikes, YYYY-MM-DD (default: yesterday, UTC).")

    def handle(self, *args, **options):
        dry, baseline = options["dry_run"], options["baseline"]
        stats = {"milestones": 0, "passed": 0, "spikes": 0, "lead_batches": 0}
        self._milestones(dry, baseline, stats)
        if not baseline:
            self._spikes(dry, options["day"], stats)
            if not dry:
                stats["lead_batches"] = alerts.flush_pending_lead_alerts()
        label = "Would send" if dry else "Sent"
        self.stdout.write(
            f"{label}: {stats['milestones']} milestone mails, {stats['spikes']} busy-day mails, {stats['lead_batches']} lead batches. "
            f"Milestones passed over: {stats['passed']}."
        )

    def _milestones(self, dry, baseline, stats):
        lowest = alerts.MILESTONES[0]
        totals = (
            Event.objects.filter(type="view", card__workspace__deleted_at__isnull=True)
            .values("card").annotate(n=event_count()).filter(n__gte=lowest)
        )
        logged = {}
        for card_id, milestone in MilestoneLog.objects.values_list("card_id", "milestone"):
            logged.setdefault(card_id, set()).add(milestone)
        for row in totals.iterator():
            reached = alerts.milestones_reached(row["n"])
            new = [m for m in reached if m not in logged.get(row["card"], set())]
            if not new:
                continue
            highest = new[-1]
            if dry:
                stats["milestones"] += 0 if baseline else 1
                continue
            card = Card.objects.select_related("workspace", "owner", "member__user").filter(pk=row["card"]).first()
            if card is None:
                continue
            for m in new:
                try:
                    with transaction.atomic():
                        MilestoneLog.objects.create(card=card, milestone=m, mailed=(m == highest and not baseline))
                except IntegrityError:  # a second run at the same moment got there first
                    if m == highest:
                        highest = None
            stats["passed"] += len(new) - 1
            if highest and not baseline and card.status != "suspended":
                if alerts.send_milestone(card, highest):
                    stats["milestones"] += 1

    def _spikes(self, dry, day_text, stats):
        if day_text:
            day = datetime.strptime(day_text, "%Y-%m-%d").date()
        else:
            day = (timezone.now().astimezone(dt_tz.utc) - timedelta(days=1)).date()
        start = datetime.combine(day, time.min, tzinfo=dt_tz.utc)
        end = start + timedelta(days=1)
        base_start = start - timedelta(days=alerts.SPIKE_BASELINE_DAYS)
        busy = (
            Event.objects.filter(type="view", created_at__gte=start, created_at__lt=end)
            .values("card").annotate(n=event_count()).filter(n__gte=alerts.SPIKE_MIN_VIEWS)
        )
        already = set(SpikeLog.objects.filter(day=day).values_list("card_id", flat=True))
        for row in busy:
            if row["card"] in already:
                continue
            before = (
                Event.objects.filter(type="view", card_id=row["card"], created_at__gte=base_start, created_at__lt=start)
                .aggregate(n=event_count())["n"]
            )
            if not alerts.is_spike(row["n"], before):
                continue
            if dry:
                stats["spikes"] += 1
                continue
            card = Card.objects.select_related("workspace", "owner", "member__user").filter(pk=row["card"]).first()
            if card is None or card.workspace.deleted_at is not None:
                continue
            try:
                with transaction.atomic():
                    SpikeLog.objects.create(card=card, day=day, views=row["n"])
            except IntegrityError:
                continue
            if alerts.send_spike(card, row["n"]):
                stats["spikes"] += 1
