// The screens and key settings the Ctrl+K search can open, and the matching of what the person types. Pure, so it is tested on its own.
// A destination is listed only when this person may open it (role, company or personal workspace, flags); a screen that needs an
// Enterprise feature is listed with `lock`, and the palette shows the lock and the plan hint instead of hiding it.
import { tk, type MessageKey } from "@/lib/i18n";
import { hrefVisible } from "@/lib/planFeatures";
import type { EnterpriseFeature } from "@/lib/types";

export interface Destination {
  id: string;
  href: string;
  label: MessageKey;
  /** The screen the destination lives in (shown after the name, as a trail). */
  where: MessageKey | null;
  /** Plain words in the person's language that should find this destination (never shown). */
  words: MessageKey;
  icon: string;
  lock?: EnterpriseFeature;
}

export interface PaletteInput {
  isManager: boolean;
  isCompany: boolean;
  directory: boolean;
  customDesigns: boolean;
  orders?: boolean;
  bookings?: boolean;
  network?: boolean;
  marketplace?: boolean;
  homeBusiness?: boolean;
  customers?: boolean;
  restaurant?: boolean;
  /** The plan's feature keys: a destination whose feature is missing is not listed. undefined (loading, or none sent): all are listed. */
  features?: readonly string[];
}

const d = (id: string, href: string, label: MessageKey, where: MessageKey | null, words: MessageKey, icon: string, lock?: EnterpriseFeature): Destination => ({ id, href, label, where, words, icon, lock });

/** Every destination this person can open, in the order they are suggested. */
export function destinations(input: PaletteInput): Destination[] {
  const { isManager, isCompany } = input;
  const out: Destination[] = [];
  if (isManager) out.push(d("home", "/app", tk("shell.navHome"), null, tk("shell.kwHome"), "home"));
  out.push(d("cards", "/app/cards", isManager ? tk("shell.navCards") : tk("shell.navMyCard"), null, tk("shell.kwCards"), "card"));
  if (isManager && isCompany) {
    out.push(d("people", "/app/people", tk("shell.navPeople"), null, tk("shell.kwPeople"), "users"));
    out.push(d("invite", "/app/people?invite=1", tk("shell.palInvite"), tk("shell.navPeople"), tk("shell.kwInvite"), "plus"));
    out.push(d("departments", "/app/people?view=departments", tk("shell.navDepartments"), tk("shell.navPeople"), tk("shell.kwDepartments"), "users", "departments"));
    out.push(d("approvals", "/app#needs-you", tk("shell.palApprovals"), tk("shell.navHome"), tk("shell.kwApprovals"), "shield"));
    out.push(d("brand", "/app/brand", tk("shell.navBrandCenter"), null, tk("shell.kwBrand"), "brand"));
    out.push(d("look", "/app/brand?tab=look", tk("shell.palLook"), tk("shell.navBrandCenter"), tk("shell.kwLook"), "palette"));
    out.push(d("domain", "/app/brand?tab=domain", tk("shell.palDomain"), tk("shell.navBrandCenter"), tk("shell.kwDomain"), "globe", "custom_domain"));
    out.push(d("rules", "/app/brand?tab=rules", tk("shell.navFields"), tk("shell.navBrandCenter"), tk("shell.kwRules"), "lock", "field_rules"));
    if (input.customDesigns) out.push(d("templates", "/app/brand?tab=templates", tk("designs.nav"), tk("shell.navBrandCenter"), tk("shell.kwTemplates"), "palette"));
    if (input.directory) out.push(d("directory", "/app/directory", tk("shell.navDirectory"), null, tk("shell.kwDirectory"), "globe", "directory"));
  }
  out.push(d("share", "/app/share", tk("shell.navShare"), null, tk("shell.kwShare"), "share"));
  if (isManager) {
    out.push(d("hub", "/app/ecosystem", tk("network.hubTitle"), null, tk("shell.kwHub"), "globe"));
    out.push(d("events", "/app/events", tk("network.evTitle"), tk("shell.navNetwork"), tk("network.kwEvents"), "clock"));
  }
  if (input.marketplace === true) out.push(d("marketplace", "/app/marketplace", tk("shell.navMarketplace"), tk("shell.navNetwork"), tk("shell.kwMarketplace"), "globe"));
  if (input.network === true) {
    out.push(d("network", "/app/network", tk("network.mineTitle"), tk("shell.navNetwork"), tk("shell.kwNetwork"), "users"));
    out.push(d("discover", "/app/discover", tk("network.palDiscover"), tk("shell.navNetwork"), tk("network.kwDiscover"), "search"));
    out.push(d("messages", "/app/network?tab=messages", tk("network.palMessages"), tk("shell.navNetwork"), tk("network.kwMessages"), "chat"));
    out.push(d("partnerships", "/app/partnerships", tk("network.ptTitle"), tk("shell.navNetwork"), tk("network.kwPartnerships"), "users"));
  }
  out.push(d("signature", "/app/share/signature", tk("shell.navSignature"), tk("shell.navShare"), tk("shell.kwSignature"), "mail"));
  out.push(d("contacts", "/app/contacts", isManager ? tk("shell.navContacts") : tk("shell.navMyContacts"), null, tk("shell.kwContacts"), "adduser"));
  out.push(d("scan", "/app/contacts/scan", tk("shell.navScan"), tk("shell.navContacts"), tk("shell.kwScan"), "scan"));
  if (isManager && input.homeBusiness) out.push(d("products", "/app/products", tk("shell.navProducts"), null, tk("shell.kwProducts"), "gem"));
  if (input.orders !== false) out.push(d("orders", "/app/orders", tk("commerce.navOrders"), tk("shell.navStore"), tk("shell.kwOrders"), "gem"));
  if (isManager && input.restaurant) out.push(d("kitchen", "/app/kitchen", tk("commerce.ktNav"), tk("shell.navStore"), tk("commerce.ktKw"), "utensils"));
  if (isManager && input.restaurant) out.push(d("tables", "/app/products/tables", tk("commerce.tbNav"), tk("shell.navProducts"), tk("commerce.tbKw"), "qr"));
  if (isManager && (input.homeBusiness || input.customers)) out.push(d("customers", "/app/customers", tk("commerce.navCustomers"), tk("shell.navStore"), tk("commerce.kwCustomers"), "users"));
  if (isManager && (input.homeBusiness || input.customers)) out.push(d("reviews", "/app/reviews", tk("commerce.rvNav"), tk("shell.navStore"), tk("commerce.rvKw"), "star"));
  if (isManager && (input.homeBusiness || input.customers)) out.push(d("members", "/app/members", tk("commerce.mbNav"), tk("shell.navStore"), tk("commerce.mbKw"), "crown"));
  if (input.bookings !== false) out.push(d("bookings", "/app/bookings", tk("commerce.navBookings"), null, tk("shell.kwBookings"), "clock"));
  if (isManager) out.push(d("analytics", "/app/analytics", tk("shell.navAnalytics"), null, tk("shell.kwAnalytics"), "chart"));
  if (isManager && isCompany) out.push(d("activity", "/app/activity", tk("shell.navActivity"), null, tk("shell.kwActivity"), "clock", "activity_log"));
  if (isManager) out.push(d("billing", "/app/billing", tk("shell.navBilling"), null, tk("shell.kwBilling"), "crown"));
  out.push(d("settings", "/app/settings", tk("shell.navSettings"), null, tk("shell.kwSettings"), "settings"));
  // the settings people look for by name, each at its own tab or heading
  if (isManager && isCompany) {
    out.push(d("logo", "/app/brand?tab=look", tk("shell.palLogo"), tk("shell.navBrandCenter"), tk("shell.kwLogo"), "brand"));
    out.push(d("colours", "/app/brand?tab=look", tk("shell.palColours"), tk("shell.navBrandCenter"), tk("shell.kwColours"), "palette"));
  }
  out.push(d("cardstyle", isManager && isCompany ? "/app/brand?tab=look" : "/app/cards", tk("shell.palCardStyle"), isManager && isCompany ? tk("shell.navBrandCenter") : tk("shell.navCards"), tk("shell.kwCardStyle"), "card"));
  out.push(d("twofactor", "/app/settings/security#2fa-h", tk("shell.palTwoFactor"), tk("shell.navSettings"), tk("shell.kwTwoFactor"), "shield"));
  out.push(d("devices", "/app/settings/devices", tk("shell.palDevices"), tk("shell.navSettings"), tk("shell.kwDevices"), "phone"));
  out.push(d("language", "/app/settings#lang-h", tk("shell.palLanguage"), tk("shell.navSettings"), tk("shell.kwLanguage"), "globe"));
  out.push(d("notifications", "/app/settings/notifications", tk("shell.palNotifications"), tk("shell.navSettings"), tk("shell.kwNotifications"), "bell"));
  out.push(d("integrations", "/app/settings/integrations", tk("shell.palIntegrations"), tk("shell.navSettings"), tk("shell.kwIntegrations"), "link"));
  out.push(d("apikeys", "/app/settings/developers", tk("shell.palApiKeys"), tk("shell.navSettings"), tk("shell.kwApiKeys"), "lock"));
  out.push(d("export", "/app/settings/privacy#exp-me", tk("shell.palExport"), tk("shell.navSettings"), tk("shell.kwExport"), "download"));
  out.push(d("delete", "/app/settings/privacy#del-me", tk("shell.palDelete"), tk("shell.navSettings"), tk("shell.kwDelete"), "trash"));
  out.push(d("signin", "/app/settings/sign-in", tk("settings.signInMethods"), tk("shell.navSettings"), tk("shell.kwSignIn"), "lock"));
  out.push(d("referrals", "/app/referrals", tk("referral.nav"), tk("shell.navSettings"), tk("referral.keywords"), "gem"));
  out.push(d("privacy", "/app/settings/privacy", tk("settings.privacyData"), tk("shell.navSettings"), tk("shell.kwPrivacy"), "shield"));
  if (isManager && isCompany) out.push(d("verified", "/app/settings/company", tk("shell.palVerifiedDomain"), tk("shell.navSettings"), tk("shell.kwVerified"), "shield"));
  return out.filter((x) => hrefVisible(x.href, input.features));
}

/** Lower case, accents and Arabic marks removed, so "Café" finds "cafe" and a vowelled Arabic word finds its plain spelling. */
export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ًͯ-ٰٟـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .toLowerCase();
}

export interface Match {
  dest: Destination;
  /** Higher is better; 0 means the empty query (the suggested order). */
  score: number;
}

/**
 * The destinations that fit the words typed, best first. Every word must appear in the name, the trail or the hidden words.
 * A name that starts with a word scores most, then a name that contains it, then the trail, then the hidden words.
 * An empty query gives the suggested list in its own order.
 */
export function matchDestinations(list: Destination[], query: string, t: (key: MessageKey) => string): Match[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return list.map((dest) => ({ dest, score: 0 }));
  const out: Match[] = [];
  list.forEach((dest, order) => {
    const name = fold(t(dest.label));
    const trail = dest.where ? fold(t(dest.where)) : "";
    const hidden = fold(t(dest.words));
    let score = 0;
    for (const w of words) {
      if (name.startsWith(w)) score += 6;
      else if (name.split(/\s+/).some((n) => n.startsWith(w))) score += 5;
      else if (name.includes(w)) score += 4;
      else if (trail.includes(w)) score += 2;
      else if (hidden.includes(w)) score += 1;
      else return;
    }
    out.push({ dest, score: score * 100 - order });
  });
  return out.sort((a, b) => b.score - a.score);
}
