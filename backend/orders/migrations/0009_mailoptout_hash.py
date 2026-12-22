"""The shop mail opt-out list keeps a keyed hash of each address instead of the address itself."""
import hashlib
import hmac

from django.conf import settings
from django.db import migrations, models


def hash_existing(apps, schema_editor):
    MailOptOut = apps.get_model("orders", "MailOptOut")
    key = settings.SECRET_KEY.encode()
    for row in MailOptOut.objects.all():
        row.email_hash = hmac.new(key, (row.email or "").strip().lower().encode(), hashlib.sha256).hexdigest()
        row.save(update_fields=["email_hash"])


def unhash(apps, schema_editor):  # the addresses cannot be recovered; the rows are dropped
    apps.get_model("orders", "MailOptOut").objects.all().delete()


class Migration(migrations.Migration):
    dependencies = [("orders", "0008_digital_goods_memberships")]

    operations = [
        migrations.RemoveConstraint(model_name="mailoptout", name="orders_mailoptout_uniq"),
        migrations.AddField(
            model_name="mailoptout", name="email_hash", field=models.CharField(default="", max_length=64), preserve_default=False,
        ),
        migrations.RunPython(hash_existing, unhash),
        migrations.RemoveField(model_name="mailoptout", name="email"),
        migrations.AddConstraint(
            model_name="mailoptout",
            constraint=models.UniqueConstraint(fields=("workspace", "email_hash"), name="orders_mailoptout_hash_uniq"),
        ),
    ]
