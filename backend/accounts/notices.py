"""E-mails of the accounts app. Every text goes through `tr` so it has an Arabic version (ilaf/locale_ar_errors.py)."""
from django.conf import settings

from ilaf.emails import send_brand_email
from ilaf.i18n import format_date, language_for_email, tr


def send_referral_reward(referrer, sub):
    """Tell the person who invited a friend that a free month was added to their plan."""
    lang = language_for_email(referrer.email)
    send_brand_email(
        referrer.email,
        tr(lang, "You earned a free month on {product}", product=settings.PRODUCT_NAME),
        tr(lang, "A free month for you"),
        [
            tr(lang, "A person you invited has paid for a plan. We added one free month to {company}.", company=sub.workspace.name),
            tr(lang, "Your plan now runs until {date}.", date=format_date(lang, sub.ends_at)),
        ],
        tr(lang, "See your referrals"),
        f"{settings.WEB_BASE_URL}/app/referrals",
        lang=lang,
    )
