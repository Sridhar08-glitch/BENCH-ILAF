from django.urls import path

from . import views
from .starter import views as starter

urlpatterns = [
    # Starter kits: the sample content of a page style (list, preview, the public sample photos, apply to a card).
    # The contract writes them with a trailing slash and the rest of the API without one: both work.
    path("starter", starter.StarterListView.as_view()),
    path("starter/", starter.StarterListView.as_view()),
    path("starter/business", starter.StarterBusinessListView.as_view()),
    path("starter/business/", starter.StarterBusinessListView.as_view()),
    path("starter/business/<slug:key>", starter.StarterBusinessDetailView.as_view()),
    path("starter/business/<slug:key>/", starter.StarterBusinessDetailView.as_view()),
    path("starter/<int:top>", starter.StarterDetailView.as_view()),
    path("starter/<int:top>/", starter.StarterDetailView.as_view()),
    path("public/starter/<slug:token>.jpg", starter.StarterAssetView.as_view()),
    path("cards/<uuid:card_id>/starter", starter.CardStarterView.as_view()),
    path("cards/<uuid:card_id>/starter/", starter.CardStarterView.as_view()),
    path("workspaces/<uuid:workspace_id>/cards", views.WorkspaceCardsView.as_view()),
    path("workspaces/<uuid:workspace_id>/cards/reorder", views.ReorderCardsView.as_view()),
    path("workspaces/<uuid:workspace_id>/company-card", views.CompanyCardView.as_view()),
    path("cards/lookup", views.CardLookupView.as_view()),
    path("cards/<uuid:card_id>/make-default", views.MakeDefaultView.as_view()),
    path("cards/<uuid:card_id>", views.CardDetailView.as_view()),
    path("cards/<uuid:card_id>/photo", views.CardPhotoView.as_view()),
    path("cards/<uuid:card_id>/cover", views.CardCoverView.as_view()),
    path("cards/<uuid:card_id>/icon", views.CardIconView.as_view()),
    path("cards/<uuid:card_id>/file", views.CardFileView.as_view()),
    path("cards/<uuid:card_id>/publish", views.PublishView.as_view()),
    path("cards/<uuid:card_id>/unpublish", views.UnpublishView.as_view()),
    path("cards/<uuid:card_id>/suspend", views.SuspendView.as_view()),
    path("cards/<uuid:card_id>/restore", views.RestoreView.as_view()),
    path("cards/<uuid:card_id>/duplicate", views.DuplicateView.as_view()),
    path("cards/<uuid:card_id>/video", views.CardVideoView.as_view()),
    path("cards/<uuid:card_id>/video-poster", views.CardVideoPosterView.as_view()),
    path("cards/<uuid:card_id>/sections", views.CardSectionsView.as_view()),
    path("cards/<uuid:card_id>/sections/reorder", views.ReorderSectionsView.as_view()),
    path("cards/<uuid:card_id>/sections/<uuid:section_id>", views.CardSectionDetailView.as_view()),
    path("cards/<uuid:card_id>/gallery", views.CardGalleryView.as_view()),
    path("cards/<uuid:card_id>/gallery/reorder", views.ReorderGalleryView.as_view()),
    path("cards/<uuid:card_id>/gallery/<uuid:image_id>", views.CardGalleryImageView.as_view()),
    path("slugs/check", views.SlugCheckView.as_view()),
    path("tools/resolve-link", views.ResolveLinkView.as_view()),
]
