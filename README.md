# BENCH

**Business Enhancement Network Cloud Hub.** Tagline: "Your business. One smart identity."

BENCH is a platform for digital business cards. A person or a company publishes cards that visitors open from a QR
code, an NFC tag or a link, then save as a contact, message, book, buy from or register with. Behind the card sit the
tools a business needs to follow up: contacts and leads, analytics, orders and bookings, events, a public shop
marketplace and a people network. Staff run the whole service from a separate back office.

It is built for individuals and freelancers, small shops, and companies that want one managed identity across their
team (shared brand, locked designs, approvals). The product is built by iLAF Technologies (`COMPANY_NAME` in settings);
the product name, full name and tagline are the `PRODUCT_*` settings in `backend/ilaf/settings.py`. The Python package
is still called `ilaf`.

## Features

Everything below was checked against the code. Items that depend on external accounts are marked.

**Cards and design library**
- Cards with links/buttons (31 platform kinds in `web/src/lib/card/catalogue.ts`), sections, gallery, products, video.
- Design library: 400 faces, 400 layouts below the card and 400 openings, drawn by a string engine on the server so the
  public page is readable with scripts off (`web/src/lib/library/`). Design Pack 2 (faces 401-500) and page styles are
  behind feature flags. Text font and size, brand colours and a derived page colour are design settings.
- Share and capture: QR (SVG/PNG), vCard, NFC link, e-mail signature and virtual background tools, paper-card scanner
  (OCR in the browser, English and Arabic), an embeddable badge/QR widget (`public/embed.js`).
- Wallet passes: Apple Wallet `.pkpass` (`backend/wallet/apple.py`) and Google Wallet. Both need the operator's own
  certificates / issuer account; without them the endpoints answer `wallet_not_configured`.

**Companies and teams**
- Workspaces (personal or company), roles owner / admin / employee, invitations, bulk team actions and CSV import,
  departments, locked brand design and field rules, change-request approvals, audit log, public company directory
  (`/d/<slug>`), Enterprise custom domains and SSO (OpenID Connect; SAML is not built).
- Design requests and company design packs (`designs`, `packs`).

**Contacts, leads and CRM**
- Visitor "share your details" and "request a meeting" forms with spam protection, contact notes, follow-up dates with
  e-mail and browser reminders, CSV import/export, webhooks with delivery log, "where we met" tags.
- CRM connectors for HubSpot, Salesforce and Zoho CRM (`backend/crm/`). Not yet run against a real vendor account
  (stated in `crm/vendors.py`).
- Public API (`/api/public/v1`) with hashed API keys, idempotency keys and REST hooks; a Zapier app in `integrations/zapier`.

**Analytics**
- Views, taps, saves and link clicks with country and device, period comparisons, pipeline counts, weekly report
  e-mails. Raw events are rolled up by `prune_analytics` after a retention period.

**Orders, bookings and shop**
- Products, baskets, orders, discount codes, loyalty, digital goods, memberships, bookings with weekly slots, reviews.
  Needs a plan that includes the store.

**Events and exhibitions**
- Events with public pages, registration, sessions/agenda, live polls and Q&A, reminders, organiser tools (`backend/events`).
  `EVENTS_AND_EXHIBITIONS_PLAN.md` is the older planning document; check the code for what exists.

**Marketplace, network and discover**
- Public marketplace of opted-in shops (`/marketplace`), public business directory (`/directory`), and a people network:
  Discover, trending, connection requests, chat, partnership proposals. These are staff feature switches that are
  off by default (`network`, `marketplace`, `public_directory` in `backend/staff/flags.py`).
- "Ask for a contact in your own words" is rule based (`network/ask.py`); no language model is involved.

**Billing and plans**
- Plans, per-seat team pricing, add-on "extras" per card, discount codes, invoices, renewal reminders and grace days.
  Stripe Checkout, Billing Portal and webhooks; amounts are in QAR. Plan names and prices are placeholders still to be
  decided (see Status).

**Staff back office** (`/staff`, `backend/staff`)
- Separate staff sessions with a second step, role permissions, customers, billing, enterprise requests, feature
  flags with percentage/company rollout, announcements, support tickets and live chat, abuse and security tools,
  data requests, system health and job status.

**Security, privacy, i18n**
- 2-step verification, device and session management, company security policy, GDPR-style export and deletion
  (`backend/privacy`), see Security below.
- English and Arabic (right-to-left) in the web app and in API messages (`backend/ilaf/locale_ar*.py`,
  `web/src/lib/i18n/{en,ar}`).

## Architecture

```mermaid
flowchart LR
  V[Visitor browser] -->|GET /c/code| W
  O[Owner / staff browser] -->|/app, /staff| W
  subgraph Web [Next.js 15, port 3100]
    W[App Router pages + middleware]
    P[/api/session, /api/proxy/]
  end
  W -->|server render: public card JSON| A
  O -->|cookie auth| P -->|adds Bearer token| A
  V -->|events, leads, vCard, QR, wallet| A
  subgraph API [Django 5.2 + DRF, /api/v1, port 8100]
    A[25 apps: accounts, cards, workspaces, billing, leads, ...]
  end
  A --> DB[(SQLite dev / PostgreSQL prod)]
  A --> R[(Redis: shared throttles)]
  A --> M[(Media: local folder or S3/R2)]
  A -->|Checkout, webhooks| S[Stripe]
  Z[Zapier / API clients] -->|/api/public/v1 + API key| A
```

Public card path: `/c/[code]` is rendered on the Next.js server. It fetches the card from `GET /public/cards/<key>`,
the design engine produces the finished card markup, and the HTML ships with the card in the first bytes (about
470 KB of engine code stays out of the browser bundle). `CardBehaviour` adds taps, tabs and animation after load.
Visitor events, lead forms, vCard, QR and wallet links call the API directly, so public endpoints allow any origin.
Signed-in screens never see tokens: `/api/session/*` stores them in httpOnly cookies and `/api/proxy/*` adds them.
`web/src/middleware.ts` guards `/app` and `/staff` and routes verified custom domains to `/c/` or `/d/`.

## Repository layout

| Path | What it holds |
|---|---|
| `backend/` | Django project (`ilaf/` settings, urls, shared helpers) and 25 apps listed below. `tests/`, `scripts/smoke.py` |
| `web/` | Next.js app: `src/app` (127 pages), `src/lib`, `src/components`, `e2e/` Playwright, `scripts/` (mock API, design library build) |
| `deploy/` | Server setup, nginx and Caddy configs, systemd units, cron, backup and restore scripts, CI helpers, load tests |
| `integrations/zapier/` | Zapier Platform app for the public API |
| `docs/` | Security overview and the work log |
| `brand/`, `design-lab/`, `design-reference/` | Brand assets and design experiments |
| `.github/workflows/ci.yml` | Backend and web CI |

Backend apps (`INSTALLED_APPS`): `accounts` (auth, Google, SSO views, referrals), `workspaces` (companies, members,
domains, SSO), `billing`, `cards`, `leads`, `analytics`, `operations` (audit, departments, field rules, change
requests), `public` (visitor endpoints, embed), `privacy`, `wallet`, `staff`, `designs`, `publicapi`, `crm`, `guide`,
`support`, `security`, `notify`, `orders`, `reviews`, `packs`, `network`, `marketplace`, `events`, `partnerships`.

## Tech stack

- Backend: Python, Django 5.2, Django REST Framework, simplejwt (rotating, blacklisted refresh tokens), Stripe, Pillow,
  segno (QR), WhiteNoise, gunicorn, PostgreSQL via `psycopg`, Redis, S3-compatible storage via django-storages.
  No Celery: scheduled work is management commands run by cron.
- Web: Next.js 15 (App Router), React 19, TypeScript, TanStack Query, react-hook-form + zod, plain CSS, `sharp`,
  `tesseract.js` for OCR, self-hosted fonts.
- Tests: Django test runner, Vitest, Playwright with axe accessibility checks.

## Quick start

Backend (details and all environment variables in [backend/README.md](backend/README.md)):

```
cd backend
python -m venv .venv && .venv\Scripts\activate      # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env                              # then edit
python manage.py migrate
python manage.py seed_plans
python manage.py runserver 8100
```

Web (details in [web/README.md](web/README.md)):

```
cd web
npm install
copy .env.example .env.local
npm run dev            # http://localhost:3100
```

No backend running? `npm run mock-api` starts an in-memory stand-in on port 8100. It does not implement every route
(for example company operations); use the real backend for those.

## Testing

```
cd backend && python manage.py test --noinput       # about 20 minutes (see docs/WORK_LOG_AND_NEXT_STEPS.md)
cd backend && python scripts/smoke.py http://127.0.0.1:8100   # against a running server
cd web && npm test                                  # vitest
cd web && npx tsc --noEmit && npm run lint
cd web && npm run e2e                               # Playwright (e2e:smoke, e2e:a11y subsets)
```

Layout: 145 backend test modules in `backend/tests/` (cross-workspace isolation, security, billing, query counts,
i18n, public API), Vitest files next to the code in `web/src`, and 27 Playwright specs in `web/e2e/tests`.
`.github/workflows/ci.yml` runs migrations check, backend tests, `pip-audit`, `tsc`, lint, Vitest, build and
`npm audit`.

## Deployment

Target is a Linux VPS with nginx (or Caddy), systemd, PostgreSQL and Redis. Start with
[deploy/README-DEPLOY.md](deploy/README-DEPLOY.md). It includes `systemd/` units (`bench-api`, `bench-web`),
`nginx/` and `caddy/` configs, `cron/bench-cron` for the scheduled jobs, backup and restore-drill scripts, a
health check, custom-domain certificate issuing, and `loadtest/` (Locust). Also see
`deploy/PRODUCTION_READINESS.md`, `POSTGRES_CHECKLIST.md`, `CUSTOM_DOMAINS.md`. With `HTTPS_ONLY=true` the backend refuses to start
with `DEBUG` or dev plan activation on, and requires `REDIS_URL` (or an explicit single-process acknowledgement).

## Security highlights

Workspace-scoped queries, server-side plan gating, hashed API keys, refresh-token rotation, 2-step verification,
per-address and per-user throttles, safe image decoding, outbound request (SSRF) guards for link previews and
webhooks, private export storage, audit logs. The honest list of what is not done (no penetration test, no SOC 2 or
ISO 27001, no WAF) is in [docs/SECURITY-OVERVIEW.md](docs/SECURITY-OVERVIEW.md).

## Documentation

| File | Content |
|---|---|
| [backend/README.md](backend/README.md) | Setup, environment variables, jobs, security code map |
| [web/README.md](web/README.md) | Web env, design library, sign-in flow, folder map |
| [API_CONTRACT.md](API_CONTRACT.md), [EXTRAS_API_CONTRACT.md](EXTRAS_API_CONTRACT.md) | API contracts under `/api/v1/` |
| [docs/SECURITY-OVERVIEW.md](docs/SECURITY-OVERVIEW.md) | What the security controls really do |
| [docs/WORK_LOG_AND_NEXT_STEPS.md](docs/WORK_LOG_AND_NEXT_STEPS.md) | Built, left out, open decisions, demo setup |
| [EVENTS_AND_EXHIBITIONS_PLAN.md](EVENTS_AND_EXHIBITIONS_PLAN.md) | Events planning notes |
| [IMPROVEMENT_IDEAS.md](IMPROVEMENT_IDEAS.md) | Idea list; nothing in it is built unless it says so |
| [deploy/README-DEPLOY.md](deploy/README-DEPLOY.md) | Step-by-step server setup |
| [integrations/zapier/README.md](integrations/zapier/README.md) | Zapier app |

## Status and known limits

From `docs/WORK_LOG_AND_NEXT_STEPS.md` (last updated 22 December 2026) and `docs/SECURITY-OVERVIEW.md`:

- Plan names, prices and the free tier are placeholders awaiting a decision (code has a 7-day trial, Professional,
  Starter, Team, and Enterprise by quote).
- Not built: global phone/voice/video calls, a trained model for matching or lead scoring, SAML sign-in.
- The latest form redesign and in-app Marketplace were checked with Vitest, tsc and eslint only; Playwright specs and the
  Arabic right-to-left look of the new forms were not run or seen.
- The live demo runs the web app on Vercel and the backend on a developer laptop behind a tunnel; the production
  server setup in `deploy/` has not been shown running on a real server, PostgreSQL or mail server
  (`deploy/PRODUCTION_READINESS.md`, "Not verified").
- Legal pages carry a "Draft for legal review" banner until a lawyer approves them.
- CRM connectors are untested against real vendor accounts.
