from django.urls import path

from . import views, views_addons as av, views_purchases as pv

urlpatterns = [
    path("plans", views.PlansView.as_view()),
    path("workspaces/<uuid:workspace_id>/checkout", views.CheckoutView.as_view()),
    path("workspaces/<uuid:workspace_id>/subscription", views.SubscriptionView.as_view()),
    path("workspaces/<uuid:workspace_id>/subscription/renewal", views.SubscriptionRenewalView.as_view()),
    path("workspaces/<uuid:workspace_id>/invoices", views.InvoicesView.as_view()),
    path("workspaces/<uuid:workspace_id>/invoices/<uuid:payment_id>/document", views.InvoiceDocumentView.as_view()),
    path("workspaces/<uuid:workspace_id>/billing-profile", views.BillingProfileView.as_view()),
    path("workspaces/<uuid:workspace_id>/billing-portal", views.BillingPortalView.as_view()),
    path("workspaces/<uuid:workspace_id>/enterprise-request", views.EnterpriseRequestView.as_view()),
    path("workspaces/<uuid:workspace_id>/enterprise-request/accept", views.EnterpriseAcceptView.as_view()),
    path("workspaces/<uuid:workspace_id>/billing/options", av.OptionsView.as_view()),
    path("workspaces/<uuid:workspace_id>/billing/extra-cards", av.ExtraCardsView.as_view()),
    path("workspaces/<uuid:workspace_id>/billing/extras", av.CardExtrasView.as_view()),
    path("workspaces/<uuid:workspace_id>/billing/extras/<uuid:extra_id>", av.CardExtraDetailView.as_view()),
    path("extras", pv.ExtrasView.as_view()),
    path("workspaces/<uuid:workspace_id>/card-purchases", pv.CardPurchasesView.as_view()),
    path("workspaces/<uuid:workspace_id>/card-purchases/quote", pv.QuoteView.as_view()),
    path("workspaces/<uuid:workspace_id>/entitlements", pv.WorkspaceEntitlementsView.as_view()),
    path("cards/<uuid:card_id>/purchase", pv.CardPurchaseView.as_view()),
    path("cards/<uuid:card_id>/purchase/renew", pv.CardRenewView.as_view()),
    path("cards/<uuid:card_id>/extras", pv.CardExtrasView.as_view()),
    path("cards/<uuid:card_id>/extras/<slug:code>", pv.CardExtraDetailView.as_view()),
    path("cards/<uuid:card_id>/entitlements", pv.CardEntitlementsView.as_view()),
    path("stripe/webhook", views.StripeWebhookView.as_view()),
]
