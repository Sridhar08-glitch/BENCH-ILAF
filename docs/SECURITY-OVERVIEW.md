# Security and privacy overview

This page describes what the BENCH code and deployment files really do today. It was written from the code, not from a
wish list. Where something is not done, it says so (see "What we do not have yet"). Keep it in step with the code: when
a control is added or removed, change this file in the same commit.

It is not a certificate and not legal advice. Nothing here claims an audit, a certification or a standard.

## 1. Sign-in and accounts

- **Passwords** are hashed by Django (its default password hasher) and never stored or logged in clear. New passwords
  need at least 8 characters, must not be a very common password and must not be only digits (`AUTH_PASSWORD_VALIDATORS`).
- **Login tokens** are signed JWTs (djangorestframework-simplejwt). An access token lives 60 minutes, a refresh token 30
  days. Refresh tokens are rotated on every use and the old one is blacklisted. A separate `JWT_SIGNING_KEY` keeps login
  tokens independent of `SECRET_KEY`.
- **2-step verification** (authenticator app, 6-digit codes, RFC 6238) can be turned on by any person. A code can be used
  only once. After repeated wrong codes the account is locked for 15 minutes. Ten single-use recovery codes are made;
  only their hashes are stored. "Remember this device" keeps a random token in the browser; only its hash is stored, and
  it lasts 30 days. A company owner can require 2-step verification for the whole company.
- **Sessions**: each sign-in is a session that the person can see (device, masked address, time) and sign out one by one
  or all at once. New devices are recorded in a short per-person security log.
- **Sign in with Google** is optional (the server checks the Google ID token signature and audience).
- **Staff back office** (our own team): separate staff sessions, a second step is required for every staff call by
  default, and staff roles decide what each person may open. A non-staff person gets "not found" for staff addresses.
- **Password reset and e-mail verification links** are single-use and expire (2 hours and 48 hours).
- **Throttles** limit tries per address on sign-in (20 a minute), registration, forgot-password, reset-password, invite
  accept, Google sign-in and the public forms (`ILAF_THROTTLE_RATES` in `backend/ilaf/settings.py`). Throttle counters
  are shared between server processes when `REDIS_URL` is set; without it each process counts alone.

## 2. Access control

- **Workspaces**: every card, lead, order, event and setting belongs to a workspace (personal or company). Every query
  is scoped by the workspace the signed-in person belongs to. A test suite covers cross-workspace access.
- **Roles**: owner, admin, employee. Owners and admins manage the company; an employee only works on their own card.
  Company owners and admins can give one employee extra permissions (a short list of named flags); nothing is given by
  default. Suspended and removed members lose access.
- **Plan feature gate**: paid features (for example the public API, CRM connections, custom domains, analytics depth)
  are checked on the server from the workspace plan, not only hidden in the web app. A card whose plan is not active
  shows a "temporarily unavailable" page to visitors.
- **Staff feature switches** let our team turn a feature off for everyone or for one company.
- **API keys** (company public API) are shown once when made; only the SHA-256 hash is stored. Keys can be revoked.
  Write calls support idempotency keys so a retry does not repeat the action.

## 3. Personal data we keep

| Area | What is stored | Notes |
|---|---|---|
| Account | name, e-mail, password hash, language, security log | Account e-mail is not shown on a card unless the owner adds it as a button. |
| Cards | the text, photos and links the owner puts on the card | A card is public only when published and the plan is live. A draft is "not found". |
| Leads | what a visitor typed into a card form (name, e-mail, phone, company, message) and the card it was sent to | Visible to that card owner and, for company cards, to people the company allows. An employee chooses whether new contacts are shared with the company. |
| Orders and bookings | what the buyer typed, items, totals | Card payments go through Stripe: card numbers never reach our servers. |
| Events and analytics | views, taps, saves, link clicks per card, with country and device type | The visitor id is a daily hash of address, browser and date mixed with a server secret; the address itself is not stored. |
| Security | masked address (not the full one) for sessions and devices | |
| Support | tickets, chat messages and files | Files are kept in a private folder (not served publicly). |

**Consent**: a visitor who sends their details through a card form is told what is sent, and the exchange form is
opt-in per card. Marketing e-mail has an unsubscribe link.

**Export and deletion** (see `backend/privacy`):
- A person can ask for an export of their data and a company owner for the company. It is built as a ZIP in private
  storage and offered through a one-time link that works 24 hours; at most 3 exports a day.
- A person can ask to delete their account and a company owner the company. Deletion starts with a 14-day grace period
  (restore link by e-mail), then the data and its files are erased by a scheduled job (`purge_deleted_accounts`).
  Companies with other members cannot be left behind silently: the owner must deal with them first.
- Every request is recorded as a data request with a 30-day answer date, so the person handling privacy can see what is
  open.

**Data, where it lives, export, erasure and retention** (updated 2026-12-20; the rules are in `backend/privacy/commerce.py`
and `retention.py`, and are tested in `tests/test_privacy_stores.py`):

"Person export" is the signed-in person's own ZIP. "Shop/company export" is the ZIP of the owner of the workspace: customers,
attendees and members are the owner's data, not the signed-in person's, so they come out there (a personal workspace's shop
inside the person export under `shop/`). Buyers and attendees have no account, so they ask the shop owner, who has the
"Erase this customer's data" tool (`POST workspaces/{id}/privacy/erase-contact`, owner or admin, written to the activity log with counts only).

| Data | Where it lives | Export | Erasure / retention |
|---|---|---|---|
| Orders: name, phone, e-mail, address, note, offers consent, points used, discount, delivery | `orders.Order` | Shop/company export (`orders.json`) | Erase-contact: name "Erased", phone, e-mail, address and note blank, offers consent off, totals and items kept for accounting. Workspace deletion: deleted |
| Reviews: first name, text, rating, order link | `reviews.Review` | Shop/company export. Not in a person export: buyers have no account | Erase-contact: first name "Anonymous", title and text removed, rating kept. Workspace deletion: deleted |
| Loyalty ledger | `orders.LoyaltyEntry` | Shop/company export | Erase-contact and workspace deletion: deleted |
| Saved baskets (e-mail) | `orders.AbandonedBasket` | Shop/company export | Deleted after 14 days (`send_basket_reminders` and `purge_expired_data`), by erase-contact and by workspace deletion |
| Shop mail unsubscribe list | `orders.MailOptOut` | Count only | Stored only as a keyed hash of the address (HMAC-SHA256 with the server secret), so it keeps blocking mail after a person is erased. Kept on erase-contact (that is the point); deleted with the workspace |
| Customer labels, quick replies, broadcasts | `orders.CustomerLabel`, `QuickReply`, `Broadcast` | Shop/company export | Labels: erase-contact and workspace deletion. Quick replies and broadcasts (counts only, no addresses): workspace deletion |
| Digital download grants | `orders.DownloadGrant` | Shop/company export (details, no token, no file) | Erase-contact: revoked. Deleted 90 days after expiry (`purge_expired_data`). Workspace deletion: deleted |
| Memberships and members-only posts | `orders.Membership`, `MembershipOrder`, `MemberPost` | Shop/company export (details, no token, no file bytes) | Erase-contact: name, phone, e-mail removed and access revoked. Workspace deletion: deleted, files removed from disk |
| Product files, product pictures, members-only files | private folder and media | Not exported as bytes (they are the owner's own uploads) | Workspace deletion removes them from disk |
| Bookings | `cards.Booking` | Shop/company export | Erase-contact: anonymised. Workspace deletion: deleted |
| Event registrations: name, e-mail, phone, company, note, directory choice, check-in, reminder times | `events.EventRegistration` | Shop/company export; the attendee's own rows in the person export (matched by account e-mail) | Erase-contact: anonymised (counts, check-in and consent time kept). Workspace deletion: deleted. Reminder times stay with the registration. An account deletion does not change a company's attendee list: the organiser answers that request |
| Polls, votes, questions, question votes | `events.Poll`, `PollVote`, `Question`, `QuestionVote` | Shop/company export | Erase-contact: the question text is removed, votes stay as anonymous counts. Workspace deletion: deleted |
| Leads and scanned contacts, with where and when we met and the position | `leads.Lead` | Person export and company export (including `met_place`, `met_lat`, `met_lng`, `met_at`: the owner's own data) | Erase-contact: matching leads deleted (an employee's own contacts are theirs, not the company's). Workspace and account deletion: deleted |
| Referral code, who invited whom, rewards | `accounts.User`, `ReferralReward` | Person export (code, who invited you, first names and status of people you invited) | Account deletion: code removed, other people's `referred_by` cleared, reward rows kept so counts stay |
| Verified badge and verification links | `accounts.User`, `EmailVerificationToken` | Person export (status, links sent, no tokens) | Account deletion: deleted |
| Partnership proposals sent and received | `partnerships.PartnershipProposal` | Person export (the other person's first name only) | Account deletion: deleted on both sides |
| Single sign-on link of a person | `workspaces.SsoIdentity` | Person export (company, provider, first and last seen; not the provider's subject id) | Account deletion: deleted |
| Single sign-on setup and its encrypted client secret | `workspaces.SsoConnection` | Company export without the secret | Workspace deletion: deleted with the secret. Sign-in attempts in flight: 1 hour (`purge_expired_data`) |
| Billing profile (legal name, address, tax id) and invoices | `billing.BillingProfile`, `Payment` | Person export (workspaces you own) and company export | Kept after account or workspace deletion: invoice numbers, amounts, VAT and the buyer details printed on them must be retained for tax and accounting rules. Only staff and the owner of the emptied workspace row can reach them. Purging them after the legal period is a separate decision (not automated) |
| Team seat and extra access (`permissions`) | `workspaces.Member` | Person export (`workspaces.json`) and company export (`team.json`) | Account deletion: seat removed. Workspace deletion: all seats removed |
| E-mail alert switches | `notify.AlertPreference` | Person export | Account and workspace deletion: deleted |
| People network | `network.*` | Person export (`network.json`) | Account deletion (see network erase) |

## 4. Transport and headers

- Production runs behind a reverse proxy (nginx or Caddy config in `deploy/`) with HTTPS. With `HTTPS_ONLY=true` Django
  redirects http to https (except the health check), sends HSTS (one year by default), and marks session and CSRF
  cookies `Secure`. Starting with that setting on while debug or free-plan switches are on is refused.
- Headers set by the API: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy:
  strict-origin-when-cross-origin`; nginx adds `Permissions-Policy` (camera, microphone, geolocation, payment off).
  Uploaded files are served as downloads with `nosniff` and a restrictive policy.
- Forwarded address headers are only trusted from the proxy addresses listed in `TRUSTED_PROXY_IPS`.
- CORS: public card endpoints are open (they are public); everything else allows only the configured web origins.
- Company design packs run in a sandboxed frame, so a design file cannot reach the site's cookies or storage.
- Uploaded pictures are re-encoded and size-limited; request bodies of public forms are size-limited.

## 5. Audit logs

- **Company activity log**: every admin action in a company workspace (invites, role changes, card changes, publishing,
  suspensions, settings) is written with who, what and when. Owners and admins can read it.
- **Staff audit log**: every write by our staff in the back office is recorded (who, role, action, target, masked
  address). The table refuses edits to existing rows. In tests an unlabelled write fails.
- **Account security log**: each person sees their own two-step, device and sign-in events.
- Every API request gets an id (`X-Request-ID`) that appears in the log lines, so one event can be traced.

## 6. Backups, health and recovery

- `deploy/backup_db.sh`: nightly database dump, checked by reading it back, 14 days kept, with an optional copy to a
  remote bucket (set `BACKUP_REMOTE`). A failed backup stops a deployment.
- `deploy/backup_media.sh`: weekly backup of uploaded pictures, 4 weeks kept.
- `deploy/restore_drill.sh` restores the newest dump into a scratch database to prove it works. Run it on a schedule you
  set; we have not published a restore-time promise.
- `/health` (public, shows only ok/not ok) and a deeper health check protected by `HEALTH_TOKEN` (database, cache,
  storage, webhook queue, late jobs). `deploy/check_bench.sh` and `deploy/alert_down.sh` check the server and can alert.
- Scheduled jobs (cron file in `deploy/cron`) include webhook delivery, data-export clean-up, account purge, token clean-up
  and weekly reports.
- Optional error reporting with Sentry when `SENTRY_DSN` is set; personal data sending is off (`send_default_pii=False`).

## 7. Abuse and spam controls

- Public lead and meeting forms: a hidden honeypot field, a minimum time between opening and sending the form, a cap
  per address per card per hour, and per-address throttles.
- Throttles on every public endpoint group and on sign-in (section 1); the wallet pass endpoints have their own scope.
- Review, loyalty, discount and basket endpoints have their own tight limits.
- Visitors can report a card (public report form, throttled to 5 an hour); staff can suspend a card or a company from the back office.
- Custom domains are checked for DNS ownership before they serve a card.

## 8. Webhooks and API

- **Outgoing webhooks** (lead events to a company's address): signed with `X-BENCH-Signature: sha256=<hex>`, the
  HMAC-SHA256 of `<timestamp>.<body>` with the endpoint secret, plus `X-BENCH-Timestamp` so the receiver can refuse old
  requests. Receivers must be public https addresses: the name is looked up, every address must be public (no private,
  loopback or link-local), the connection goes to the checked address, redirects are not followed, the wait is 5
  seconds. Failures are retried with growing gaps, then the endpoint is switched off and the admins are told.
- **Incoming Stripe webhooks** are verified with `STRIPE_WEBHOOK_SECRET`.
- **Public API** uses company API keys (section 2), is throttled, and has a published spec.

## 9. Services the code connects to

Only these exist in the code. Most are optional and off until configured.

| Service | Used for | Data sent |
|---|---|---|
| Stripe | paying for plans and (when on) shop orders | buyer e-mail, amount, plan or order reference |
| Google Sign-In | optional sign in | Google ID token checked on our server |
| Google Wallet | optional "Add to Google Wallet" | the card name, title, company and card link on the pass |
| Apple Wallet | optional "Add to Apple Wallet" | the same, in a pass file made on our server (nothing is sent to Apple until the person adds it) |
| E-mail (SMTP) | account, invite, lead and report e-mails | recipient and message; the provider is whichever SMTP host the company configures |
| CRM connectors (HubSpot, Salesforce, Zoho CRM) | optional lead sync, started by the company | leads the company chooses to sync; access tokens are stored encrypted (`CRM_ENCRYPTION_KEY`) |
| Support mailbox (IMAP) | reading support e-mail into tickets | the support inbox |
| Sentry | optional error reports | error details without personal data by default |
| Object storage (S3-compatible) | optional storage of pictures | uploaded files |

## 10. Incident response (template: fill in)

Fill in the names and numbers before you rely on this. Nothing below is automatic.

1. **Who is on call**: _name, phone, backup person_.
2. **Report**: staff or customers write to _security contact address_ ; whoever receives it opens an incident note with
   time, who reported it and what was seen.
3. **Contain**: _what we do first_ (examples the system supports: suspend a card or company from the back office; switch
   a feature off with a staff feature switch; revoke an API key; change `JWT_SIGNING_KEY` to sign everybody out; rotate
   `SECRET_KEY`, Stripe and SMTP keys).
4. **Assess**: which data and which people were touched (use the staff audit log, company activity log, request ids and
   server logs).
5. **Fix and recover**: patch, deploy with `deploy/deploy.sh`, restore from backup if data was damaged
   (`README-DEPLOY.md`, "How to restore a backup").
6. **Tell people**: _who decides_, _how fast_ (check the law that applies to you; many rules require a notice to the
   authority and affected people within days), _the wording_.
7. **Learn**: write what happened, what changed, and add a test or a check.

## 11. What we do not have yet

Be honest with customers about these:

- No independent penetration test of the application has been done.
- No SOC 2 report and no ISO 27001 certificate. We have not started either.
- No formal bug bounty or published vulnerability disclosure program (the web security page shows a contact address when one is configured).
- Not every endpoint has been load or abuse tested; there is no production traffic test on record.
- The authenticator secret of 2-step verification is stored in the database as text (not encrypted separately); protect
  the database and its backups.
- Backups are on the server unless `BACKUP_REMOTE` is set; there is no promised restore time and no tested
  disaster-recovery site.
- No web application firewall is included; a proxy such as Cloudflare in front is recommended.
- No data-residency choice: data lives where the company deploys the server.
- No automatic security scanning pipeline for dependencies beyond the Dependabot configuration in the repository.
- Incident response is a template, not a tested exercise.
