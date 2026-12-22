from django.urls import path

from . import views as v
from . import views_live as lv

urlpatterns = [
    path("workspaces/<uuid:workspace_id>/events", v.EventsView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>", v.EventDetailView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/registrations", v.RegistrationsView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/registrations/export", v.RegistrationsExportView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/report", v.ReportView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/report/export", v.ReportExportView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/check-in", v.CheckInView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/follow-up", v.FollowUpView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/sessions", lv.SessionsView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/sessions/<uuid:session_id>", lv.SessionDetailView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/live", lv.OwnerLiveView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/polls", lv.PollsView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/polls/<uuid:poll_id>", lv.PollDetailView.as_view()),
    path("workspaces/<uuid:workspace_id>/events/<uuid:event_id>/questions/<uuid:question_id>", lv.QuestionDetailView.as_view()),
    path("public/events/unsubscribe", v.UnsubscribeView.as_view()),
    path("public/cards/<str:key>/upcoming-events", v.PublicCardEventsView.as_view()),
    path("public/workspaces/<uuid:workspace_id>/events", v.PublicWorkspaceEventsView.as_view()),
    path("public/events/<uuid:event_id>", v.PublicEventView.as_view()),
    path("public/events/<uuid:event_id>/people", v.PublicPeopleView.as_view()),
    path("public/events/<uuid:event_id>/agenda", lv.PublicAgendaView.as_view()),
    path("public/events/<uuid:event_id>/calendar.ics", lv.PublicCalendarView.as_view()),
    path("public/events/<uuid:event_id>/live", lv.PublicLiveStateView.as_view()),
    path("public/events/<uuid:event_id>/live/polls/<uuid:poll_id>/vote", lv.PublicPollVoteView.as_view()),
    path("public/events/<uuid:event_id>/live/questions", lv.PublicAskView.as_view()),
    path("public/events/<uuid:event_id>/live/questions/<uuid:question_id>/upvote", lv.PublicUpvoteView.as_view()),
    path("public/events/<uuid:event_id>/register", v.PublicRegisterView.as_view()),
]
