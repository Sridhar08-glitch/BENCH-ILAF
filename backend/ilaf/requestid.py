"""A request id on every request, and a cap on the size of public form bodies.

RequestIdMiddleware takes the caller's X-Request-ID when it looks safe (letters, digits, dashes, up to 64 characters),
otherwise makes a new one, sends it back in the X-Request-ID header and puts it into every log line written while the
request runs (the `request_id` field of the console log format). Answers with status 500 or above are logged once with
that id, so a customer who quotes the id from an error page can be found in the log. With Sentry on, the id is a tag.

PublicBodyLimitMiddleware refuses a public form body above settings.PUBLIC_BODY_MAX_BYTES with 413 before it is read.
"""
import contextvars
import logging
import re
import uuid

from django.conf import settings
from django.http import JsonResponse

from .errors import error_body

_request_id = contextvars.ContextVar("request_id", default="-")
_SAFE = re.compile(r"^[A-Za-z0-9._-]{8,64}$")
logger = logging.getLogger("ilaf.request")

# Public form endpoints: nobody signed in, nothing but small JSON.
PUBLIC_FORM_PREFIXES = ("/api/v1/public/", "/api/v1/support/contact", "/api/v1/support/chat/start", "/api/v1/auth/verify-email/")


def current_request_id():
    return _request_id.get()


class RequestIdFilter(logging.Filter):
    """Adds `record.request_id` ("-" outside a request) so the log format can print it."""

    def filter(self, record):
        record.request_id = _request_id.get()
        return True


class RequestIdMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        given = request.META.get("HTTP_X_REQUEST_ID", "")
        rid = given if _SAFE.match(given) else uuid.uuid4().hex
        request.request_id = rid
        token = _request_id.set(rid)
        try:
            try:
                import sentry_sdk

                sentry_sdk.set_tag("request_id", rid)
            except ImportError:
                pass
            response = self.get_response(request)
            if response.status_code >= 500:
                logger.error("%s %s answered %s", request.method, request.path, response.status_code)
            if not response.has_header("X-Request-ID"):
                response["X-Request-ID"] = rid
            return response
        finally:
            _request_id.reset(token)


class PublicBodyLimitMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        limit = getattr(settings, "PUBLIC_BODY_MAX_BYTES", 0)
        if limit and request.method in ("POST", "PUT", "PATCH") and request.path.startswith(PUBLIC_FORM_PREFIXES):
            try:
                size = int(request.META.get("CONTENT_LENGTH") or 0)
            except ValueError:
                size = 0
            if size > limit:
                return JsonResponse(error_body("payload_too_large", "This request is too large."), status=413)
        return self.get_response(request)
