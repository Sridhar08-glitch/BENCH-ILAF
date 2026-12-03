"""Custom domains are an Enterprise feature only: take the Personal "domain" extra off sale."""
from django.db import migrations


def retire(apps, schema_editor):
    apps.get_model("billing", "Extra").objects.filter(code="domain").update(active=False)


class Migration(migrations.Migration):
    dependencies = [("billing", "0006_seed_extras")]
    operations = [migrations.RunPython(retire, migrations.RunPython.noop)]
