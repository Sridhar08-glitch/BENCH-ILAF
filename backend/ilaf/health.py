"""Liveness and database check for load balancers, deploy scripts and the monitoring cron job."""
from django.db import connection
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET


@never_cache
@require_GET
def health(request):
    """200 with {"status": "ok"} when the database answers, 503 otherwise. Reveals no settings or secrets."""
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    except Exception:
        return JsonResponse({"status": "error", "database": "down"}, status=503)
    return JsonResponse({"status": "ok", "database": "ok"})


# ---------------------------------------------------------------- /api/v1/health and /api/v1/health/deep
# Plain Django views (no DRF), so no throttle applies: the monitor may call them every minute. Nothing here reveals settings.
import hmac
import os
import tempfile

from django.conf import settings
from django.core.cache import cache
from django.http import Http404
from django.utils import timezone


def _database_ok():
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
        return True
    except Exception:
        return False


def _body(extra=None):
    out = {"time": timezone.now().isoformat()}
    version = getattr(settings, "APP_VERSION", "")
    if version:
        out["version"] = version[:40]
    out.update(extra or {})
    return out


@never_cache
@require_GET
def api_health(request):
    """Public. 200 {"status": "ok", "db": "ok"} or 503 {"status": "error", "db": "fail"}. One cheap query."""
    ok = _database_ok()
    return JsonResponse(_body({"status": "ok" if ok else "error", "db": "ok" if ok else "fail"}), status=200 if ok else 503)


def _check_cache():
    try:
        cache.set("health:probe", "1", 30)
        return cache.get("health:probe") == "1"
    except Exception:
        return False


def _check_storage():
    """Write and remove a tiny file in the pictures folder (created if it is missing)."""
    try:
        folder = str(settings.MEDIA_ROOT)
        os.makedirs(folder, exist_ok=True)
        handle, path = tempfile.mkstemp(prefix=".health-", dir=folder)
        try:
            os.write(handle, b"ok")
        finally:
            os.close(handle)
            os.unlink(path)
        return True
    except Exception:
        return False


def _webhook_queue():
    try:
        from leads.models import WebhookDelivery

        pending = WebhookDelivery.objects.filter(status="pending")
        oldest = pending.order_by("created_at").values_list("created_at", flat=True).first()
        return {"pending": pending.count(), "failed": WebhookDelivery.objects.filter(status="failed").count(),
                "oldest_minutes": int((timezone.now() - oldest).total_seconds() // 60) if oldest else 0}
    except Exception:
        return None


def _jobs():
    """Counts of periodic jobs by state, from the markers run_job.sh leaves. Nothing is claimed when there are no markers."""
    try:
        from staff import ops_services

        rows = ops_services.job_states()
        out = {"ok": 0, "late": 0, "failed": 0, "unknown": 0}
        late = []
        for row in rows:
            out[row["state"]] = out.get(row["state"], 0) + 1
            if row["state"] in ("late", "failed"):
                late.append(row["name"])
        out["problems"] = late[:20]
        return out
    except Exception:
        return None


@never_cache
@require_GET
def api_health_deep(request):
    """Needs the header X-Health-Token (settings.HEALTH_TOKEN). Without a configured token the URL does not exist (404).
    503 when the database, the cache or the file folder fails; "degraded" (still 200) when the webhook queue is long or a job is late."""
    expected = getattr(settings, "HEALTH_TOKEN", "")
    given = request.META.get("HTTP_X_HEALTH_TOKEN", "")
    if not expected:
        raise Http404
    if not hmac.compare_digest(expected.encode(), given.encode()):
        return JsonResponse({"status": "forbidden"}, status=403)
    checks = {"db": _database_ok(), "cache": _check_cache(), "storage": _check_storage()}
    queue = _webhook_queue() if checks["db"] else None
    jobs = _jobs() if checks["db"] else None
    failed = [name for name, ok in checks.items() if not ok]
    degraded = bool(queue and queue["pending"] > settings.HEALTH_WEBHOOK_QUEUE_WARN) or bool(jobs and (jobs["late"] or jobs["failed"]))
    status = "error" if failed else "degraded" if degraded else "ok"
    body = _body({"status": status, "checks": {k: "ok" if v else "fail" for k, v in checks.items()}, "webhook_queue": queue, "jobs": jobs})
    return JsonResponse(body, status=503 if failed else 200)
