# Bench extras, per-card purchases and product details: API contract

Base path `/api/v1/`. All signed-in calls send `Authorization: Bearer <access>`. Errors are the usual
`{"error": {"code", "message", "fields"?, "data"?}}` (the new optional `data` object carries machine-readable help, see 402/403 below).
Money is always **minor units** (QAR: 4900 = 49.00 QAR) in `*_minor` fields; product prices stay decimal strings ("12.50").
Backend: `C:\hope\Cardfolio\backend` (`billing/`, `cards/`, `staff/views_catalogue.py`). Nothing here is applied to the live database yet.

## Who buys what (owner decision)
* **Personal** workspaces buy each card on its own (base card + extras). Each card renews on its own date.
* **Company and Enterprise** cards have every extra INCLUDED in the plan price: no purchase screen, no extra line items, never
  `extra_required` / `extra_limit` (limits are unlimited; a cap can be set later in `billing/entitlements.py COMPANY_LIMITS`).
  Company endpoints below answer `400 validation_error` (`fields.workspace`) when called for a company workspace.
* Old Personal (49) and Business (99) plans keep working for current customers (every extra included while the plan is live) and are
  hidden for new buyers: `GET /plans` marks them `legacy: true, purchasable: false`; `POST .../checkout` for them answers 400 unless the workspace already had that plan.
  The new plan `card` (`per_card: true`, `purchasable: false`) is the workspace plan row of a personal workspace that bought cards.
* A company without a live plan cannot create a card or save the brand: `402 subscription_required`
  "Choose a plan to create cards and set up your brand." (covers `POST /workspaces/{id}/cards`, `POST /workspaces/{id}/company-card`,
  duplicate card, and `PATCH /workspaces/{id}` with `brand`). Billing, Enterprise request/accept, checkout, invites stay open.
* Free trial / unpaid card: no extras at all. A write that needs a paid card answers `403 plan_limit` as before.

## New error codes (add `apiError.extra_required` and `apiError.extra_limit` to `web/src/lib/i18n/{en,ar}/apiError.ts`; the repo test `test_error_codes` checks it)
* `402 extra_required`: "This card needs an extra to use this. Add it from Manage extras." `error.data = {extra, name_en, name_ar, price_minor, currency, interval, limit_value, limit_unit}`.
* `403 extra_limit`: "This card has reached the limit of its extra. Buy a pack to add more." `error.data = {unit, limit, used, pack}` where `pack` is the extra object to buy (or `null` when no pack exists, for example photos or buttons). Build the sentence "Card has 5 of 5 products. Buy 'More products' to add more." from `data`.
* `402 subscription_required` (existing code, new text for the company gate).

## Public: the extras for sale
`GET /extras` (no sign-in) -> `{base: Extra, extras: [Extra]}`, `Extra = {code, name_en, name_ar, description_en, description_ar, kind: base|section|limit_pack|feature, price_minor, currency, interval: year|one_time, limit_value|null, limit_unit, applies_to: "personal", active, sort_order}`.
Seeded codes: `card` (base, 12 buttons), `video` (1 video), `video_pack` (+4), `products` (5), `products_pack` (+20), `booking` (1), `gallery` (12 photos), `event` (1), `team` (6 people), `page_styles`, `analytics`, `no_footer`, `domain`. Prices are placeholders; staff change them.

## Buying a card (personal workspace; owner/admin)
* `POST /workspaces/{ws}/card-purchases/quote` body `{card_id?, extras: [{code, quantity?}] | ["code"]}` ->
  `{lines: [{code, name_en, name_ar, kind, quantity, unit_price_minor, total_minor, interval}], currency, interval, total_minor, recurring_total_minor}`. Saves nothing. A `limit_pack` needs its section extra in the same list (or already on the card): else 400.
* `POST /workspaces/{ws}/card-purchases` body `{card_id?, name?, extras: [...]}` -> **201** `{purchase, card_id, created_card, checkout_url}`.
  Without `card_id` a new draft card is created (`name` optional); with `card_id` an existing card of the workspace is bought. With Stripe keys `checkout_url` is the Stripe Checkout (one subscription per card, base + each extra as its own line); the web redirects there and the webhook activates the card. In development (no Stripe key, `CARDS_DEV_ACTIVATE`/DEBUG) the card is paid at once and `checkout_url` is `/app/billing?paid=1&card=<id>`. No keys and not dev: `503 payments_unavailable`. An already paid card: 400 `fields.card_id`.
* `GET /workspaces/{ws}/card-purchases` -> `[Purchase]` for every card bought in this workspace.
* `GET /cards/{card}/purchase` -> `Purchase` (404 when the card was never bought).

`Purchase = {id, workspace_id, card_id, card_name, status: pending|active|expired|cancelled, live, started_at, paid_until (the renewal date), grace_ends_at, renews_at (null when renewal is off), auto_renew, cancel_at_period_end, payment_failed, currency, interval, base: {code, name_en, name_ar, price_minor}, extras: [PurchaseExtra], total_minor (per renewal, at the snapshot prices the buyer pays), next_renewal_total_minor (at today's catalogue prices), price_will_change, credit_minor, invoices: [Invoice]}`
`PurchaseExtra = {code, name_en, name_ar, kind, quantity, unit_price_minor, total_minor, currency, limit_value, limit_unit, complimentary, started_at, ends_at, live, pending}` (`complimentary: true` = free grant for old customers until `ends_at`).
`Invoice = {id, number, amount_minor, currency, plan_code, paid_at, card_purchase_id, card_id, period_start, period_end}`.

## Manage extras (one card only)
* `POST /cards/{card}/extras` body `{code, quantity?}` -> **201** `{purchase, added: PurchaseExtra, charged_minor, currency, invoice|null}`. Works at once; the unused part of the year is charged now (Stripe: prorated invoice; development: recorded invoice). 400 when the card is not paid yet, already has it, or a pack lacks its section extra.
* `DELETE /cards/{card}/extras/{code}` -> `{purchase, removed: [codes], credit_minor, currency}`. Removing a section extra also removes its packs. Stops at once; the unused part is credited at the next renewal. Content already on the card stays but nothing new can be added.
* `PATCH /cards/{card}/purchase` body `{auto_renew: bool}` (Stripe cards only; else 400) -> `Purchase`.
* `POST /cards/{card}/purchase/renew` -> `{purchase, checkout_url}` pays the next year by hand (card that does not renew by itself or lapsed). `409 already_subscribed` when it renews automatically.
* Invoices per card: `GET /workspaces/{ws}/invoices?card_id=<id>` (each invoice now has `card_purchase_id`, `card_id`, `card_name`), or `Purchase.invoices`.
* Price rule: a catalogue price change reaches an existing buyer at the next renewal (`next_renewal_total_minor` / `price_will_change` show it).

## What a card may use (editor locks and counters)
* `GET /cards/{card}/entitlements` and `GET /workspaces/{ws}/entitlements` (map `card_id -> Entitlements`):
  `{card_id, mode: company|purchase|legacy|trial|none, paid, live, unlimited, extras: {video, products, booking, gallery, event, team, page_styles, analytics, no_footer, domain: bool}, limits: {buttons|videos|products|bookings|photos|events|people|domains: {limit|null, used, remaining|null, pack: Extra|null}}, paid_until}`.
  `trial`/`none` -> every extra false ("Choose a paid card to add extras"). `unlimited: true` for company and legacy cards.

## Enforcement (the same function everywhere: `billing/entitlements.py`)
| Action | Needs | Over the limit |
|---|---|---|
| create or enable or edit a section: video, products, booking, gallery, event, team | extra with the same code | team: `people`; |
| `POST /cards/{c}/video`, `video-poster` | `video` | - |
| `POST /cards/{c}/products` and `.../images` | `products` | `products` (5 + 20 per pack) |
| `PUT /cards/{c}/booking-settings` | `booking` | - |
| `POST /cards/{c}/gallery` | `gallery` | `photos` (12) |
| design with a page style (`top` > 0 or `below` > 400) | `page_styles` | - |
| design `foot: false` (remove footer); public page always shows the footer without it | `no_footer` | - |
| analytics: sources, locations, devices, hours, top buttons (`GET /workspaces/{ws}/analytics` answers `full: false` and empty detail), `analytics/links`, `analytics/sources` (402) | `analytics` | - |
| card buttons (`items`) on a bought card | base `card` | `buttons` (12) |
Hours and map belong to the base card. A free-trial or unpaid card gets `403 plan_limit` instead of `402 extra_required`.
Not built: the per-card custom domain for personal cards (the `domain` extra exists in the catalogue and in `entitlements`, but personal custom domains have no endpoint); multiple videos per card (`video_pack` adds capacity but a card still holds one video file).

## Staff Catalogue (staff area; second-step token as for every staff call)
* `GET /staff/extras` (permission `view`) -> `{extras: [Extra + {cards, revenue_minor}], applies_note}` (includes inactive and the base).
* `POST /staff/extras` (permission `plans`, admin) body `{code, name_en, name_ar?, description_en?, description_ar?, kind: section|limit_pack|feature, price_minor, currency?, interval?, limit_value?, limit_unit?, active?, sort_order?, applies_to: "personal"}` -> 201 row. A new extra is sellable at once but only unlocks something the code knows (the codes above).
* `PATCH /staff/extras/{code}` (admin) any of the editable fields -> row + `price_change: {from, to, applies: "next_renewal", existing_buyers} | null` (show the banner before saving using the number of buyers from the row's `cards`). Audit actions `extra.created`, `extra.updated`. `applies_to` other than `personal` is refused (400).
* `GET /staff/extras/report` (permission `view`) -> `{rows: [{code, name_en, name_ar, currency, cards, revenue_minor}], currency, total_cards, total_revenue_minor}` (yearly revenue per extra at the live snapshot prices; the base card is the first row).

## Product details (everyone: personal, company, legacy)
Product JSON (owner endpoints `GET/POST /cards/{c}/products`, `PATCH/DELETE /cards/{c}/products/{p}`) now also has:
`long_description` (text, up to 2000), `images: [{id, url, order, is_cover}]` (up to 6, the first is the cover), `image_url` (= cover, still works), `options`, `min_qty` (default 1), `max_qty` (null = limited by stock only), `sku` (optional, up to 40). Send any of these in POST/PATCH.
`options` = up to 3 groups: `[{name, type: "colour"|"size"|"text", values: [{id?, label, hex (colour only, "#RRGGBB"), price_delta ("0.00" or more, number or string), stock (null = unlimited), image_id (one of this product's image ids, or null)}]}]`, up to 12 values per group, labels unique per group. The server fills `id` of every value.
Pictures: `POST /cards/{c}/products/{p}/images` (multipart `file`) -> 201 `{id,url,order,is_cover}` (7th picture: 400); `GET` the same URL lists; `DELETE .../images/{image_id}` -> list; `PATCH .../images/{image_id}` body `{"cover": true}` -> list; `POST .../images/reorder` body `{ids: [...every id...]}` -> list. `POST /cards/{c}/products/{p}/image` (single cover, old call) still works; `PATCH {image: null}` removes the cover.
Public (`GET /public/cards/{code}`: `card.sections[].data.items[]`, and `GET /public/cards/{code}/products`): each product has `id, title, description, long_description, price, currency, image_url, images: [{id,url,is_cover}], options: [{name, type, values: [{id, label, hex, price_delta, image_id, sold_out}]}], min_qty, max_qty (effective: min of max_qty and stock), sku, badge, meta, order, sold_out`. Stock numbers are never public.

### Orders and "Buy now"
`POST /public/cards/{code}/orders` (same as before: `name, phone, email?, note?, address?, payment_method: cod|whatsapp|card_later, consent: true`) with `items: [{product_id, qty, options?: {"<group name>": "<value label>"}}]`.
* A product with options needs one value of EVERY group in `options` (400 `fields.items` otherwise). The same product with other choices is another line.
* `qty` must satisfy `min_qty <= qty <= max_qty` (and stock); max 999 per line.
* Unit price = product price + the `price_delta` of each chosen value. Stock goes down on every chosen value that has its own stock, else on the product.
* Order line stored and returned (owner order list, status page, receipt): `{product_id, title, unit_price (with the deltas), currency, qty, options?: {group: label}, sku?}`; `options`/`sku` only appear when present.
* **Buy now** = the same endpoint with a single line. Payment methods unchanged.

## Webhooks and Stripe (needs keys)
`POST /stripe/webhook` (existing) now also handles per-card events: `checkout.session.completed` with metadata `card_purchase_id`, `invoice.paid` (first invoice, renewal `subscription_cycle`, mid-period `subscription_update`), `invoice.upcoming` (refreshes the price snapshot), `invoice.payment_failed`, `customer.subscription.updated|deleted`. All idempotent on the Stripe session and invoice ids.
Needs `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`; add `invoice.upcoming` to the events of the webhook endpoint in the Stripe dashboard. Not verified against real Stripe (tests mock it).
