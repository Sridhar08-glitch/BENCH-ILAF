"""The staff Billing screens: plans, the summary tiles, upcoming renewals, failed payments, free weeks, payments (with a CSV)
and the billing facts of one company. Reading needs the same role as every staff screen ("view"); granting a plan period needs
"plans"; the payments CSV needs "export". Amounts are minor units of the payment's own currency (QAR).

Nothing here shows what a contact, an order or a booking says: the contact-sharing block of a company holds counts only."""
from datetime import timedelta

from django.db.models import Count, Exists, OuterRef, Q
from django.utils import timezone
from rest_framework.response import Response

from billing import enterprise
from billing.features import FEATURE_KEYS, FEATURES, feature_catalogue
from billing.models import Extra, Payment, Plan, Subscription
from billing.services import (
    ENTERPRISE_PLAN_CODE, FREE_PLAN_CODE, SOLD_PLAN_CODES, enterprise_allowed, enterprise_grandfathered, get_subscription, grace_for, grant_period, subscription_json,
)
from billing.views import plan_json
from cards.models import Card
from ilaf.errors import ApiError, validation_error
from ilaf.utils import iso
from leads.models import Lead
from workspaces import domains
from workspaces.models import CustomDomain, Member

from . import billing_data as data, services
from .common import csv_response, paged
from .ops_services import customer_event
from .perms_map import roles_for
from .permissions import StaffView
from .views_customers import get_company

PAYMENT_SORTS = {"newest": ("-paid_at", "id"), "oldest": ("paid_at", "id"), "amount": ("-amount_minor", "-paid_at", "id"), "company": ("workspace__name", "-paid_at", "id")}
RENEWAL_SORTS = {"soonest": ("ends_at", "id"), "company": ("workspace__name", "ends_at", "id"), "plan": ("plan__sort_order", "ends_at", "id")}
FAILED_SORTS = {"oldest": ("payment_failed_at", "id"), "newest": ("-payment_failed_at", "id"), "company": ("workspace__name", "id")}
FREE_SORTS = {"ends": ("ends_at", "id"), "started": ("-starts_at", "id"), "owner": ("owner_email", "id")}


def _order(params, table, default):
    return table.get(params.get("sort"), table[default])


# ---------------------------------------------------------------- the page: plans, grants, tiles
class BillingView(StaffView):
    """The plan list, the summary tiles and the periods granted by hand."""

    perm = "view"

    def get(self, request):
        counts = {r["plan_id"]: r["n"] for r in Subscription.objects.values("plan_id").annotate(n=Count("id")).order_by()}
        plans = [{**plan_json(p), "active": p.active, "sort_order": p.sort_order, "companies": counts.get(p.code, 0)} for p in Plan.objects.order_by("kind", "sort_order")]
        grants = Payment.objects.filter(source="manual").select_related("workspace", "plan").order_by("-paid_at")[:20]
        return Response({
            "summary": data.summary(), "plans": plans, "feature_catalogue": feature_catalogue(),
            "grants": [
                {"company_id": str(g.workspace_id), "company": g.workspace.name, "kind": g.workspace.kind, "plan": g.plan.name, "seats": g.seats, "until": iso(g.period_end), "at": iso(g.paid_at)}
                for g in grants
            ],
        })


class BillingGrantView(StaffView):
    perm = "view"
    write_roles = roles_for("plans")

    def post(self, request):
        body = request.data if isinstance(request.data, dict) else {}
        ws = get_company(body.get("company_id"))
        plan = None
        if body.get("plan_code"):
            plan = Plan.objects.filter(code=body["plan_code"], kind="company", active=True).first()
            if plan is None:
                raise validation_error({"plan_code": ["Choose a plan from the list."]})
        seats = body.get("seats")
        if seats is not None and (not isinstance(seats, int) or isinstance(seats, bool) or not 1 <= seats <= 10000):
            raise validation_error({"seats": ["Enter a whole number of seats."]})
        if plan is not None and plan.code == ENTERPRISE_PLAN_CODE and seats is None:
            raise validation_error({"seats": ["Enter the number of seats for the Enterprise period."]})
        reason = str(body.get("reason") or "").strip()
        if len(reason) < 5:
            raise validation_error({"reason": ["Write a reason of at least 5 characters."]})
        try:
            payment = grant_period(ws, plan, seats)
        except ValueError as exc:
            raise validation_error({"plan_code": [str(exc)]}) from exc
        services.log(request, "plan.granted", "company", ws.id, ws.name, {"plan": payment.plan.code, "seats": payment.seats, "reason": reason[:300]})
        customer_event(request, ws, "plan.granted", "workspace", ws.id, ws.name, {"plan": payment.plan.code, "seats": payment.seats})
        return Response({"company": ws.name, "plan": payment.plan.name, "seats": payment.seats, "until": iso(payment.period_end)}, status=201)


# ---------------------------------------------------------------- tables
def _who(sub):
    ws = sub.workspace
    return {"workspace_id": str(sub.workspace_id), "company": ws.name, "kind": ws.kind}


class BillingRenewalsView(StaffView):
    """Paid plans whose period ends soon. Filters: window (7, 30, 90 days; default 30), renew (auto or manual), sort."""

    perm = "view"

    def get(self, request):
        params = request.query_params
        now = timezone.now()
        days = {"7": 7, "30": 30, "90": 90}.get(params.get("window"), 30)
        qs = data.live_paid(now).filter(ends_at__lt=now + timedelta(days=days)).select_related("workspace", "plan").annotate(owner_email=data.owner_email_of())
        if params.get("renew") == "auto":
            qs = qs.filter(auto_renew=True, cancel_at_period_end=False)
        elif params.get("renew") == "manual":
            qs = qs.filter(Q(auto_renew=False) | Q(cancel_at_period_end=True))
        qs = qs.order_by(*_order(params, RENEWAL_SORTS, "soonest"))

        def row(sub):
            return {
                **_who(sub), "plan_code": sub.plan_id, "plan": sub.plan.name, "seats": sub.seats_total, "ends_at": iso(sub.ends_at),
                "days_left": (sub.ends_at - now).days if sub.ends_at >= now else -((now - sub.ends_at).days + 1),
                "renewal": data.renewal_mode(sub), "payment_failed": sub.payment_failed_at is not None, "owner_email": sub.owner_email or "",
            }

        return Response(paged(request, qs, row))


class BillingFailedView(StaffView):
    """Subscriptions whose last renewal payment failed (the grace days still apply)."""

    perm = "view"

    def get(self, request):
        qs = (
            Subscription.objects.filter(payment_failed_at__isnull=False, workspace__deleted_at__isnull=True).select_related("workspace", "plan")
            .annotate(owner_email=data.owner_email_of()).order_by(*_order(request.query_params, FAILED_SORTS, "oldest"))
        )
        now = timezone.now()

        def row(sub):
            return {
                **_who(sub), "plan_code": sub.plan_id, "plan": sub.plan.name, "seats": sub.seats_total, "owner_email": sub.owner_email or "",
                "failed_at": iso(sub.payment_failed_at), "invoice_id": sub.failed_invoice_id, "ends_at": iso(sub.ends_at),
                "grace_ends_at": iso(sub.ends_at + grace_for(sub)), "live": sub.ends_at + grace_for(sub) >= now,
            }

        return Response(paged(request, qs, row))


class BillingFreeWeeksView(StaffView):
    """The 7-day free weeks of personal workspaces. Filter: state (running, ending_soon, ended, all)."""

    perm = "view"

    def get(self, request):
        params = request.query_params
        now = timezone.now()
        qs = Subscription.objects.filter(workspace__kind="personal", workspace__deleted_at__isnull=True, plan_id=FREE_PLAN_CODE).select_related("workspace")
        state = params.get("state", "all")
        if state == "running":
            qs = qs.filter(ends_at__gt=now)
        elif state == "ending_soon":
            qs = qs.filter(ends_at__gt=now, ends_at__lte=now + timedelta(days=data.FREE_ENDING_DAYS))
        elif state == "ended":
            qs = qs.filter(ends_at__lte=now)
        qs = qs.annotate(
            owner_email=data.owner_email_of(), published=Exists(Card.objects.filter(workspace=OuterRef("workspace_id"), status="published")),
        ).order_by(*_order(params, FREE_SORTS, "ends"))
        return Response(paged(request, qs, lambda s: {
            "workspace_id": str(s.workspace_id), "owner_email": s.owner_email or "", "started_at": iso(s.starts_at), "ends_at": iso(s.ends_at),
            "state": "ended" if s.ends_at <= now else "ending_soon" if s.ends_at <= now + timedelta(days=data.FREE_ENDING_DAYS) else "running",
            "published": bool(s.published),
        }))


def filtered_payments(params):
    qs = Payment.objects.select_related("workspace", "plan")
    term = (params.get("q") or "").strip()[:100]
    if term:
        qs = qs.filter(Q(number__icontains=term) | Q(workspace__name__icontains=term) | Q(stripe_invoice_id__icontains=term))
    if params.get("source") in ("stripe", "dev", "manual"):
        qs = qs.filter(source=params["source"])
    if params.get("plan"):
        qs = qs.filter(plan_id=params["plan"])
    return qs.order_by(*_order(params, PAYMENT_SORTS, "newest"))


def payment_json(p):
    return {
        "id": str(p.id), "number": p.number, "company_id": str(p.workspace_id), "company": p.workspace.name, "kind": p.workspace.kind,
        "plan_code": p.plan_id, "plan": p.plan.name, "seats": p.seats, "amount_minor": p.amount_minor, "currency": p.currency, "source": p.source,
        "paid_at": iso(p.paid_at), "period_end": iso(p.period_end), "stripe_invoice_id": p.stripe_invoice_id or "",
    }


class BillingPaymentsView(StaffView):
    """Recent payments, newest first. Filters: q (invoice number, company, Stripe invoice), source, plan, sort."""

    perm = "view"

    def get(self, request):
        return Response(paged(request, filtered_payments(request.query_params), payment_json, 20))


class BillingPaymentsExportView(StaffView):
    """The payments the filters match as a CSV (at most 5000 rows). Admin and support only; written to the audit log."""

    perm = "export"

    def get(self, request):
        rows = list(filtered_payments(request.query_params)[:5000])
        services.log(request, "billing.exported", "export", "", f"{len(rows)} payments", {"rows": len(rows)})
        return csv_response(
            "payments.csv",
            ["Invoice", "Company", "Plan", "Seats", "Amount", "Currency", "Source", "Paid (UTC)", "Period ends (UTC)", "Stripe invoice"],
            [[p.number, p.workspace.name, p.plan.name, p.seats, f"{p.amount_minor / 100:.2f}", p.currency, p.source, iso(p.paid_at), iso(p.period_end), p.stripe_invoice_id or ""] for p in rows],
        )


# ---------------------------------------------------------------- one company
def domain_json(ws):
    """The custom web address claim of a company as staff read it: status and dates, never the DNS token."""
    row = domains.get_row(ws)
    if row is None:
        return None
    info = domains.info_json(ws)
    info.pop("records", None)
    info.update({
        "requested_at": iso(row.requested_at), "failing_since": iso(row.failing_since), "broken_at": iso(row.broken_at),
        "holding": row.status in CustomDomain.HOLDING,
    })
    return info


def sharing_json(ws):
    """How many employees switched on "share my new contacts with the company": counts only, never a contact."""
    employees = Member.objects.filter(workspace=ws, role="employee", status="active")
    row = employees.aggregate(total=Count("id"), sharing=Count("id", filter=Q(share_contacts=True)))
    return {
        "employees": row["total"], "sharing": row["sharing"],
        "last_changed_at": iso(employees.exclude(share_contacts_changed_at=None).order_by("-share_contacts_changed_at").values_list("share_contacts_changed_at", flat=True).first()),
        "contacts_shared": Lead.objects.filter(workspace=ws, shared_with_company=True).count(),
    }


def subscription_panel(ws, now):
    """The Subscription panel: the public subscription object plus the plan name, the failed invoice and the Stripe ids."""
    sub = get_subscription(ws)
    body = subscription_json(ws, now)
    if sub is None:
        return {**body, "plan": None, "payment_failed_at": None, "failed_invoice_id": "", "stripe_customer_id": "", "stripe_subscription_id": ""}
    return {
        **body, "plan": sub.plan.name, "interval": sub.interval, "payment_failed_at": iso(sub.payment_failed_at), "failed_invoice_id": sub.failed_invoice_id,
        "stripe_customer_id": sub.stripe_customer_id, "stripe_subscription_id": sub.stripe_subscription_id,
    }


class CompanyBillingView(StaffView):
    """Billing facts of one company: subscription, Enterprise, contact sharing (counts), custom domain, latest payments."""

    perm = "view"

    def get(self, request, company_id):
        ws = get_company(company_id)
        now = timezone.now()
        sub = get_subscription(ws)
        latest = enterprise.latest_request(ws)
        grandfathered = enterprise_grandfathered(ws, sub, now)
        return Response({
            "subscription": subscription_panel(ws, now),
            "enterprise": {
                "features_on": enterprise_allowed(ws, now), "grandfathered": grandfathered,
                "grandfathered_until": iso(sub.ends_at) if grandfathered and sub else None,
                "latest_request": enterprise.request_json(latest, staff=True) if latest else None,
            },
            "sharing": sharing_json(ws),
            "domain": domain_json(ws),
            "payments": [payment_json(p) for p in Payment.objects.filter(workspace=ws).select_related("workspace", "plan").order_by("-paid_at")[:10]],
        })


# ---------------------------------------------------------------- editing a plan
PLAN_NAME_MAX = 80
PLAN_PRICE_MAX = 10_000_000


def _whole(value, low, high):
    return isinstance(value, int) and not isinstance(value, bool) and low <= value <= high


def _offered(out, plan):
    """The intervals the plan is sold for after the edit (the new prices, else what the plan has)."""
    month = out["price_month_minor"] if "price_month_minor" in out else plan.price_month_minor
    year = out["price_year_minor"] if "price_year_minor" in out else plan.price_year_minor
    sent = "price_month_minor" in out or "price_year_minor" in out
    if month is None and year is None and not sent:
        legacy = Plan(interval=out.get("interval", plan.interval), price_minor=out.get("price_minor", plan.price_minor),
                      monthly_price_minor=out.get("monthly_price_minor", plan.monthly_price_minor))
        return legacy.intervals() if legacy.price_minor else []
    return [i for i, v in (("month", month), ("year", year)) if v is not None]


def _keep_prices_in_step(plan, body, out, merged):
    """The older fields (price_minor, monthly_price_minor, interval) stay in step with the interval prices, so every reader of the
    old fields keeps working: editing the new prices updates them, and editing the old ones updates the new prices."""
    new_sent = any(k in body for k in ("price_month_minor", "price_year_minor"))
    old_sent = any(k in body for k in ("price_minor", "monthly_price_minor"))
    uses_new = plan.price_month_minor is not None or plan.price_year_minor is not None
    if old_sent and not new_sent and uses_new:
        if "price_minor" in out:
            target = "price_year_minor" if (out.get("interval", plan.interval) == "year" and plan.price_year_minor is not None) else "price_month_minor"
            if target == "price_month_minor" and plan.price_month_minor is None and plan.price_year_minor is not None:
                target = "price_year_minor"
            out[target] = out["price_minor"]
        if "monthly_price_minor" in out and plan.price_year_minor is not None:
            out["price_month_minor"] = out["monthly_price_minor"]
    if new_sent:
        month = out["price_month_minor"] if "price_month_minor" in out else plan.price_month_minor
        year = out["price_year_minor"] if "price_year_minor" in out else plan.price_year_minor
        if "price_minor" not in body and (year is not None or month is not None):
            out["price_minor"] = year if year is not None else month
        elif year is None and month is None and "price_minor" not in body:
            out["price_minor"] = 0  # taken off sale: no price left, the old field must not sell it either
        if "monthly_price_minor" not in body:
            out["monthly_price_minor"] = month if year is not None else None
        if "interval" not in body and (year is not None or month is not None):
            out["interval"] = "year" if year is not None else "month"


class PlanDetailView(StaffView):
    """Edit one plan: name, price, card limit, seats, the feature lines the pay screen lists, on or off and the order. The code and
    the kind never change. A price change applies to new purchases at once; subscriptions already running keep their period."""

    perm = "view"
    write_roles = roles_for("plans")

    def patch(self, request, code):
        plan = Plan.objects.filter(code=code).first()
        if plan is None:
            raise ApiError("not_found", "Not found.", 404)
        body = request.data if isinstance(request.data, dict) else {}
        errors, out = {}, {}
        if "name" in body:
            name = body["name"].strip() if isinstance(body["name"], str) else ""
            if not name or len(name) > PLAN_NAME_MAX:
                errors["name"] = ["Give the plan a name of up to 80 characters."]
            else:
                out["name"] = name
        if "name_ar" in body:
            name_ar = body["name_ar"].strip() if isinstance(body["name_ar"], str) else None
            if name_ar is None or len(name_ar) > PLAN_NAME_MAX:
                errors["name_ar"] = ["Use an Arabic name of up to 80 characters, or leave it empty."]
            else:
                out["name_ar"] = name_ar
        if "features_ar" in body:
            lines = body["features_ar"]
            if isinstance(lines, list) and len(lines) <= 20 and all(isinstance(x, str) and 0 < len(x.strip()) <= 160 for x in lines):
                out["features_ar"] = [x.strip() for x in lines]
            else:
                errors["features_ar"] = ["Use up to 20 lines of up to 160 characters, none empty."]
        for key, low, high in (("price_minor", 0, PLAN_PRICE_MAX), ("max_cards", 1, 100_000), ("min_seats", 1, 100_000), ("sort_order", 0, 1000)):
            if key in body:
                if _whole(body[key], low, high):
                    out[key] = body[key]
                else:
                    errors[key] = ["Enter a whole number in the allowed range."]
        if "monthly_price_minor" in body:
            value = body["monthly_price_minor"]
            if value is None or _whole(value, 0, PLAN_PRICE_MAX):
                out["monthly_price_minor"] = value
            else:
                errors["monthly_price_minor"] = ["Enter a whole number, or leave it empty."]
        if "interval" in body:
            if body["interval"] in ("year", "month"):
                out["interval"] = body["interval"]
            else:
                errors["interval"] = ["Choose year or month."]
        # The prices by interval: None = the plan is not sold for that interval (extra cards: not offered).
        for key in ("price_month_minor", "price_year_minor", "extra_card_month_minor", "extra_card_year_minor"):
            if key in body:
                value = body[key]
                if value is None or _whole(value, 0, PLAN_PRICE_MAX):
                    out[key] = value
                else:
                    errors[key] = ["Enter a whole number, or leave it empty."]
        if "max_seats" in body:
            value = body["max_seats"]
            if value is None or _whole(value, 1, 100_000):
                out["max_seats"] = value
            else:
                errors["max_seats"] = ["Enter a whole number, or leave it empty."]
        if "included_extras" in body:
            value = body["included_extras"]
            known = set(Extra.objects.exclude(kind="base").values_list("code", flat=True))
            if value == "all":
                out["included_extras"] = "all"
            elif isinstance(value, list) and len(set(value)) == len(value) and all(isinstance(c, str) and c in known for c in value):
                out["included_extras"] = list(value)
            else:
                errors["included_extras"] = ["Use all, or a list of extras from the catalogue, each once."]
        for key in ("per_seat", "active", "allow_extras"):
            if key in body:
                if isinstance(body[key], bool):
                    out[key] = body[key]
                else:
                    errors[key] = ["Choose yes or no."]
        if "features" in body:
            lines = body["features"]
            if isinstance(lines, list) and len(lines) <= 20 and all(isinstance(x, str) and 0 < len(x.strip()) <= 160 for x in lines):
                out["features"] = [x.strip() for x in lines]
            else:
                errors["features"] = ["Use up to 20 lines of up to 160 characters, none empty."]
        if "feature_keys" in body:
            keys = body["feature_keys"]
            if isinstance(keys, list) and all(isinstance(k, str) and k in FEATURES for k in keys) and len(set(keys)) == len(keys):
                out["feature_keys"] = [k for k in FEATURE_KEYS if k in keys]  # catalogue order, so the audit diff is stable
            else:
                errors["feature_keys"] = ["Choose from the listed features, each once."]
        merged = {k: out.get(k, getattr(plan, k)) for k in (
            "price_month_minor", "price_year_minor", "extra_card_month_minor", "extra_card_year_minor", "max_seats", "min_seats", "per_seat",
            "interval", "active", "price_minor", "monthly_price_minor",
        )}
        if not errors:
            if merged["max_seats"] is not None and merged["max_seats"] < merged["min_seats"]:
                errors["max_seats"] = ["The most seats cannot be less than the fewest seats."]
            if (merged["extra_card_month_minor"] is not None or merged["extra_card_year_minor"] is not None) and merged["per_seat"]:
                errors["extra_card_month_minor"] = ["Extra cards are for plans that are not per seat."]
        if errors:
            raise validation_error(errors)
        _keep_prices_in_step(plan, body, out, merged)
        if "interval" in out and out["interval"] not in _offered(out, plan):
            raise validation_error({"interval": ["The default period must be one the plan is sold for."]})
        if out.get("active") is True and plan.code in SOLD_PLAN_CODES and plan.code != ENTERPRISE_PLAN_CODE and not _offered(out, plan):
            raise validation_error({"active": ["Set a monthly or a yearly price before switching this plan on."]})
        if out.get("active") is False and plan.code == FREE_PLAN_CODE:
            raise validation_error({"active": ["The free plan cannot be switched off."]})
        before = {k: getattr(plan, k) for k in out}
        for key, value in out.items():
            setattr(plan, key, value)
        plan.save()
        changed = {k: {"from": before[k], "to": out[k]} for k in out if before[k] != out[k]}
        services.log(request, "plan.updated", "plan", plan.code, plan.name, {"changes": changed})
        price_keys = ("price_minor", "price_month_minor", "price_year_minor", "extra_card_month_minor", "extra_card_year_minor")
        subscribers = Subscription.objects.filter(plan=plan, status="active").count() if any(k in changed for k in price_keys) else 0
        counts = {r["plan_id"]: r["n"] for r in Subscription.objects.filter(plan=plan).values("plan_id").annotate(n=Count("id")).order_by()}
        return Response({
            **plan_json(plan), "active": plan.active, "sort_order": plan.sort_order, "companies": counts.get(plan.code, 0),
            "price_change": {"from": changed["price_minor"]["from"], "to": changed["price_minor"]["to"], "running_subscriptions": subscribers} if "price_minor" in changed else None,
            # Every price field that changed: {field: {from, to}} (month, year and extra-card prices as well).
            "price_changes": {k: changed[k] for k in price_keys if k in changed},
            "running_subscriptions": subscribers,
        })
