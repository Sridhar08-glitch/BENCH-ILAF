# BENCH: work log and next steps

Last updated: 22 December 2026. Branch: `main`. Latest commit when this was written: `3d90a7f`.

This file says what was built, what was left out on purpose, what is still open, and how the live demo is run. Update it when you change something big.

## 1. Where the ideas came from
`Bench_Business_app_Guide.pdf` (a 12-page business plan with diagrams) was compared with the code. The guide covers identity, company and employee management, contacts, leads and analytics, and two future ideas (Global Connect and BENCH AI). The code already did about 70% of it. The gaps below were built, except everything about plans and prices.

## 2. What is built

### Contacts, leads, analytics (commit d65f417)
- Follow-up date on a contact, with an e-mail and a browser reminder once per date. Job: `manage.py send_follow_up_reminders` (cron line is in `deploy/cron/bench-cron`).
- Category, industry, interest, requirements on a contact. They are in search, filters and the CSV.
- WhatsApp button on every contact with a phone number.
- "Save a BENCH profile as a contact" (`POST workspaces/{id}/leads/from-profile`), from Contacts and from the Discover preview.
- Analytics: follow-up counts and a contact pipeline (new, contacted, qualified, won).
- Company setting `admin_sees_all` (off by default). Employees see a notice when it is on.
- Team QR codes as one ZIP (`GET workspaces/{id}/cards/qr.zip`).
- `FormerMember`: a record kept when someone is removed from a company. Their own account stays. It is in the data export.
- "Ask for a contact in your own words" and "Write an introduction for me" (`network/ask.py`). Rule based, English and Arabic, no AI model.

### Sign-up and workflow (commit 5b4027b)
- Company and Enterprise sign-up asks for a company name and creates the company in the same step (`create_company` in `workspaces/services.py`). Google sign-up carries the account type and company name.
- Billing shows the plan that fits your account type first, with "See all plans".
- A "Create your company" card for Company accounts that have no company yet.
- Orders and Bookings show a page that says why they are closed (`CommerceGate`) instead of redirecting silently.
- Discover shows your own card, marked "This is your card" (`is_you`).
- Starter plan now includes the People network (migration `billing/0014`).
- Marketplace tab inside the dashboard (`/app/marketplace`). Anyone signed in can browse, on any plan. A "My shop" box shows if your shop is listed and what is missing. Shown only while the staff flag `marketplace` is on.

### Forms redesign (commit 3d90a7f)
- One shared popup: `web/src/components/ui/Dialog.tsx`. The old Dialogs in `ops/shared.tsx` and `network/shared.tsx` call it. A phone gets a bottom sheet.
- New look for every text box, dropdown and text area (`globals.css`).
- `FloatField` (label inside the box) and `ChipPick` (tap to choose): `web/src/components/ui/FloatField.tsx`. About 65 form fields now use them.
- Sign-up in three numbered parts, icon tiles, live password checklist.
- Contact form: category chips, one-tap follow-up dates (`lib/crm/quickDates.ts`), a line that says when the reminder arrives, a "Saved" state.
- Visitor form on a public card: floating labels, bigger boxes, "Send my details".
- Design page (private): https://claude.ai/artifact/NrYzKugZpUqg41ZNrtshir

## 3. Left out on purpose or still open

### Needs your decision
- Plan names, prices and the free tier. The guide shows Free $0, Premium $9, Business $29, Enterprise custom. The code has a 7-day trial, Professional, Starter, Team and Enterprise (by quote).
- Title-change requests: employees can only request a change on Enterprise today. On Team they edit freely.
- `suggestions` and `partnerships` plan keys are Enterprise only, so "ask in your own words" and "write an introduction" work only there.
- Whether Starter should keep Discover (it does now).

### Needs something outside the code
- Global phone number, voice and video calls (a phone or video provider).
- A real AI model for matching, lead scoring and automatic follow-up messages.
- SAML sign-in (only OpenID Connect exists).

### Small items not built
- Dedicated business phone and business e-mail fields (they are normal link items).
- New revenue-link kinds (Custom, YouTube and Shopify links cover it).
- Bulk "Sync" for the team.
- Sign-up as one question per step. It is one page with three numbered parts, because the Playwright specs (`auth.spec.ts`, `bench-register-types.spec.ts`) fill one page. Change both together.
- Floating labels on filter bars and on the staff back office (left above the box on purpose).
- Autosave on the contact form, a Phone/E-mail switch on the visitor form.

### Not checked
- No browser check of the redesign and the in-app Marketplace. Only vitest, tsc and eslint ran.
- Playwright specs were not run after the sign-up and label changes.
- The Arabic (right-to-left) look of the new forms was not seen.

## 4. Running the live demo
- Web: Vercel, https://web-coral-six-37.vercel.app, built from pushes to `main` (root directory `web`).
- Backend: the laptop, `cd backend` then `.venv\Scripts\python.exe manage.py runserver 0.0.0.0:8001`, exposed with `cloudflared tunnel --url http://localhost:8001`. The tunnel link changes every restart.
- When the link changes: set `NEXT_PUBLIC_API_URL` and `API_URL` (ending `/api/v1`) in Vercel and redeploy. Add the host to `ALLOWED_HOSTS` in `backend\.env` (`.trycloudflare.com` is already allowed).
- `backend\.env` must hold the Vercel address in `WEB_BASE_URL`, `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS`. Card links, billing return links and e-mails use `WEB_BASE_URL`.
- After pulling new code: `manage.py migrate`, then restart the backend. Run only one backend on port 8001. A second old one keeps the old settings.
- Install the reminder job on the laptop (Task Scheduler, every 15 minutes): `manage.py send_follow_up_reminders`.
- Staff switches `network`, `marketplace` and `public_directory` are on in the dev database.

## 5. Checks to run before a release
- Backend: `cd backend`, `.venv\Scripts\python.exe manage.py test --noinput` (about 20 minutes). Regenerate the error registry after changing messages: `.venv\Scripts\python.exe scripts\extract_error_codes.py`.
- Web: `cd web`, `npx tsc --noEmit -p .`, `npx eslint src`, `npx vitest run`.
- New app CSS that uses a class name the cards also use needs the guard `:where(:not(.cfl *))` (test: `src/lib/library/app-css.test.ts`).
- New texts go in both `lib/i18n/en` and `lib/i18n/ar`. A text nobody uses fails the test "keys are used".
