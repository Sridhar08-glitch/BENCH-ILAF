from django.urls import path

from wallet import public_views as wallet_public

from . import views, views_demo, views_embed

urlpatterns = [
    path("public/cards/<str:key>", views.PublicCardView.as_view()),
    path("public/cards/<str:key>/events", views.PublicEventView.as_view()),
    path("public/cards/<str:key>/leads", views.PublicLeadView.as_view()),
    path("public/cards/<str:key>/vcard", views.PublicVcardView.as_view()),
    path("public/cards/<str:key>/wallet/apple.pkpass", wallet_public.AppleWalletView.as_view()),
    path("public/cards/<str:key>/wallet/google", wallet_public.GoogleWalletPublicView.as_view()),
    path("public/cards/<str:key>/qr.svg", views.PublicQrView.as_view()),
    path("public/cards/<str:key>/qr.png", views.PublicQrPngView.as_view()),
    path("public/cards/<str:key>/meeting-requests", views.PublicMeetingRequestView.as_view()),
    path("public/demo-kits", views_demo.PublicDemoKitsView.as_view()),
    path("public/embed.js", views_embed.EmbedScriptView.as_view()),
    path("public/embed/<str:key>/badge", views_embed.EmbedBadgeView.as_view()),
    path("public/embed/<str:key>/qr.png", views_embed.EmbedQrView.as_view()),
    path("public/embed/<str:key>/qr.svg", views_embed.EmbedQrSvgView.as_view()),
    path("public/embed/<str:key>/vcard", views_embed.EmbedVcardView.as_view()),
]
