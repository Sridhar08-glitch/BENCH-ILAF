from django.urls import path

from . import staff_views as s
from . import views as v
from . import views_public as pub

urlpatterns = [
    path("cards/<uuid:card_id>/listing", v.CardListingView.as_view()),
    path("public/directory", pub.PublicDirectoryView.as_view()),
    path("discover", v.DiscoverView.as_view()),
    path("network/trending-home", v.TrendingHomeView.as_view()),
    path("network/suggestions", v.SuggestionsView.as_view()),
    path("network/ask", v.AskView.as_view()),
    path("network/intro-draft", v.IntroDraftView.as_view()),
    path("network/connections", v.ConnectionsView.as_view()),
    path("network/connections/<int:connection_id>", v.ConnectionDetailView.as_view()),
    path("network/connections/<int:connection_id>/accept", v.AcceptView.as_view()),
    path("network/connections/<int:connection_id>/decline", v.DeclineView.as_view()),
    path("network/connections/<int:connection_id>/cancel", v.CancelView.as_view()),
    path("network/blocks", v.BlocksView.as_view()),
    path("network/blocks/<uuid:user_id>", v.BlockDetailView.as_view()),
    path("network/reports", v.ReportsView.as_view()),
    path("network/settings", v.SettingsView.as_view()),
    path("network/conversations", v.ConversationsView.as_view()),
    path("network/conversations/<int:conversation_id>/messages", v.MessagesView.as_view()),
    path("network/conversations/<int:conversation_id>/read", v.ReadView.as_view()),
    path("network/conversations/<int:conversation_id>/typing", v.TypingView.as_view()),
    path("network/messages/<int:message_id>", v.MessageDetailView.as_view()),
    path("network/events", v.EventsView.as_view()),
    path("notifications/inbox", v.InboxView.as_view()),
    path("notifications/inbox/read", v.InboxReadView.as_view()),
    path("staff/network/reports", s.ReportsView.as_view()),
    path("staff/network/reports/<int:report_id>/dismiss", s.DismissView.as_view()),
    path("staff/network/reports/<int:report_id>/action", s.ActionView.as_view()),
    path("staff/network/listings", s.ListingsView.as_view()),
    path("staff/network/listings/<uuid:card_id>", s.ListingDetailView.as_view()),
    path("staff/network/users/<uuid:user_id>/ban", s.BanView.as_view()),
    path("staff/network/users/<uuid:user_id>/unban", s.UnbanView.as_view()),
    path("staff/network/stats", s.StatsView.as_view()),
]
