# Zapier app for the public API

This folder is a Zapier Platform CLI v15 project. It connects Zapier to your company through the public API
(`/api/public/v1`). It uses an API key, so it works for Enterprise companies that can make API keys.

## What it does

Triggers (start a Zap):

| Trigger | When it fires | API event |
| --- | --- | --- |
| New Contact | someone shares details or a contact is added | `lead.created` |
| New Order | a customer places an order | `order.created` |
| Order Status Changed | an order gets a new status | `order.status_changed` |
| New Event Registration | someone registers for an event | `event.registered` |

Actions (do something): **Create Contact** (`POST /leads`) and **Update Order Status** (`POST /orders/{id}/status`).
Searches: **Find Contact** (by email) and **Find Order** (by order number).

Triggers use REST hooks: when a Zap is turned on, Zapier calls `POST /hooks`; when it is turned off, `DELETE /hooks/{id}`.
If hooks are not possible, the same triggers fall back to polling the list endpoints (`/leads`, `/orders`,
`/event-registrations`, newest first, up to 100 items).

## The API key

In the app: Settings > Developers > New key. Tick these permissions: `leads:read`, `leads:write`, `orders:read`,
`orders:write`, `events:read`. Copy the key when it is shown (it is shown once). Zapier asks for it when you connect.

## One time set up

You need Node 18 or newer and a Zapier account (free is enough to build a private app).

```
cd integrations/zapier
npm install
npx zapier login
```

## Env: BASE_URL

The app reads `BASE_URL`: the public API address of your server, with no slash at the end. Example:

```
https://api.your-company.com/api/public/v1
```

Set it on Zapier (once per version you push):

```
npx zapier env:set 1.0.0 BASE_URL=https://api.your-company.com/api/public/v1
```

For local tests you can also put `BASE_URL=http://localhost:8000/api/public/v1` in a `.env` file here.
The server must be reachable from the internet for Zapier (not localhost), and https.

## Validate, register, push

```
npx zapier validate        # checks the app definition
npx zapier register "Your App Name"   # first time only: creates the app on Zapier and writes .zapierapprc
npx zapier push            # uploads this version
npx zapier env:set 1.0.0 BASE_URL=https://api.your-company.com/api/public/v1
npx zapier invite you@your-company.com   # lets a person try the private app
```

Open Zapier, make a Zap, choose your app, connect with the API key and test each trigger. A private app can be used
by the people you invite. To make it public, run `npx zapier promote 1.0.0` and follow Zapier's review.

## Tests

No network and no install needed:

```
node --test integrations/zapier
```

## Change the app

* Triggers live in `triggers/`, actions in `creates/`, searches in `searches/`.
* The sample data in `samples/samples.js` must look like `GET /hooks/sample/{event}`.
* After a change: run the tests, `npx zapier validate`, bump `version` in `package.json`, `npx zapier push`.
* Create Contact and Update Order Status send an `Idempotency-Key` made from the inputs, so a retry never adds the same
  contact twice. The same contact sent again within 24 hours returns the first answer.
