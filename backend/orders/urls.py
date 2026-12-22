from django.urls import path

from workspaces import views_commerce as views

from . import customers, views_automation as auto, views_digital as digital

urlpatterns = [
    path("workspaces/<uuid:workspace_id>/commerce-access", views.CommerceAccessView.as_view()),
    path("workspaces/<uuid:workspace_id>/orders", views.OrdersView.as_view()),
    path("workspaces/<uuid:workspace_id>/orders/report", views.OrdersReportView.as_view()),
    path("workspaces/<uuid:workspace_id>/orders/export", views.OrdersExportView.as_view()),
    path("workspaces/<uuid:workspace_id>/orders/<uuid:order_id>", views.OrderDetailView.as_view()),
    path("workspaces/<uuid:workspace_id>/customers", customers.CustomersView.as_view()),
    path("workspaces/<uuid:workspace_id>/customers/export", customers.CustomersExportView.as_view()),
    path("workspaces/<uuid:workspace_id>/customers/<str:phone_key>", customers.CustomerDetailView.as_view()),
    path("workspaces/<uuid:workspace_id>/customers/<str:phone_key>/labels", customers.CustomerLabelsView.as_view()),
    path("workspaces/<uuid:workspace_id>/customers/<str:phone_key>/loyalty-adjust", customers.CustomerLoyaltyAdjustView.as_view()),
    path("workspaces/<uuid:workspace_id>/quick-replies", auto.QuickRepliesView.as_view()),
    path("workspaces/<uuid:workspace_id>/quick-replies/<uuid:reply_id>", auto.QuickReplyDetailView.as_view()),
    path("workspaces/<uuid:workspace_id>/broadcasts", auto.BroadcastsView.as_view()),
    path("cards/<uuid:card_id>/shop-automation", auto.ShopAutomationView.as_view()),
    path("public/cards/<str:key>/loyalty-check", auto.PublicLoyaltyCheckView.as_view()),
    path("public/cards/<str:key>/basket-reminder", auto.PublicBasketSaveView.as_view()),
    path("public/cards/<str:key>/basket", auto.PublicBasketRestoreView.as_view()),
    path("public/shop/unsubscribe", auto.ShopUnsubscribeView.as_view()),
    path("cards/<uuid:card_id>/member-posts", digital.MemberPostsView.as_view()),
    path("cards/<uuid:card_id>/member-posts/<uuid:post_id>", digital.MemberPostDetailView.as_view()),
    path("cards/<uuid:card_id>/member-posts/<uuid:post_id>/file", digital.MemberPostFileView.as_view()),
    path("cards/<uuid:card_id>/memberships", digital.MembershipsView.as_view()),
    path("cards/<uuid:card_id>/memberships/export", digital.MembershipsExportView.as_view()),
    path("cards/<uuid:card_id>/memberships/<uuid:member_id>", digital.MembershipDetailView.as_view()),
    path("workspaces/<uuid:workspace_id>/orders/<uuid:order_id>/downloads/<uuid:grant_id>/resend", digital.OrderGrantActionView.as_view(), {"action": "resend"}),
    path("workspaces/<uuid:workspace_id>/orders/<uuid:order_id>/downloads/<uuid:grant_id>/revoke", digital.OrderGrantActionView.as_view(), {"action": "revoke"}),
    path("public/downloads/<str:token>", digital.PublicDownloadView.as_view()),
    path("public/downloads/<str:token>/info", digital.PublicDownloadInfoView.as_view()),
    path("public/orders/<str:number>/downloads/<uuid:grant_id>", digital.PublicOrderDownloadView.as_view()),
    path("public/members/<str:key>", digital.PublicMemberAreaView.as_view()),
    path("public/members/<str:key>/posts/<uuid:post_id>/file", digital.PublicMemberFileView.as_view()),
    path("workspaces/<uuid:workspace_id>/bookings", views.BookingsView.as_view()),
    path("workspaces/<uuid:workspace_id>/bookings/<uuid:booking_id>", views.BookingDetailView.as_view()),
]
