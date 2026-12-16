"""The sample content the public /demo page draws its preview cards from (no account needed).

It is the same sample content as the starter kits (`cards/starter`), but only for the Brand page styles the demo offers, only the parts a
preview needs (words, buttons and the two sample pictures), and read-only. The sample pictures are already public (`public/starter/<token>.jpg`)."""
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from cards.starter import kits
from ilaf.throttles import PublicReadThrottle

DEMO_TOPS = range(338, 448)
MAX_KITS = 24


class PublicDemoKitsView(APIView):
    """GET public/demo-kits?tops=338,340,... -> {kits: [{top, name, title, company, address, bio, cover_url, photo_url, links}]}.
    Unknown or out-of-range numbers are left out, repeats are ignored, and at most 24 are answered."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [PublicReadThrottle]

    def get(self, request):
        wanted = []
        for part in str(request.query_params.get("tops", ""))[:300].split(","):
            part = part.strip()
            if part.isdigit() and int(part) in DEMO_TOPS and int(part) not in wanted:
                wanted.append(int(part))
        out = []
        for top in wanted[:MAX_KITS]:
            kit = kits.get_kit(top)
            if kit is None:
                continue
            d = kits.detail_json(kit, request)
            out.append({k: d[k] for k in ("top", "name", "title", "company", "address", "bio", "cover_url", "photo_url", "links")})
        response = Response({"kits": out})
        response["Cache-Control"] = "public, max-age=300"
        return response
