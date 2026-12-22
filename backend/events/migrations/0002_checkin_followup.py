import secrets

from django.db import migrations, models

ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def backfill(apps, schema_editor):
    Row = apps.get_model("events", "EventRegistration")
    used = set()
    for row in Row.objects.filter(checkin_code="").iterator():
        while True:
            code = "".join(secrets.choice(ALPHABET) for _ in range(8))
            if (row.event_id, code) not in used:
                break
        used.add((row.event_id, code))
        Row.objects.filter(pk=row.pk).update(checkin_code=code)


class Migration(migrations.Migration):

    dependencies = [("events", "0001_initial")]

    operations = [
        migrations.AddField("event", "follow_up_sent_at", models.DateTimeField(blank=True, null=True)),
        migrations.AddField("event", "follow_up_count", models.PositiveIntegerField(default=0)),
        migrations.AddField("eventregistration", "checkin_code", models.CharField(blank=True, default="", max_length=12)),
        migrations.AddField("eventregistration", "checked_in_at", models.DateTimeField(blank=True, null=True)),
        migrations.AddField("eventregistration", "mail_optout", models.BooleanField(default=False)),
        migrations.RunPython(backfill, migrations.RunPython.noop),
        migrations.AddConstraint(
            "eventregistration", models.UniqueConstraint(fields=("event", "checkin_code"), name="one_checkin_code_per_event")
        ),
    ]
