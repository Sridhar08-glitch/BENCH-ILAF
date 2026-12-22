// The referral programme on the web side: keeping the code from a share link until the person signs up, and the share texts.
// Pure helpers (storage is passed in) so they are tested without a browser.

export const REF_KEY = "bench_ref";
const CODE_RE = /^[A-Za-z0-9]{4,12}$/;

/** The referral code in a "?ref=" value, upper case, or null when it is missing or not shaped like a code. */
export function cleanRef(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  return CODE_RE.test(v) ? v.toUpperCase() : null;
}

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Remember a code from the address for this browser (it must survive a Google redirect and a page reload). */
export function rememberRef(store: Store | null, value: string | null | undefined): string | null {
  const code = cleanRef(value);
  if (code && store) {
    try {
      store.setItem(REF_KEY, code);
    } catch {
      /* private mode: the code in the address still works for this visit */
    }
  }
  return code;
}

/** The code to send at sign-up: the one in the address, else the one remembered earlier. */
export function activeRef(store: Store | null, fromAddress: string | null | undefined): string | null {
  const now = rememberRef(store, fromAddress);
  if (now) return now;
  try {
    return cleanRef(store?.getItem(REF_KEY));
  } catch {
    return null;
  }
}

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** The message sent with the link: the template has a {link} place. */
export function shareText(template: string, link: string): string {
  return template.replace("{link}", link);
}
