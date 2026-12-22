"""Short-lived personal data is removed on a schedule, whether or not any job that reads it ran (run daily by `purge_expired_data`).

* saved baskets (a buyer's e-mail address): 14 days
* download grants: 90 days after they expired (they hold no address, only the order link and counters)
* single sign-on attempts in flight: 1 hour (they hold the address typed on the sign-in page)
Event reminder times live on the registration and are kept as long as the registration is.
"""
from datetime import timedelta

from django.utils import timezone

from orders.automation import BASKET_KEEP
from orders.models import AbandonedBasket, DownloadGrant
from workspaces.models import SsoLoginState

GRANT_KEEP_AFTER_EXPIRY = timedelta(days=90)
SSO_STATE_KEEP = timedelta(hours=1)


def purge_expired_data(now=None):
    """Returns {"baskets": n, "download_grants": n, "sso_login_states": n}."""
    now = now or timezone.now()
    return {
        "baskets": AbandonedBasket.objects.filter(created_at__lt=now - BASKET_KEEP).delete()[0],
        "download_grants": DownloadGrant.objects.filter(expires_at__lt=now - GRANT_KEEP_AFTER_EXPIRY).delete()[0],
        "sso_login_states": SsoLoginState.objects.filter(created_at__lt=now - SSO_STATE_KEEP).delete()[0],
    }
