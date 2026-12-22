"""The knowledge base: every topic the assistant can answer, in English and Arabic.

A topic is a plain dict made with T():
  id        short and fixed (it is stored in the logs and sent to the web app as `topic`)
  en / ar   (title, answer, [steps])  short, plain, friendly
  kw        keywords for the matcher, English and Arabic; "+word" counts double, "~word" lowers the topic when present
  links     keys of links.LINKS            related  topic ids for the "next" quick replies
  actions   ids from links.ACTIONS         paths    web paths that lift the topic when the person is on them
  needs     what the person must have: "company", "manager" (owner or admin), "owner", "enterprise" (a string or a tuple)
  roles     roles that may use it (None = everybody)
  lock      the sentence said when the plan is the problem ({"en": ..., "ar": ...}); feature = the Enterprise feature key
  alt       what a person who cannot use it can do instead ({"en": ..., "ar": ...})
  sensitive True when a person should be offered a human (billing disputes, deletion, data requests, security)
Names of screens and buttons are the ones the web app shows (web/src/lib/i18n)."""
from .. import links as _links


def T(id, en, ar, kw_en, kw_ar, links=(), related=(), actions=(), needs=None, roles=None, feature=None, lock=None, alt=None,
      paths=(), sensitive=False, area=""):
    return {
        "id": id, "en": en, "ar": ar, "kw": {"en": list(kw_en), "ar": list(kw_ar)}, "links": tuple(links), "related": tuple(related),
        "actions": tuple(actions), "needs": needs, "roles": roles, "feature": feature, "lock": lock, "alt": alt, "paths": tuple(paths),
        "sensitive": sensitive, "area": area,
    }


def _collect():
    from . import k_account, k_billing, k_brand, k_cards, k_design, k_leads, k_people, k_new, k_problems, k_share

    from .k_extra import EXTRA

    topics = []
    for module in (k_cards, k_design, k_share, k_leads, k_people, k_brand, k_billing, k_account, k_problems, k_new):
        topics.extend(module.TOPICS)
    for topic in topics:
        more = EXTRA.get(topic["id"], {})
        topic["kw"]["en"] = topic["kw"]["en"] + list(more.get("en", []))
        topic["kw"]["ar"] = topic["kw"]["ar"] + list(more.get("ar", []))
    unknown = set(EXTRA) - {t["id"] for t in topics}
    assert not unknown, f"k_extra names unknown topics: {sorted(unknown)}"
    return topics


TOPICS = _collect()
BY_ID = {t["id"]: t for t in TOPICS}
LINK_KEYS = set(_links.LINKS)
