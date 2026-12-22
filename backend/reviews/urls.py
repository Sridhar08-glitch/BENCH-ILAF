from django.urls import path

from . import views

urlpatterns = [
    path("public/orders/<str:number>/review", views.PublicReviewView.as_view()),
    path("public/cards/<str:key>/reviews", views.PublicReviewsView.as_view()),
    path("workspaces/<uuid:workspace_id>/reviews", views.ReviewsView.as_view()),
    path("workspaces/<uuid:workspace_id>/reviews/<uuid:review_id>", views.ReviewDetailView.as_view()),
]
