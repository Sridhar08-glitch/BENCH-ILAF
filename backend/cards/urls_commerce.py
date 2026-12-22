from django.urls import path

from . import views_commerce as views

urlpatterns = [
    path("cards/<uuid:card_id>/products", views.ProductsView.as_view()),
    path("cards/<uuid:card_id>/products/<uuid:product_id>", views.ProductDetailView.as_view()),
    path("cards/<uuid:card_id>/products/<uuid:product_id>/file", views.ProductFileView.as_view()),
    path("cards/<uuid:card_id>/products/<uuid:product_id>/image", views.ProductImageView.as_view()),
    path("cards/<uuid:card_id>/products/<uuid:product_id>/images", views.ProductImagesView.as_view()),
    path("cards/<uuid:card_id>/products/<uuid:product_id>/images/reorder", views.ProductImagesReorderView.as_view()),
    path("cards/<uuid:card_id>/products/<uuid:product_id>/images/<uuid:image_id>", views.ProductImageDetailView.as_view()),
    path("cards/<uuid:card_id>/store-settings", views.StoreSettingsView.as_view()),
    path("cards/<uuid:card_id>/tables", views.TablesView.as_view()),
    path("cards/<uuid:card_id>/tables/<uuid:table_id>", views.TableDetailView.as_view()),
    path("cards/<uuid:card_id>/table-requests", views.TableRequestsView.as_view()),
    path("cards/<uuid:card_id>/table-requests/<uuid:request_id>", views.TableRequestDetailView.as_view()),
    path("cards/<uuid:card_id>/kitchen", views.KitchenView.as_view()),
    path("cards/<uuid:card_id>/discount-codes", views.DiscountCodesView.as_view()),
    path("cards/<uuid:card_id>/discount-codes/<uuid:code_id>", views.DiscountCodeDetailView.as_view()),
    path("cards/<uuid:card_id>/booking-settings", views.BookingSettingsView.as_view()),
]
