"""Per-plan feature switches: which parts of the product a plan includes (Plan.feature_keys).

A workspace may use a feature when its subscription's plan lists the key. A workspace without a subscription row behaves exactly
like the free plan: no paid feature (the free plan's keys, or none when that row is missing). One exception: a workspace that holds
a live Products extra on a card (billing.models.SubscriptionExtra, code "products") may use `store`, whatever its plan lists.
The Enterprise-only gate (billing.services.require_enterprise) is separate and unchanged.
"""
from ilaf.errors import ApiError

# key -> (what staff see, short label). The web keeps the en/ar labels in its own texts (plan.feature.<key>). One list for the model default, the staff editor, the plan list and the web.
FEATURES = {
    "store": ("Products and orders: create and edit the store", "Store and orders"),
    "events": ("Events: create events and take registrations", "Events"),
    "network": ("People network: discover people and send connection requests", "People network"),
    "suggestions": ("Suggested connections, matched by AI", "AI connection suggestions"),
    "partnerships": ("Partnership proposals between companies", "Partnerships"),
    "analytics_full": ("Full analytics: people, departments, links and sources", "Full analytics"),
    "team": ("Employee cards: invite people and import a team", "Team cards"),
    "brand": ("Brand center: logo, colours and locked design", "Brand center"),
    "integrations_basic": ("Webhooks and API keys (Enterprise rules still apply)", "Webhooks and API keys"),
}
FEATURE_KEYS = list(FEATURES)


# The product features of each plan sold today. Legacy plans (company, personal, business, card) keep ALL keys, as they always had.
# The free plan (and an account with no subscription at all) has none: everything paid is locked.
NEW_PLAN_KEYS = {
    "free": [],
    "professional": ["events", "network", "analytics_full", "integrations_basic"],
    "starter": ["store", "events", "network", "analytics_full"],
    "team": ["store", "events", "network", "analytics_full", "team", "brand", "integrations_basic"],
    "growth": list(FEATURE_KEYS),
    "enterprise": list(FEATURE_KEYS),
}


def default_feature_keys():
    """The Plan.feature_keys default: every key."""
    return list(FEATURE_KEYS)


def feature_catalogue():
    return [{"key": k, "description": d, "label": label} for k, (d, label) in FEATURES.items()]


def plan_keys(plan):
    """The keys one plan includes, in catalogue order (unknown stored keys are ignored)."""
    stored = set(plan.feature_keys or [])
    return [k for k in FEATURE_KEYS if k in stored]


STORE_EXTRA_CODE = "products"


def free_keys():
    """The keys of the free plan, which is also what an account without any subscription row gets."""
    from .models import Plan

    plan = Plan.objects.filter(code="free").first()
    return plan_keys(plan) if plan is not None else []


def has_store_extra(workspace):
    """A live Products extra bought on a card of this workspace (it unlocks the store features)."""
    from .models import SubscriptionExtra
    from .services import _sub_live

    rows = SubscriptionExtra.objects.filter(subscription__workspace=workspace, extra_id=STORE_EXTRA_CODE).select_related("subscription")
    return any(r.is_live() and _sub_live(r.subscription) for r in rows)


def workspace_keys(workspace, sub=False):
    """The keys a workspace may use: its subscription's plan (plus `store` with a live Products extra), or the free plan's keys
    when it has no subscription row. `sub` is the already loaded subscription (None = none), to save a query."""
    from .services import get_subscription

    if sub is False:
        sub = get_subscription(workspace)
    if sub is None:
        return free_keys()
    keys = plan_keys(sub.plan)
    if "store" not in keys and sub.plan.allow_extras and has_store_extra(workspace):
        keys = [k for k in FEATURE_KEYS if k in keys or k == "store"]
    return keys


def workspace_allows(workspace, key):
    return key in workspace_keys(workspace)


def user_keys(user):
    """For features that belong to a person, not a workspace (the network): the union over the workspaces the person belongs to.
    A person with no workspace gets the free plan's keys."""
    from workspaces.models import Member, Workspace

    ids = list(Member.objects.filter(user=user, status="active").values_list("workspace_id", flat=True).distinct())
    keys = set()
    for ws in Workspace.objects.filter(pk__in=ids):
        keys.update(workspace_keys(ws))
    if not ids:
        keys.update(free_keys())
    return [k for k in FEATURE_KEYS if k in keys]


def feature_error(key):
    return ApiError(
        "plan_feature", "Your plan does not include this feature. See the plans to add it.", 403, data={"feature": key},
    )


def store_account_error():
    return ApiError(
        "store_not_for_individual",
        "Selling is for Home business, Company and Enterprise accounts. Change your account type in Settings.", 403,
    )


def require_store_account(user):
    """Selling (products and the store settings) is for Home business, Company and Enterprise accounts: a person whose own account
    type is Individual cannot add or change them. It is the acting user's own account type that counts (an employee of a company
    is judged by their own account too). Buying from a shop is never affected: the public endpoints do not call this."""
    if getattr(user, "account_type", "") == "individual":
        raise store_account_error()


def require_feature(workspace, key):
    if not workspace_allows(workspace, key):
        raise feature_error(key)


def require_user_feature(user, key):
    if key not in user_keys(user):
        raise feature_error(key)
