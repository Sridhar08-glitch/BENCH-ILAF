"""The help assistant API: ask a question, rate an answer, and the staff statistics."""
from django.http import Http404
from rest_framework.response import Response

from ilaf.errors import validation_error
from ilaf.i18n import normalise_language, request_language
from ilaf.throttles import SupportBotDayThrottle, SupportBotThrottle
from operations.audit import ip_hash
from support import services
from support.models import BotLog
from support.staff_views import SupportView
from support.views import OptionalAuthView

from . import service, viewer as viewer_module


def _signed_in(request):
    user = getattr(request, "user", None)
    return user is not None and getattr(user, "is_authenticated", False)


class BotAskView(OptionalAuthView):
    """POST support/bot/ask: signed-in people get role and plan awareness, visitors get general answers."""

    throttle_classes = [SupportBotThrottle, SupportBotDayThrottle]

    def post(self, request):
        data = request.data if hasattr(request.data, "get") else {}
        topic = str(data.get("topic") or "")[:60]
        raw = data.get("text")
        text = "" if topic and raw in (None, "") else services.clean_text(raw, "text", service.MAX_TEXT)
        lang = normalise_language(data.get("language")) or request_language(request)
        lang = "ar" if lang == "ar" else "en"
        path = str(data.get("path") or "")[:200].split("?", 1)[0]
        user = request.user if _signed_in(request) else None
        who = viewer_module.viewer_for(request, data.get("workspace_id"))
        session = ip_hash(request)
        miss_key = f"bot-miss:{'u%s' % user.pk if user is not None else session}"
        answer = service.respond(text, lang, who, path=path, topic_id=topic, miss_key=miss_key)
        row = service.log_row(answer, text, lang, who, user, session)
        return Response({"id": row.pk, **answer})


class BotFeedbackView(OptionalAuthView):
    """POST support/bot/<id>/feedback: only the person who asked (or, for a visitor, the same address) may rate an answer."""

    throttle_classes = [SupportBotThrottle, SupportBotDayThrottle]

    def post(self, request, bot_id):
        helpful = request.data.get("helpful") if hasattr(request.data, "get") else None
        if not isinstance(helpful, bool):
            raise validation_error({"helpful": ["This field is required."]})
        row = BotLog.objects.filter(pk=bot_id).first()
        if row is None:
            raise Http404
        if row.user_id is not None:
            if not _signed_in(request) or row.user_id != request.user.pk:
                raise Http404
        elif _signed_in(request) or not row.session_hash or row.session_hash != ip_hash(request):
            raise Http404
        if row.helpful != helpful:
            row.helpful = helpful
            row.save(update_fields=["helpful"])
        return Response(status=204)


class BotStatsView(SupportView):
    """GET staff/support/bot?days=30: what people asked, what helped and what nobody could answer."""

    def get(self, request):
        try:
            days = max(1, min(365, int(request.query_params.get("days", 30))))
        except ValueError:
            days = 30
        return Response(service.stats(days))
