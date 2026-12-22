from django.urls import path

from . import views as v

urlpatterns = [
    path("partnerships", v.ProposalsView.as_view()),
    path("partnerships/<int:proposal_id>/respond", v.ProposalRespondView.as_view()),
    path("partnerships/<int:proposal_id>/withdraw", v.ProposalWithdrawView.as_view()),
]
