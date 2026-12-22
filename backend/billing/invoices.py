"""Invoice numbers, VAT and the printable invoice page.

Numbers: PREFIX-YEAR-000001, one counter per year (InvoiceSequence row "invoice-YYYY"), taken inside the transaction that
records the payment, so a number is assigned once, never reused and has no gaps. Numbers issued before this scheme
(INV-YYYY-NNNNNN) are kept as they are: an issued invoice number is never changed.

VAT: when INVOICE_VAT_RATE is above 0 every price is VAT-inclusive; the VAT line is the tax part of the amount paid
(amount * rate / (100 + rate), rounded to the nearest minor unit) and net = amount - VAT. With 0 there is no VAT line.
"""
from decimal import ROUND_HALF_UP, Decimal
from html import escape

from django.conf import settings
from django.db import transaction
from django.db.models import F

from ilaf.i18n import direction, format_date, normalise_language, tr

from .models import BillingProfile, InvoiceSequence


def next_number(now):
    """The next gap-free number of `now`'s year. Call inside the transaction that creates the payment."""
    name = f"invoice-{now:%Y}"
    InvoiceSequence.objects.get_or_create(name=name)
    InvoiceSequence.objects.filter(pk=name).update(value=F("value") + 1)
    value = InvoiceSequence.objects.get(pk=name).value
    return f"{settings.INVOICE_PREFIX}-{now:%Y}-{value:06d}"


def current_vat_rate_bp():
    return int((Decimal(str(settings.INVOICE_VAT_RATE)) * 100).to_integral_value(ROUND_HALF_UP))


def vat_part(amount_minor, rate_bp):
    """The VAT inside a VAT-inclusive amount."""
    if not rate_bp or not amount_minor:
        return 0
    return int((Decimal(amount_minor) * rate_bp / Decimal(10000 + rate_bp)).to_integral_value(ROUND_HALF_UP))


def profile_json(workspace):
    p = BillingProfile.objects.filter(workspace=workspace).first()
    return {"legal_name": p.legal_name if p else "", "address": p.address if p else "", "tax_id": p.tax_id if p else ""}


@transaction.atomic
def save_profile(workspace, data):
    p, _ = BillingProfile.objects.get_or_create(workspace=workspace)
    for key in ("legal_name", "address", "tax_id"):
        if key in data:
            setattr(p, key, str(data[key] or "").strip())
    p.save()
    return profile_json(workspace)


def _money(minor, currency):
    return f"{minor / 100:,.2f} {currency}"


CSS = """
body{font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,Arial,sans-serif;color:#101114;margin:0;padding:32px;background:#fff;font-size:14px;line-height:1.5}
.sheet{max-width:760px;margin:0 auto}h1{font-size:26px;margin:0 0 4px}.muted{color:#666B75}
.row{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;margin:20px 0}.row>div{min-width:200px}
table{width:100%;border-collapse:collapse;margin-top:16px}th,td{padding:8px 6px;border-bottom:1px solid #E8E9ED;text-align:start}
td.n,th.n{text-align:end}tfoot td{border:0;padding:4px 6px}.total td{font-weight:700;font-size:16px;border-top:2px solid #101114}
.ltr{direction:ltr;unicode-bidi:isolate}@media print{body{padding:0}}
"""


def render_html(payment, lang):
    """The printable invoice of one payment, in `lang`, as a complete HTML document."""
    lang = normalise_language(lang) or "en"
    ws = payment.workspace
    profile = profile_json(ws)
    e = escape
    buyer_name = profile["legal_name"] or ws.name
    plan_name = payment.plan.name_for(lang)
    if payment.card_purchase_id and payment.card_purchase.card_name:
        plan_name = payment.card_purchase.card_name
    vat = payment.vat_minor
    net = payment.amount_minor - vat
    per_seat = payment.plan.per_seat and payment.seats > 0
    qty = payment.seats if per_seat else 1
    unit = net // qty if per_seat else net
    cur = payment.currency
    period = f"{format_date(lang, payment.period_start)} - {format_date(lang, payment.period_end)}"
    seller = [settings.INVOICE_SELLER_NAME, settings.INVOICE_SELLER_ADDRESS]
    if settings.INVOICE_SELLER_TAX_ID:
        seller.append(tr(lang, "Tax number: {number}", number=settings.INVOICE_SELLER_TAX_ID))
    buyer = [buyer_name, profile["address"]]
    if profile["tax_id"]:
        buyer.append(tr(lang, "Tax number: {number}", number=profile["tax_id"]))

    def block(lines):
        return "<br>".join(e(x) for x in lines if x)

    def th(text, cls=""):
        return f'<th class="{cls}">{e(text)}</th>'

    rows = (
        f"<tr><td>{e(plan_name)}<br><span class='muted'>{e(period)}</span></td><td class='n'>{qty}</td>"
        f"<td class='n ltr'>{e(_money(unit, cur))}</td><td class='n ltr'>{e(_money(net, cur))}</td></tr>"
    )
    foot = f"<tr><td colspan='3' class='n'>{e(tr(lang, 'Subtotal'))}</td><td class='n ltr'>{e(_money(net, cur))}</td></tr>"
    if payment.vat_rate_bp:
        rate = f"{payment.vat_rate_bp / 100:g}"
        label = tr(lang, "VAT {rate}% (included in the price)", rate=rate)
        foot += f"<tr><td colspan='3' class='n'>{e(label)}</td><td class='n ltr'>{e(_money(vat, cur))}</td></tr>"
    foot += (
        f"<tr class='total'><td colspan='3' class='n'>{e(tr(lang, 'Total paid'))}</td>"
        f"<td class='n ltr'>{e(_money(payment.amount_minor, cur))}</td></tr>"
    )
    title = tr(lang, "Tax invoice") if payment.vat_rate_bp else tr(lang, "Invoice")
    return (
        f'<!doctype html><html lang="{lang}" dir="{direction(lang)}"><head><meta charset="utf-8">'
        f'<meta name="viewport" content="width=device-width,initial-scale=1"><title>{e(title)} {e(payment.number)}</title>'
        f"<style>{CSS}</style></head><body><div class='sheet'>"
        f"<h1>{e(title)}</h1><div class='muted ltr'>{e(payment.number)}</div>"
        f"<div class='row'><div><b>{e(tr(lang, 'From'))}</b><br>{block(seller)}</div>"
        f"<div><b>{e(tr(lang, 'Billed to'))}</b><br>{block(buyer)}</div>"
        f"<div><b>{e(tr(lang, 'Date'))}</b><br>{e(format_date(lang, payment.paid_at))}</div></div>"
        f"<table><thead><tr>{th(tr(lang, 'Item'))}{th(tr(lang, 'Quantity'), 'n')}{th(tr(lang, 'Unit price'), 'n')}{th(tr(lang, 'Amount'), 'n')}</tr></thead>"
        f"<tbody>{rows}</tbody><tfoot>{foot}</tfoot></table>"
        f"<p class='muted'>{e(tr(lang, 'Paid in full. Thank you.'))}</p></div></body></html>"
    )
