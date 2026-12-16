from django.urls import path

from . import staff_views as s
from . import views

urlpatterns = [
    path("company-packs", views.CompanyPacksView.as_view()),
    path("staff/company-packs", s.PacksView.as_view()),
    path("staff/company-packs/<slug:slug>", s.PackDetailView.as_view()),
    path("staff/company-packs/<slug:slug>/designs/<slug:key>", s.PackDesignView.as_view()),
    path("staff/company-packs/<slug:slug>/grants", s.PackGrantsView.as_view()),
    path("staff/company-packs/<slug:slug>/grants/<uuid:workspace_id>", s.PackGrantDetailView.as_view()),
]
