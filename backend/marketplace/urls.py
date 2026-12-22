from django.urls import path

from . import staff_views as s
from . import views as v

urlpatterns = [
    path("public/marketplace", v.PublicMarketplaceView.as_view()),
    path("workspaces/<uuid:workspace_id>/cards/<uuid:card_id>/marketplace", v.OwnerMarketplaceView.as_view()),
    path("staff/marketplace/listings", s.ListingsView.as_view()),
    path("staff/marketplace/listings/<uuid:card_id>/hide", s.HideView.as_view()),
    path("staff/marketplace/listings/<uuid:card_id>/unhide", s.UnhideView.as_view()),
    path("staff/marketplace/listings/<uuid:card_id>/feature", s.FeatureView.as_view()),
    path("staff/marketplace/listings/<uuid:card_id>/unfeature", s.UnfeatureView.as_view()),
]
