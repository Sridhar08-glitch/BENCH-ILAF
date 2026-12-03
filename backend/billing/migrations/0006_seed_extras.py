"""Create the placeholder extras catalogue and the Card plan (idempotent: existing rows keep what staff edited)."""
from django.db import migrations

from billing.catalogue import SEED


def seed(apps, schema_editor):
    Extra = apps.get_model("billing", "Extra")
    Plan = apps.get_model("billing", "Plan")
    for order, (code, name_en, name_ar, kind, price, limit, unit, desc_en, desc_ar) in enumerate(SEED, start=1):
        Extra.objects.get_or_create(code=code, defaults={
            "name_en": name_en, "name_ar": name_ar, "description_en": desc_en, "description_ar": desc_ar, "kind": kind,
            "price_minor": price, "currency": "QAR", "interval": "year", "limit_value": limit, "limit_unit": unit,
            "applies_to": "personal", "active": True, "sort_order": order,
        })
    Plan.objects.get_or_create(code="card", defaults={
        "name": "Card", "kind": "personal", "interval": "year", "price_minor": 4900, "currency": "QAR", "max_cards": 1000,
        "per_seat": False, "min_seats": 1, "active": True, "sort_order": 1,
        "features": ["One digital card with its own renewal date", "Add extras to this card only"],
    })


class Migration(migrations.Migration):
    dependencies = [("billing", "0005_extras_and_card_purchases")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
