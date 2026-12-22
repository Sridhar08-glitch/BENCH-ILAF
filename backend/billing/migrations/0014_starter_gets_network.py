from django.db import migrations


def starter_gets_network(apps, schema_editor):
    """Starter now includes the People network (Discover). Only the key is added, so prices and any other change staff made stay."""
    Plan = apps.get_model("billing", "Plan")
    for plan in Plan.objects.filter(code="starter"):
        keys = list(plan.feature_keys or [])
        if "network" not in keys:
            keys.append("network")
            plan.feature_keys = keys
        # The lines of the public plan list, once, before "Extra cards when you need them" (the last line).
        for field, line in (("features", "People network"), ("features_ar", "شبكة الأشخاص")):
            lines = list(getattr(plan, field) or [])
            if lines and line not in lines:
                lines.insert(len(lines) - 1, line)
                setattr(plan, field, lines)
        plan.save(update_fields=["feature_keys", "features", "features_ar"])


class Migration(migrations.Migration):

    dependencies = [
        ("billing", "0013_plan_set_and_prices"),
    ]

    operations = [
        migrations.RunPython(starter_gets_network, migrations.RunPython.noop),
    ]
