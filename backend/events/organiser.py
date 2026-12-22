"""Events, organiser side: the numbers and the CSV pack for one event, and the opt-in attendee directory."""
from django.utils import timezone

from ilaf.errors import ApiError
from ilaf.utils import iso
from leads.models import Lead

from . import services
from .models import EventRegistration


# ---------------------------------------------------------------- attendee directory
def directory_entries(event):
    """What the public directory shows: the name and company of the people who ticked the box, nothing else."""
    rows = event.registrations.filter(directory_opt_in=True).order_by("name", "id").values_list("name", "company")
    return [{"name": name, "company": company} for name, company in rows]


def directory_for(event, code):
    """The directory for a visitor who holds a check-in code of this event. A wrong code, a code of another event and a
    switched-off directory all answer the same 404, so nothing is learned from the answer."""
    clean = services.normalise_code(code)
    gone = ApiError("not_found", "The attendee directory is not available.", 404)
    if not event.directory_enabled or not clean:
        raise gone
    if not EventRegistration.objects.filter(event=event, checkin_code=clean).exists():
        raise gone
    return directory_entries(event)


# ---------------------------------------------------------------- organiser pack
def event_leads(event):
    """Leads the team captured at this event: source "event" with the event's name, in this workspace, without the leads that
    the public registrations made themselves."""
    own = list(event.registrations.exclude(lead__isnull=True).values_list("lead_id", flat=True))
    return (Lead.objects.filter(workspace_id=event.workspace_id, source="event", event_name__iexact=event.title[:120])
            .exclude(pk__in=own).select_related("card").order_by("created_at", "id"))


def organiser_report(event):
    rows = list(event.registrations.order_by("created_at", "id"))
    per_day = {}
    companies = {}
    for r in rows:
        day = timezone.localtime(r.created_at).date().isoformat()
        per_day[day] = per_day.get(day, 0) + 1
        name = r.company.strip()
        entry = companies.setdefault(name.lower(), {"company": name, "registered": 0, "checked_in": 0})
        entry["registered"] += 1
        entry["checked_in"] += 1 if r.checked_in_at else 0
    by_company = sorted(companies.values(), key=lambda c: (c["company"] == "", -c["registered"], c["company"].lower()))
    checked = sum(1 for r in rows if r.checked_in_at)
    return {
        "event": services.event_json(event, owner=True),
        "totals": {
            "registered": len(rows), "checked_in": checked, "no_shows": len(rows) - checked,
            "capacity": event.capacity, "capacity_left": None if event.capacity is None else max(0, event.capacity - len(rows)),
            "leads": event_leads(event).count(), "directory_opt_ins": sum(1 for r in rows if r.directory_opt_in),
        },
        "per_day": [{"date": d, "count": per_day[d]} for d in sorted(per_day)],
        "by_company": by_company,
        "no_shows": [{"id": str(r.id), "name": r.name, "email": r.email, "phone": r.phone, "company": r.company,
                      "checkin_code": r.checkin_code, "registered_at": iso(r.created_at)} for r in rows if not r.checked_in_at],
    }


def pack_csv_rows(event):
    """One file: the registrations (with check-in) and then the leads the team captured, told apart by the first column."""
    yield ["kind", "name", "email", "phone", "company", "note", "at", "checkin_code", "checked_in_at", "tag", "status", "card"]
    for row in event.registrations.order_by("created_at", "id").iterator(chunk_size=500):
        yield ["registration", row.name, row.email, row.phone, row.company, row.note, iso(row.created_at), row.checkin_code,
               iso(row.checked_in_at) or "", "", "checked_in" if row.checked_in_at else "no_show", ""]
    for lead in event_leads(event).iterator(chunk_size=500):
        yield ["lead", lead.name, lead.email, lead.phone, lead.company, lead.note, iso(lead.created_at), "", "", lead.tag, lead.status,
               lead.card.name if lead.card_id else lead.card_name]
