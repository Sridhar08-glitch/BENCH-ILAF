"""Demo data for running the redesigned app on localhost (UNTRACKED developer script, safe to run again).

    cd backend
    .venv\\Scripts\\python.exe manage.py shell -c "exec(open('dev_seed_demo.py', encoding='utf-8').read())"

Adds only @bench.demo accounts and what hangs off them (workspaces, members, cards, contacts, orders, bookings, events, a staff admin).
Nothing that exists is changed or deleted. Password of every demo account: Demo1234!
"""
import random
from datetime import timedelta

from django.utils import timezone

from accounts.models import User
from analytics.models import Event
from billing.models import CardPurchase, Plan, Subscription
from cards.models import Card, CardItem, CardSection
from cards.models_commerce import Booking, BookingSettings, Product
from cards.services import new_card
from leads.models import Lead
from operations.models import Department
from orders.models import Order, new_number
from workspaces.models import Member, Workspace

PASSWORD = "Demo1234!"
NOW = timezone.now()
YEAR = timedelta(days=365)
rng = random.Random(20261215)
out = []


def user(email, name):
    u = User.objects.filter(email__iexact=email).first()
    if u is None:
        u = User.objects.create_user(email, PASSWORD, full_name=name)
    else:
        u.full_name = u.full_name or name
        u.set_password(PASSWORD)
        u.save()
    return u


def workspace(name, kind, owner, country=None, brand=None):
    ws = Workspace.objects.filter(name=name, kind=kind, created_by=owner).first()
    if ws is None:
        ws = Workspace.objects.create(name=name, kind=kind, country=country, created_by=owner)
    if brand:
        ws.brand = {**(ws.brand or {}), **brand}
        ws.save(update_fields=["brand"])
    return ws


def member(ws, u, role, title="", dept=None, email=None):
    m, _ = Member.objects.get_or_create(
        workspace=ws, email=(u.email if u else email),
        defaults={"user": u, "role": role, "status": "active" if u else "invited", "full_name": u.full_name if u else "", "title": title, "joined_at": NOW if u else None},
    )
    changed = False
    if dept is not None and m.department_id != dept.id:
        m.department = dept
        changed = True
    if changed:
        m.save()
    return m


def subscription(ws, plan_code, seats=1):
    plan = Plan.objects.get(code=plan_code)
    Subscription.objects.update_or_create(
        workspace=ws,
        defaults={"plan": plan, "status": "active", "seats_total": seats, "starts_at": NOW - timedelta(days=5), "ends_at": NOW + YEAR},
    )


def card(ws, owner, mem, name, title, slug, items, published=True, purchased=False, bio=""):
    c = Card.objects.filter(slug=slug).first()
    if c is None:
        c = new_card(ws, owner, mem, name=name, title=title, bio=bio, address="Doha, Qatar")
        c.slug = slug
        c.status = "published" if published else "draft"
        c.save()
        for i, (kind, value) in enumerate(items):
            CardItem.objects.create(card=c, kind=kind, value=value, order=i)
    if purchased and not hasattr(c, "purchase"):
        CardPurchase.objects.create(
            workspace=ws, card=c, card_name=c.name, status="active", price_minor=4900, currency="QAR", interval="year",
            started_at=NOW - timedelta(days=10), paid_until=NOW + YEAR,
        )
    return c


def events(cards, per_card=120):
    if Event.objects.filter(card__in=cards).exists():
        return
    countries = ["QA", "QA", "QA", "AE", "AE", "SA", "GB", "US", "IN", "KW", "OM", "EG", "DE", "FR"]
    for c in cards:
        for day in range(30):
            ts = NOW - timedelta(days=day, hours=rng.randint(0, 20))
            n = max(1, int(per_card / 30 * (1 + (30 - day) / 60) * rng.uniform(0.4, 1.6)))
            rows = []
            for _ in range(n):
                t = rng.choices(["view", "tap", "save", "link_click"], [60, 14, 8, 18])[0]
                rows.append(Event(card=c, type=t, source=rng.choice(["link", "qr", "nfc"]), kind=rng.choice(["Mobile", "WhatsApp", "Email", "Website", "LinkedIn", "Instagram"]) if t == "link_click" else "",
                                  country=rng.choice(countries), device=rng.choice(["ios", "android", "desktop"]), visitor_hash=f"{rng.getrandbits(64):016x}"))
            made = Event.objects.bulk_create(rows)
            Event.objects.filter(id__in=[e.id for e in made if e.id]).update(created_at=ts)


def leads(ws, cards, n=14):
    if Lead.objects.filter(workspace=ws).exists():
        return
    names = [("Hessa Al-Thani", "Qatar Foods"), ("Daniel Reyes", "Northwind Studio"), ("Aisha Karim", "Karim Interiors"), ("Omar Al-Fayed", "Gulf Capital"),
             ("Mei Lin", "Harbour Foods"), ("Yusuf Rahman", "Rahman Group"), ("Layla Haddad", "Haddad & Co"), ("Tariq Mansour", "Mansour Logistics"),
             ("Sofia Lindqvist", "Nordic Design"), ("Ravi Menon", "Menon Tech"), ("Nadia Costa", "Costa Hotels"), ("Ben Okafor", "Okafor Media"),
             ("Dina Saleh", "Saleh Trading"), ("Karim Nasser", "Nasser Estates")]
    for i, (nm, co) in enumerate(names[:n]):
        c = rng.choice(cards)
        l = Lead.objects.create(
            workspace=ws, card=c, card_name=c.name, name=nm, company=co, email=nm.split()[0].lower() + "@example.com", phone=f"+974 55{rng.randint(100000, 999999)}",
            source=rng.choice(["link", "qr", "nfc", "event", "scan"]), status=rng.choice(["new", "new", "contacted", "qualified", "won", "lost"]),
        )
        Lead.objects.filter(id=l.id).update(created_at=NOW - timedelta(days=rng.randint(0, 28), hours=rng.randint(0, 20)))


def shop(ws, c):
    if Order.objects.filter(workspace=ws).exists():
        return
    try:
        sec = CardSection.objects.filter(card=c, kind="products").first() or CardSection.objects.create(card=c, kind="products", order=0, on=True, data={})
        prods = []
        for i, (t, p) in enumerate([("Welcome tray", 45), ("Airport transfer", 120), ("Late checkout", 60), ("Spa package", 220)]):
            prods.append(Product.objects.get_or_create(card=c, title=t, defaults={"section_id": sec.id, "price": p, "currency": "QAR", "order": i})[0])
        statuses = ["new", "new", "confirmed", "ready", "delivered", "delivered", "cancelled"]
        for i in range(10):
            p = rng.choice(prods)
            qty = rng.randint(1, 3)
            o = Order.objects.create(
                number=new_number(), workspace=ws, card=c, card_name=c.name, customer_name=rng.choice(["Hessa Al-Thani", "Daniel Reyes", "Aisha Karim", "Omar Al-Fayed", "Mei Lin"]),
                customer_phone=f"+974 55{rng.randint(100000, 999999)}", items=[{"product_id": str(p.id), "title": p.title, "unit_price": str(p.price), "currency": "QAR", "qty": qty}],
                subtotal=p.price * qty, total=p.price * qty, currency="QAR", status=statuses[i % len(statuses)], payment_status=rng.choice(["unpaid", "paid"]),
            )
            Order.objects.filter(id=o.id).update(created_at=NOW - timedelta(days=rng.randint(0, 20), hours=rng.randint(0, 20)))
        BookingSettings.objects.get_or_create(card=c, defaults={"enabled": True})
        for i in range(6):
            start = (NOW + timedelta(days=rng.randint(0, 9))).replace(hour=rng.choice([9, 10, 11, 14, 15, 16]), minute=0, second=0, microsecond=0)
            Booking.objects.create(card=c, start_at=start, end_at=start + timedelta(minutes=30), name=rng.choice(["Hessa Al-Thani", "Daniel Reyes", "Aisha Karim"]),
                                   email="guest@example.com", status=rng.choice(["requested", "confirmed", "confirmed"]))
    except Exception as exc:  # optional demo data: never stop the rest
        out.append(f"  (orders/bookings skipped: {exc})")


# ---------------------------------------------------------------- personal
p_owner = user("personal@bench.demo", "Layla Hassan")
p_ws = workspace("Layla Hassan", "personal", p_owner)
p_mem = member(p_ws, p_owner, "owner")
subscription(p_ws, "card")
p1 = card(p_ws, p_owner, p_mem, "Layla Hassan", "Interior designer", "demo-layla", [("Mobile", "+974 5551 0101"), ("WhatsApp", "+974 5551 0101"), ("Email", "personal@bench.demo"), ("Instagram", "https://instagram.com/layla.interiors")], purchased=True, bio="Calm, warm interiors for homes and boutique hotels.")
p2 = card(p_ws, p_owner, p_mem, "Layla Studio", "Studio card", "demo-layla-studio", [("Mobile", "+974 5551 0101"), ("Website", "https://example.com/layla")], purchased=True)
events([p1, p2], 100)
leads(p_ws, [p1, p2], 6)
out.append("personal: personal@bench.demo (personal workspace, Card plan, 2 cards)")

# ---------------------------------------------------------------- company plan
c_owner = user("company@bench.demo", "Noura Al-Kuwari")
c_ws = workspace("Desert Rose Hotels", "company", c_owner, "QA", {"company_name": "Desert Rose Hotels", "website": "https://example.com/desertrose"})
c_admin_u = user("admin@bench.demo", "Omar Haddad")
c_emp_u = user("employee@bench.demo", "Sara Idris")
c_mem_o = member(c_ws, c_owner, "owner", "General manager")
c_mem_a = member(c_ws, c_admin_u, "admin", "Operations")
c_mem_e = member(c_ws, c_emp_u, "employee", "Guest relations")
member(c_ws, None, "employee", email="pending1@bench.demo")
subscription(c_ws, "company", 10)
cc = [
    card(c_ws, c_owner, c_mem_o, "Noura Al-Kuwari", "General manager", "demo-dr-noura", [("Mobile", "+974 5552 0101"), ("Email", "company@bench.demo"), ("Website", "https://example.com/desertrose"), ("LinkedIn", "https://linkedin.com/in/noura")]),
    card(c_ws, c_admin_u, c_mem_a, "Omar Haddad", "Operations", "demo-dr-omar", [("Mobile", "+974 5552 0102"), ("WhatsApp", "+974 5552 0102"), ("Email", "admin@bench.demo")]),
    card(c_ws, c_emp_u, c_mem_e, "Sara Idris", "Guest relations", "demo-dr-sara", [("Mobile", "+974 5552 0103"), ("WhatsApp", "+974 5552 0103"), ("Instagram", "https://instagram.com/desertrose")]),
]
events(cc, 140)
leads(c_ws, cc, 10)
shop(c_ws, cc[0])
out.append("company: company@bench.demo (owner), admin@bench.demo (admin), employee@bench.demo (employee); Desert Rose Hotels on the Company plan, 10 seats, 3 cards")

# ---------------------------------------------------------------- enterprise plan
e_owner = user("enterprise@bench.demo", "Jasir Vadakkedath")
e_ws = workspace("Pearl Logistics", "company", e_owner, "QA", {"company_name": "Pearl Logistics", "website": "https://example.com/pearl"})
e_ws.directory_enabled = True
e_ws.directory_slug = e_ws.directory_slug or "pearl-logistics"
e_ws.save()
depts = {n: Department.objects.get_or_create(workspace=e_ws, name=n)[0] for n in ("Sales", "Operations", "Finance")}
e_people = [("Khalid Nasser", "Sales lead", "Sales"), ("Lina Moreau", "Account executive", "Sales"), ("Yusuf Aziz", "Fleet manager", "Operations"),
            ("Mira Okafor", "Dispatcher", "Operations"), ("Rania Costa", "Accountant", "Finance"), ("Ivy Brandt", "Finance analyst", "Finance")]
e_mem_o = member(e_ws, e_owner, "owner", "Managing director")
subscription(e_ws, "enterprise", 10)
ec = [card(e_ws, e_owner, e_mem_o, "Jasir Vadakkedath", "Managing director", "demo-pl-jasir", [("Mobile", "+974 5553 0100"), ("Email", "enterprise@bench.demo"), ("Website", "https://example.com/pearl"), ("LinkedIn", "https://linkedin.com/in/jasir")])]
for i, (nm, title, dep) in enumerate(e_people):
    u = user(f"{nm.split()[0].lower()}@bench.demo", nm)
    m = member(e_ws, u, "admin" if i == 0 else "employee", title, depts[dep])
    ec.append(card(e_ws, u, m, nm, title, f"demo-pl-{nm.split()[0].lower()}", [("Mobile", f"+974 5553 01{i + 1:02d}"), ("WhatsApp", f"+974 5553 01{i + 1:02d}"), ("Email", f"{nm.split()[0].lower()}@bench.demo")]))
ec.append(card(e_ws, e_owner, e_mem_o, "Pearl Logistics", "Company card", "demo-pl-company", [("Website", "https://example.com/pearl"), ("Location", "West Bay, Doha")]))
events(ec, 160)
leads(e_ws, ec, 14)
shop(e_ws, ec[0])
out.append("enterprise: enterprise@bench.demo (owner), khalid@bench.demo (admin) and 5 employees (lina, yusuf, mira, rania, ivy @bench.demo); Pearl Logistics on the Enterprise plan, 3 departments, directory on (slug pearl-logistics), 8 cards")

# ---------------------------------------------------------------- platform staff
from staff import services as staff_services  # noqa: E402
from staff.models import StaffTotp  # noqa: E402
from ilaf import totp  # noqa: E402

s = user("staff@bench.demo", "Staff Admin")
if s.staff_role != "admin":
    s.staff_role = "admin"
    s.save(update_fields=["staff_role"])
row = StaffTotp.objects.filter(user=s).first()
if row is None:
    row = StaffTotp.objects.create(user=s, secret=totp.new_secret(), confirmed_at=NOW)
elif row.confirmed_at is None:
    row.confirmed_at = NOW
    row.save(update_fields=["confirmed_at"])
codes = ""
if staff_services.recovery_codes_left(s) == 0:
    codes = " recovery codes: " + ", ".join(staff_services.make_recovery_codes(s))
out.append(f"staff: staff@bench.demo (staff role admin) authenticator secret: {row.secret}.{codes}")

print("\n".join(out))
print("Password for every account: " + PASSWORD)
