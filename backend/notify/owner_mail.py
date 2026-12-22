"""E-mail to the owner of a card when something arrives from the public page: a new order or a new event registration.

Who is told: the card's holder (for an order), or the owners and admins of the company when the card has no holder (the same people
as the view milestones, `alerts.card_audience`); for an event the owners and admins of its workspace. Each person can switch the mail
off (`order_email`, `event_email`, `review_email` in the alert preferences, one-click unsubscribe link in the mail). Never raises."""
from django.conf import settings

from ilaf.i18n import tr
from workspaces.access import MANAGER_ROLES
from workspaces.models import Member

from . import alerts


def _event_audience(event):
    members = Member.objects.filter(
        workspace_id=event.workspace_id, role__in=MANAGER_ROLES, status="active", user__isnull=False
    ).select_related("user")
    return [m.user for m in members if m.user.is_active and m.user.email]


def notify_new_order(order_id):
    """Mail the order's number, items, total and buyer to the people who run the card. Returns how many mails went out."""
    from orders.models import Order
    from orders.services import money, summary_lines

    sent = 0
    try:
        order = Order.objects.select_related("card__workspace", "card__owner", "card__member__user").get(pk=order_id)
        if order.card_id is None:
            return 0
        if order.order_type == "dine_in":
            # A kitchen screen is open: the staff see the ticket there, so the mail would only be noise.
            from orders import store, venue

            if venue.kitchen_recently_open(store.settings_of(order.card)):
                return 0
        for user in alerts.card_audience(order.card):
            if not alerts.wants(user, order.workspace_id, "order_email"):
                continue
            lang = alerts._lang(user)
            lines = [tr(lang, "Order number: {value}", value=order.number)]
            if order.ticket_number is not None:
                lines.append(tr(lang, "Ticket: {value}", value=f"#{order.ticket_number}"))
            if order.order_type == "dine_in":
                lines.append(tr(lang, "Table: {value}", value=order.table_name))
            elif order.order_type == "pickup":
                lines.append(tr(lang, "Pickup order"))
            lines += summary_lines(order)
            if order.discount_amount:
                lines.append(tr(lang, "Discount ({code}): {value}", code=order.discount_code, value=f"-{order.currency} {money(order.discount_amount)}"))
            if order.delivery_fee:
                lines.append(tr(lang, "Delivery fee: {value}", value=f"{order.currency} {money(order.delivery_fee)}"))
            lines.append(tr(lang, "Total: {value}", value=f"{order.currency} {money(order.total)}"))
            if order.customer_name:
                lines.append(tr(lang, "Buyer: {value}", value=order.customer_name))
            if order.customer_phone:
                lines.append(tr(lang, "Phone: {value}", value=order.customer_phone))
            try:
                alerts._send(
                    user, order.workspace_id, "order", lang, tr(lang, "New order {number}", number=order.number),
                    tr(lang, "You have a new order"), lines, tr(lang, "Open your orders"), f"{settings.WEB_BASE_URL}/app/orders",
                )
                sent += 1
            except Exception:
                continue
    except Exception:
        pass
    return sent


def notify_new_review(review_id):
    """Mail the stars and words of a new review to the people who run the card. Only the first name of the buyer is told. Returns how
    many mails went out."""
    from reviews.models import Review

    sent = 0
    try:
        review = Review.objects.select_related("order", "card__workspace", "card__owner", "card__member__user").get(pk=review_id)
        if review.card_id is None:
            return 0
        for user in alerts.card_audience(review.card):
            if not alerts.wants(user, review.workspace_id, "review_email"):
                continue
            lang = alerts._lang(user)
            lines = [
                tr(lang, "Order number: {value}", value=review.order.number),
                tr(lang, "Rating: {value} out of 5", value=review.rating),
                tr(lang, "Buyer: {value}", value=review.buyer_name),
            ]
            if review.title:
                lines.append(review.title)
            if review.text:
                lines.append(review.text)
            try:
                alerts._send(
                    user, review.workspace_id, "review", lang, tr(lang, "New review for order {number}", number=review.order.number),
                    tr(lang, "You have a new review"), lines, tr(lang, "Open your reviews"), f"{settings.WEB_BASE_URL}/app/reviews",
                )
                sent += 1
            except Exception:
                continue
    except Exception:
        pass
    return sent


def notify_new_registration(registration_id):
    """Mail the name, e-mail and company of a new event registration to the event's owners and admins."""
    from events.models import EventRegistration

    sent = 0
    try:
        row = EventRegistration.objects.select_related("event").get(pk=registration_id)
        event = row.event
        for user in _event_audience(event):
            if not alerts.wants(user, event.workspace_id, "event_email"):
                continue
            lang = alerts._lang(user)
            lines = [
                tr(lang, "Event: {value}", value=event.title),
                tr(lang, "Name: {name}", name=row.name),
                tr(lang, "Email: {value}", value=row.email),
            ]
            if row.company:
                lines.append(tr(lang, "Company: {value}", value=row.company))
            try:
                alerts._send(
                    user, event.workspace_id, "event", lang, tr(lang, "New registration for {event}", event=event.title),
                    tr(lang, "Someone registered for your event"), lines, tr(lang, "Open your events"),
                    f"{settings.WEB_BASE_URL}/app/events",
                )
                sent += 1
            except Exception:
                continue
    except Exception:
        pass
    return sent
