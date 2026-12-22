"""Data migration for the new plan set (billing/plan_data.py). Nothing is deleted; existing subscriptions keep working.

1. Every Plan row gets the new price fields from the old ones: a yearly plan -> price_year = price_minor, price_month =
   monthly_price_minor; a monthly plan -> price_month = price_minor, price_year = empty. A plan with no price (free, Enterprise)
   has none of the new prices.
2. Every Subscription gets `interval` (month when its paid period is 45 days or shorter, else year).
3. Every Extra gets price_year_minor = price_minor and a placeholder price_month_minor = price_minor / 10 (staff set the real ones).
4. The decisions are applied: professional and starter become flat plans with a monthly and a yearly price; team is created when
   missing; enterprise includes everything; personal, business, company and growth are retired (inactive); free includes nothing.
   Prices staff changed on plans that keep their structure (personal, business, company, growth) are not touched.
"""
from datetime import timedelta

from django.db import migrations

RETIRED = ("personal", "business", "company", "growth")
# Replaced as a whole (structure, prices, texts): the plans sold today.
REPLACED = ("professional", "starter", "enterprise")


def forwards(apps, schema_editor):
    from billing.plan_data import PLANS

    Plan = apps.get_model("billing", "Plan")
    Subscription = apps.get_model("billing", "Subscription")
    Extra = apps.get_model("billing", "Extra")

    for plan in Plan.objects.all():
        if plan.price_minor:
            if plan.interval == "year":
                plan.price_year_minor = plan.price_minor
                plan.price_month_minor = plan.monthly_price_minor
            else:
                plan.price_month_minor = plan.price_minor
                plan.price_year_minor = None
        plan.save()

    for sub in Subscription.objects.select_related("plan"):
        sub.interval = "month" if (sub.ends_at - sub.starts_at) <= timedelta(days=45) else "year"
        sub.save(update_fields=["interval"])

    for extra in Extra.objects.all():
        extra.price_year_minor = extra.price_minor
        extra.price_month_minor = round(extra.price_minor / 10)
        extra.save(update_fields=["price_year_minor", "price_month_minor"])

    wanted = {row["code"]: row for row in PLANS}
    for code in REPLACED:
        row = {k: v for k, v in wanted[code].items() if k != "code"}
        row.setdefault("active", True)
        plan, _ = Plan.objects.get_or_create(code=code, defaults=row)
        for key, value in row.items():
            setattr(plan, key, value)
        plan.save()

    team = wanted["team"]
    Plan.objects.get_or_create(code="team", defaults={k: v for k, v in team.items() if k != "code"})

    free = Plan.objects.filter(code="free").first()
    if free is not None:
        free.feature_keys = []
        free.sort_order = 0
        free.save(update_fields=["feature_keys", "sort_order"])

    for code in RETIRED:
        plan = Plan.objects.filter(code=code).first()
        if plan is None:
            continue
        plan.active = False
        plan.sort_order = wanted[code]["sort_order"]
        if code == "growth":
            plan.features = wanted[code]["features"]
            plan.features_ar = wanted[code]["features_ar"]
        plan.save()

    card = Plan.objects.filter(code="card").first()
    if card is not None:
        card.sort_order = 14
        card.price_year_minor = card.price_minor
        card.save(update_fields=["sort_order", "price_year_minor"])


class Migration(migrations.Migration):

    dependencies = [
        ("billing", "0012_plans_monthly_yearly_addons"),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
