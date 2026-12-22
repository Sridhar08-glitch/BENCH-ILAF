from django.http import Http404
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from ilaf.throttles import DirectoryThrottle

from . import public_directory


class PublicDirectoryView(APIView):
    """GET public/directory?q=&industry=&city=&country=&page= : opt-in cards only, 404 while staff keep the switch off."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [DirectoryThrottle]

    def get(self, request):
        from staff.flags import flag_enabled

        if not flag_enabled("public_directory"):
            raise Http404
        response = Response(public_directory.directory(request, request.query_params))
        response["Cache-Control"] = "public, max-age=300"
        return response
