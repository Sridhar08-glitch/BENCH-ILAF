# Company designs: runtime and rules

A company design is one self-contained HTML file, `web/public/company-packs/<slug>/<key>.html`. The app shows it in a
sandboxed iframe on the card page and gives it the card's data with `postMessage`. The design is only a skin: it never
reads the page, never makes its own links, and works with 2 to 10 contacts.

## Files

```
web/public/company-packs/
  _runtime/bench-card.js   the bridge every design includes (do not copy it, include it)
  _runtime/example.html    the smallest working design (a starting point; copy it to <slug>/<key>.html and change the file path of the script to ../_runtime/bench-card.js)
  _runtime/harness.html    test page: open /company-packs/_runtime/harness.html?src=../<slug>/<key>.html
  <slug>/logo.svg
  <slug>/<key>.html
```

## How the frame runs

```html
<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-top-navigation-by-user-activation"
        referrerpolicy="no-referrer" loading="lazy">
```

There is no `allow-same-origin`: the design has an opaque origin, so it cannot read cookies, local storage, the parent page
or the API. It can run scripts, load Google Fonts and images, and ask the parent to open a link.

1. The design loads and `bench-card.js` posts `{type: 'bench:ready'}` to the parent.
2. The parent posts `{type: 'bench:data', data}` (the object below). It posts again when the owner edits the card.
3. A click is sent back as `{type: 'bench:open', id}` (a contact id, or `'cta'`) or `{type: 'bench:save'}`.
4. The parent only follows ids it gave out. A link the design invents is ignored. The parent counts the click, then opens it.
   Also sent by the runtime: `{type: 'bench:size', height}` (the page's full height, so the editor can show the whole card).
   The parent may send `{type: 'bench:replay'}` (a thumbnail coming into view): the runtime scrolls to the top and calls your
   `BenchCard.ready` callbacks again with the same data, so the design starts its opening from the beginning.
5. If the file is missing or no `bench:ready` comes within about 4 seconds, the app shows the normal card instead.

Opened directly (not in the app) or when no parent answers within 1.5 seconds, `bench-card.js` uses built-in sample data
(Layla, an Arabic name, 6 contacts), so a design can be built and checked on its own.

## Data (`BenchCard.data`)

```
{
  v: 1,
  locale: 'en' | 'ar',  dir: 'ltr' | 'rtl',
  name, nameAr ('' when none), title, company,
  photoUrl ('' when none, otherwise an absolute http(s) address),
  logoUrl  (the company's logo, absolute, or ''),
  colors: { primary, secondary, accent, ink },   // hex values
  brand:  { primary, secondary, accent, ink },   // the same four colours, also set as CSS variables
  contacts: [ { id, kind, label, value, href } ],  // 0 to 10, in the card's order
  primaryCta: { label, href } | null,              // the main button; id 'cta'
  save: { label, href }                            // the contact file; BenchCard.save()
}
```

`kind` is one of: `call whatsapp email website maps linkedin instagram x facebook youtube tiktok telegram other`.
`label` is the owner's own text or a default in the card's language. `value` is what to show (a number, an address).
`href` is always a safe link of the card (`tel:`, `mailto:`, `https:`...), or `#meeting-request` for the card's own meeting form.

Any field can be empty: no photo, no logo, no `nameAr`, no title, no main button, no contacts.

## `window.BenchCard`

| Member | What it does |
| --- | --- |
| `BenchCard.data` | The latest data (or the sample). |
| `BenchCard.ready(cb)` | Calls `cb(data)` now if the data is here and the document is parsed, and again on every update. Draw everything inside it and clear what you drew before. |
| `BenchCard.open(id)` | Asks the parent to open a contact (`'c0'`...) or the main button (`'cta'`). |
| `BenchCard.save()` | Asks the parent to save the contact. |
| `BenchCard.contacts()` | `data.contacts` (an empty list when there is no data). |
| `BenchCard.t(en, ar)` | The English or the Arabic text for `data.locale`. |
| `BenchCard.el(tag, attrs, text)` | Builds an element. `text` goes in with `textContent`; attributes starting with `on` are dropped. |
| `BenchCard.link(contact)` | An `<a class="bc-link" data-kind>` with the contact's real `href` (it works as a normal link even if scripts fail) and a click that calls `open(id)`. |

Also set on `<html>` for you: `lang`, `dir`, and the CSS variables `--brand-primary`, `--brand-secondary`, `--brand-accent`, `--brand-ink`.

## Rules for a design file (what a converter must do)

1. One self-contained HTML file per design: inline CSS, inline SVG, the one `<script src="../_runtime/bench-card.js"></script>` and your own inline script. The logo is `../<slug>/logo.svg` or `data.logoUrl`.
2. Render only from `BenchCard` data. No text from a sample design stays in the file. No hard-coded names, numbers or links.
3. Put text in with `textContent` (`BenchCard.el`). Never `innerHTML` with contact text: values are the owner's words.
4. Support 2 to 10 contacts and missing fields. Long names and long labels wrap or shorten with `text-overflow`, they never break the layout. Test with the harness buttons (2, 6, 10, no photo, no main button, very long name).
5. Arabic and right to left come from `data.dir`: use logical CSS (`margin-inline-start`, `inset-inline-end`, `text-align: start`) and flip arrows and chevrons. Use `BenchCard.t(en, ar)` for the few fixed words. Test with the harness Arabic button.
6. Keep a permanent direct-action row: the main actions (call, WhatsApp, email, save) must be tappable at all times, whatever animation the design plays. Every contact must be reachable, also when the design is a carousel or a stack.
7. Tap targets are at least 44 px. Text contrast is at least 4.5 to 1 on its background. Respect `prefers-reduced-motion`.
8. No network except Google Fonts (and images that come from `data`). No `fetch`, no `XMLHttpRequest`, no analytics, no cookies, no `localStorage`, no `window.top`, no `parent.postMessage` of your own.
9. The page fills the frame: `html, body { height: 100%; margin: 0 }`. It is a phone-sized page (about 390 by 780 and taller); it may scroll inside the frame.
10. Under 150 KB per file, fonts excluded.

## Testing without signing in

Serve `web/public` (the app's dev server does) and open
`/company-packs/_runtime/harness.html?src=../<slug>/<key>.html`. The buttons switch 2, 6 or 10 contacts, English or
Arabic, and the missing-field cases. The log shows each `bench:*` message the design sent.
