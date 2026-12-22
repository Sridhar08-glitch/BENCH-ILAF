"""Live polls and questions during an event. Attendees take part with their check-in code (no account).

Who may take part: anyone who REGISTERED for the event and shows a valid code (checking in at the door is not required, because the
door scan and the first poll often happen at the same time). It only works while the event is live: from 1 hour before the start
until 6 hours after the end (6 hours after the start when there is no end time). Owners manage polls and questions from the app."""
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import Count, F
from django.utils import timezone

from ilaf.errors import ApiError, validation_error
from ilaf.utils import clean_line, iso

from . import services
from .models import EventRegistration, Poll, PollVote, Question, QuestionVote
from .services import _text

LIVE_BEFORE = timedelta(hours=1)
LIVE_AFTER = timedelta(hours=6)
MAX_POLLS = 20
MAX_QUESTIONS_PER_PERSON = 3
MAX_QUESTIONS_PER_EVENT = 500
POLL_STATUSES = ("draft", "open", "closed")
QUESTION_STATUSES = ("visible", "hidden", "answered")


def live_window(event):
    return event.starts_at - LIVE_BEFORE, (event.ends_at or event.starts_at) + LIVE_AFTER


def is_live(event, now=None):
    now = now or timezone.now()
    low, high = live_window(event)
    return low <= now <= high


def registration_for(event, code):
    """The registration of this event with this code, for an attendee. A wrong code and a code of another event answer the same."""
    clean = services.normalise_code(code)
    row = EventRegistration.objects.filter(event=event, checkin_code=clean).first() if clean else None
    if row is None:
        raise ApiError("not_found", "Check your code and try again.", 404)
    return row


def require_live(event):
    if not is_live(event):
        raise ApiError("event_not_live", "This event is not live right now.", 403)


# ---------------------------------------------------------------- polls
def poll_counts(poll):
    counts = [0] * len(poll.options)
    for option, n in poll.votes.values_list("option").annotate(n=Count("id")):
        if 0 <= option < len(counts):
            counts[option] = n
    return counts


def poll_json(poll, *, registration=None, owner=False):
    """For the owner: always the results. For an attendee: the results once they voted or the poll is closed."""
    voted = None
    if registration is not None:
        voted = poll.votes.filter(registration=registration).values_list("option", flat=True).first()
    data = {"id": str(poll.id), "question": poll.question, "options": list(poll.options), "status": poll.status,
            "created_at": iso(poll.created_at)}
    if owner or voted is not None or poll.status == Poll.CLOSED:
        counts = poll_counts(poll)
        data["counts"], data["total"] = counts, sum(counts)
    if not owner:
        data["my_vote"] = voted
    return data


def clean_poll(data, current=None):
    errors, out = {}, {}
    partial = current is not None
    if "question" in data or not partial:
        out["question"] = _text(data, "question", 200, errors)
        if not out["question"] and "question" not in errors:
            errors["question"] = ["Enter the question."]
    if "options" in data or not partial:
        raw = data.get("options")
        if not isinstance(raw, list) or not all(isinstance(o, str) for o in raw):
            errors["options"] = ["Give 2 to 8 different answers."]
        else:
            options = []
            for item in raw:
                try:
                    text = clean_line(item, 80)
                except Exception:
                    errors["options"] = ["Each answer can have at most 80 characters."]
                    break
                if text:
                    options.append(text)
            if "options" not in errors:
                if not 2 <= len(options) <= 8 or len({o.lower() for o in options}) != len(options):
                    errors["options"] = ["Give 2 to 8 different answers."]
                out["options"] = options
        if current is not None and current.status != Poll.DRAFT and "options" not in errors and out.get("options") != list(current.options):
            errors["options"] = ["Answers can only be changed while the poll is a draft."]
    if "status" in data:
        if data["status"] not in POLL_STATUSES:
            errors["status"] = ["Choose draft, open or closed."]
        else:
            out["status"] = data["status"]
    if errors:
        raise validation_error(errors)
    return out


def check_poll_limit(event):
    if event.polls.count() >= MAX_POLLS:
        raise ApiError("plan_limit", "An event can have at most 20 polls.", 403, data={"limit": MAX_POLLS})


def vote(poll, registration, option):
    if poll.status != Poll.OPEN:
        raise validation_error({"poll": ["This poll is not open."]})
    if isinstance(option, bool) or not isinstance(option, int) or not 0 <= option < len(poll.options):
        raise validation_error({"option": ["Choose one of the answers."]})
    try:
        with transaction.atomic():
            PollVote.objects.create(poll=poll, registration=registration, option=option)
    except IntegrityError:
        raise validation_error({"option": ["You already voted in this poll."]})


# ---------------------------------------------------------------- questions
def question_json(row, *, registration=None, owner=False):
    data = {"id": str(row.id), "text": row.text, "status": row.status, "upvotes": row.upvotes, "created_at": iso(row.created_at)}
    if owner:
        data["asker"] = row.registration.name
    else:
        data["mine"] = registration is not None and row.registration_id == registration.pk
        data["voted"] = registration is not None and row.votes.filter(registration=registration).exists()
    return data


def visible_questions(event):
    return event.questions.exclude(status=Question.HIDDEN).order_by("-upvotes", "created_at", "id")


def ask(event, registration, text):
    errors = {}
    clean = _text({"text": text}, "text", 300, errors)
    if not clean and "text" not in errors:
        errors["text"] = ["Write your question."]
    if errors:
        raise validation_error(errors)
    with transaction.atomic():
        # Lock the registration row so two quick posts cannot get round the limit.
        EventRegistration.objects.select_for_update().get(pk=registration.pk)
        if Question.objects.filter(event=event, registration=registration).count() >= MAX_QUESTIONS_PER_PERSON:
            raise validation_error({"text": ["You can ask up to 3 questions."]})
        if Question.objects.filter(event=event).count() >= MAX_QUESTIONS_PER_EVENT:
            raise validation_error({"text": ["The question box is full."]})
        return Question.objects.create(event=event, registration=registration, text=clean)


def upvote(question, registration):
    """One upvote per person and question, not on your own question and not on a hidden one. Repeating it changes nothing."""
    if question.status == Question.HIDDEN:
        raise ApiError("not_found", "Question not found.", 404)
    if question.registration_id == registration.pk:
        raise validation_error({"question": ["You cannot upvote your own question."]})
    try:
        with transaction.atomic():
            QuestionVote.objects.create(question=question, registration=registration)
            Question.objects.filter(pk=question.pk).update(upvotes=F("upvotes") + 1)
    except IntegrityError:
        pass
    question.refresh_from_db()
    return question


def clean_question_patch(data):
    if data.get("status") not in QUESTION_STATUSES:
        raise validation_error({"status": ["Choose visible, hidden or answered."]})
    return data["status"]
