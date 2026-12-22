// The sidebar and bottom-bar items of the signed-in app, as plain data, so the rules (who sees what) can be tested without a screen.
// Shell.tsx draws what this file returns; palette.ts lists the same screens (and some settings inside them) for the Ctrl+K search.
import { tk, type MessageKey } from "@/lib/i18n";
import { hrefVisible } from "@/lib/planFeatures";
import type { AccessFlag, EnterpriseFeature } from "@/lib/types";

export type NavGroupId = "work" | "sales" | "brand" | "insights" | "account";

export interface NavItem {
  href: string;
  /** The name in the sidebar and in the "more" panel. */
  label: MessageKey;
  /** The short name under the icon in the phone bar. */
  bar: MessageKey;
  icon: string;
  /** The heading the item sits under in the sidebar (null: no heading, as for employees). */
  group: NavGroupId | null;
  /** An Enterprise feature: the item stays in the menu with a lock when the plan lacks it, and its page explains. */
  lock?: EnterpriseFeature;
  /** Switched off by the product team (a flag) or shown only once the person sells or takes bookings. */
  hiddenBy?: "directory" | "orders" | "bookings" | "network" | "marketplace";
  /** The Brand center badge counts approvals and custom-design requests that wait for the owner. */
  badge?: "brand" | "network";
  /** Other paths that belong to this item: it stays highlighted there (old routes and detail pages). */
  alsoActive?: string[];
}

export interface NavInput {
  isManager: boolean;
  isCompany: boolean;
  /** The "directory" flag of the company. */
  directory: boolean;
  /** undefined while unknown: the item shows until the app learns the person has no shop or no booking page. */
  orders?: boolean;
  bookings?: boolean;
  /** The "network" flag (Discover, Connect, Chat): off unless the product team switched it on. */
  network?: boolean;
  /** The "marketplace" flag: browsing shops inside the app. Open to everyone signed in, on any plan; off unless the product team switched it on. */
  marketplace?: boolean;
  /** A home business account: its products get their own screen. */
  homeBusiness?: boolean;
  /** A manager whose plan has the store feature and who sells: the Customers screen (always there for a home business). */
  customers?: boolean;
  /** A manager whose plan has the store feature and who runs a restaurant or cafe card: the Kitchen board. */
  restaurant?: boolean;
  /** The extra access an employee of a company was given; each flag adds its screen to the employee's menu. */
  permissions?: AccessFlag[];
  /** The plan's feature keys (store, events, team ...): an entry whose feature is missing is left out. undefined (loading, or none sent): all show. */
  features?: readonly string[];
}

const GROUP_LABEL: Record<NavGroupId, MessageKey> = {
  work: tk("shell.groupWork"),
  sales: tk("shell.groupSales"),
  brand: tk("shell.groupBrand"),
  insights: tk("shell.groupInsights"),
  account: tk("shell.groupAccount"),
};

export const groupLabel = (id: NavGroupId): MessageKey => GROUP_LABEL[id];

/**
 * The items this person sees, in order. Company owners and admins get the full set in five groups; a manager of a personal
 * workspace the same without the company screens; an employee only their card, Share, contacts and settings.
 */
export function navItems(input: NavInput): NavItem[] {
  const { isManager, isCompany } = input;
  const items: NavItem[] = isManager
    ? [
        { href: "/app", label: tk("shell.navHome"), bar: tk("shell.barHome"), icon: "home", group: "work" },
        { href: "/app/cards", label: tk("shell.navCards"), bar: tk("shell.barCards"), icon: "card", group: "work" },
        ...(isCompany ? [{ href: "/app/people", label: tk("shell.navPeople"), bar: tk("shell.barPeople"), icon: "users", group: "work" as const, alsoActive: ["/app/team", "/app/departments"] }] : []),
        { href: "/app/share", label: tk("shell.navShare"), bar: tk("shell.barShare"), icon: "share", group: "work" },
        { href: "/app/ecosystem", label: tk("shell.navHub"), bar: tk("shell.barHub"), icon: "globe", group: "work", alsoActive: ["/app/events", "/app/partnerships"] },
        { href: "/app/network", label: tk("shell.navNetwork"), bar: tk("shell.barNetwork"), icon: "users", group: "work", hiddenBy: "network", badge: "network", alsoActive: ["/app/discover"] },
        { href: "/app/marketplace", label: tk("shell.navMarketplace"), bar: tk("shell.barMarketplace"), icon: "globe", group: "work", hiddenBy: "marketplace" },
        { href: "/app/contacts", label: tk("shell.navContacts"), bar: tk("shell.barContacts"), icon: "adduser", group: "sales" },
        { href: "/app/orders", label: tk("commerce.navOrders"), bar: tk("commerce.barOrders"), icon: "gem", group: "sales", hiddenBy: "orders" },
        { href: "/app/bookings", label: tk("commerce.navBookings"), bar: tk("commerce.barBookings"), icon: "clock", group: "sales", hiddenBy: "bookings" },
      ]
    : [
        { href: "/app/cards", label: tk("shell.navMyCard"), bar: tk("shell.barCard"), icon: "card", group: null },
        { href: "/app/share", label: tk("shell.navShare"), bar: tk("shell.barShare"), icon: "share", group: null },
        { href: "/app/network", label: tk("shell.navNetwork"), bar: tk("shell.barNetwork"), icon: "users", group: null, hiddenBy: "network", badge: "network", alsoActive: ["/app/discover"] },
        { href: "/app/marketplace", label: tk("shell.navMarketplace"), bar: tk("shell.barMarketplace"), icon: "globe", group: null, hiddenBy: "marketplace" },
        { href: "/app/contacts", label: tk("shell.navMyContacts"), bar: tk("shell.barContacts"), icon: "adduser", group: null },
        { href: "/app/orders", label: tk("commerce.navOrders"), bar: tk("commerce.barOrders"), icon: "gem", group: null, hiddenBy: "orders" },
        { href: "/app/bookings", label: tk("commerce.navBookings"), bar: tk("commerce.barBookings"), icon: "clock", group: null, hiddenBy: "bookings" },
      ];
  if (isManager && input.homeBusiness) {
    const at = items.findIndex((n) => n.href === "/app/orders");
    items.splice(at < 0 ? items.length : at, 0, { href: "/app/products", label: tk("shell.navProducts"), bar: tk("shell.barProducts"), icon: "gem", group: "sales" });
  }
  if (isManager && (input.homeBusiness || input.customers)) {
    const at = items.findIndex((n) => n.href === "/app/orders");
    items.splice(at < 0 ? items.length : at + 1, 0, { href: "/app/customers", label: tk("commerce.navCustomers"), bar: tk("commerce.barCustomers"), icon: "users", group: "sales" });
    const after = items.findIndex((n) => n.href === "/app/customers");
    items.splice(after + 1, 0, { href: "/app/reviews", label: tk("commerce.rvNav"), bar: tk("commerce.rvBar"), icon: "star", group: "sales" });
    items.splice(after + 2, 0, { href: "/app/members", label: tk("commerce.mbNav"), bar: tk("commerce.mbBar"), icon: "crown", group: "sales" });
  }
  if (isManager && input.restaurant) {
    const at = items.findIndex((n) => n.href === "/app/orders");
    items.splice(at < 0 ? items.length : at + 1, 0, { href: "/app/kitchen", label: tk("commerce.ktNav"), bar: tk("commerce.ktBar"), icon: "utensils", group: "sales" });
  }
  if (isManager && isCompany) {
    items.push(
      { href: "/app/brand", label: tk("shell.navBrandCenter"), bar: tk("shell.barBrand"), icon: "brand", group: "brand", badge: "brand", alsoActive: ["/app/fields", "/app/requests"] },
      { href: "/app/directory", label: tk("shell.navDirectory"), bar: tk("shell.barDirectory"), icon: "globe", group: "brand", lock: "directory", hiddenBy: "directory" },
    );
  }
  if (isManager) items.push({ href: "/app/analytics", label: tk("shell.navAnalytics"), bar: tk("shell.barStats"), icon: "chart", group: "insights" });
  if (isManager && isCompany) items.push({ href: "/app/activity", label: tk("shell.navActivity"), bar: tk("shell.barActivity"), icon: "clock", group: "insights", lock: "activity_log" });
  if (!isManager && isCompany) {
    // Extra access ticked by an owner or admin: the employee gets the matching screen, nothing more.
    const has = (f: AccessFlag) => (input.permissions ?? []).includes(f);
    if (has("manage_team")) items.push({ href: "/app/people", label: tk("shell.navPeople"), bar: tk("shell.barPeople"), icon: "users", group: null, alsoActive: ["/app/team"] });
    if (has("edit_brand")) items.push({ href: "/app/brand", label: tk("shell.navBrandCenter"), bar: tk("shell.barBrand"), icon: "brand", group: null });
    if (has("view_billing")) items.push({ href: "/app/billing", label: tk("shell.navBilling"), bar: tk("shell.barPlan"), icon: "crown", group: null });
  }
  if (isManager) items.push({ href: "/app/billing", label: tk("shell.navBilling"), bar: tk("shell.barPlan"), icon: "crown", group: "account" });
  items.push({ href: "/app/settings", label: tk("shell.navSettings"), bar: tk("shell.barSettings"), icon: "settings", group: "account" });
  items.push({ href: "/app/referrals", label: tk("referral.nav"), bar: tk("referral.bar"), icon: "star", group: "account" });
  return items.filter((n) => hrefVisible(n.href, input.features)).filter((n) => (n.hiddenBy === "directory" ? input.directory : n.hiddenBy === "orders" ? input.orders !== false : n.hiddenBy === "bookings" ? input.bookings !== false : n.hiddenBy === "network" ? input.network === true : n.hiddenBy === "marketplace" ? input.marketplace === true : true));
}

export interface NavSection {
  id: NavGroupId | null;
  label: MessageKey | null;
  items: NavItem[];
}

/** Runs of neighbouring items with the same heading. */
export function navSections(items: NavItem[]): NavSection[] {
  const out: NavSection[] = [];
  for (const item of items) {
    const last = out[out.length - 1];
    if (last && last.id === item.group) last.items.push(item);
    else out.push({ id: item.group, label: item.group ? GROUP_LABEL[item.group] : null, items: [item] });
  }
  return out;
}

/** Is this item the page the person is on? (The old routes and detail pages that moved into it count too.) */
export function isNavActive(pathname: string, item: Pick<NavItem, "href" | "alsoActive">): boolean {
  const on = (href: string) => (href === "/app" ? pathname === "/app" : pathname === href || pathname.startsWith(`${href}/`));
  return on(item.href) || (item.alsoActive ?? []).some(on);
}

/** The paths pinned to the phone bar for a manager (the rest go under "More"). */
const BAR_PINS = {
  company: ["/app", "/app/cards", "/app/people", "/app/brand"],
  personal: ["/app", "/app/cards", "/app/share", "/app/contacts"],
  homeBusiness: ["/app", "/app/cards", "/app/products", "/app/orders"],
} as const;

/** The phone bar holds up to five slots: with five items or fewer they all show; else four pinned items and "More". */
export function barSplit(items: NavItem[], input: Pick<NavInput, "isManager" | "isCompany" | "homeBusiness">): { bar: NavItem[]; more: NavItem[] } {
  if (items.length <= 5) return { bar: items, more: [] };
  if (!input.isManager) return { bar: items.slice(0, 4), more: items.slice(4) };
  const pins: readonly string[] = input.isCompany ? BAR_PINS.company : input.homeBusiness ? BAR_PINS.homeBusiness : BAR_PINS.personal;
  const bar = pins.map((p) => items.find((i) => i.href === p)).filter((i): i is NavItem => !!i);
  // A pinned screen the plan leaves out is gone: the next items take its place so the bar stays full.
  for (const i of items) if (bar.length < pins.length && !bar.includes(i)) bar.push(i);
  // A pinned screen the plan leaves out is gone: the next items take its place so the bar stays full.
  for (const i of items) if (bar.length < pins.length && !bar.includes(i)) bar.push(i);
  return { bar, more: items.filter((i) => !bar.includes(i)) };
}

/** Screens a member who is not a manager must not open: they are sent to their card. */
export const MANAGER_ONLY = /^\/app\/(analytics|team|people|brand|billing|departments|fields|directory|activity|requests|events|ecosystem)/;

/** Whether a screen is closed to this person: a manager-only screen is open to an employee who holds the matching extra access. */
export function isManagerOnlyBlocked(pathname: string, permissions: readonly AccessFlag[] = []): boolean {
  if (!MANAGER_ONLY.test(pathname)) return false;
  const opens: [RegExp, AccessFlag][] = [[/^\/app\/(people|team)(\/|$)/, "manage_team"], [/^\/app\/brand(\/|$)/, "edit_brand"], [/^\/app\/billing(\/|$)/, "view_billing"]];
  return !opens.some(([re, flag]) => re.test(pathname) && permissions.includes(flag));
}

/**
 * The items that show a lock in the menu for this plan: a company's items that need an Enterprise feature it does not have
 * (their page then explains what the feature gives). Nothing is locked on a personal workspace, where those items do not exist.
 */
export function lockedItems(items: NavItem[], input: Pick<NavInput, "isCompany"> & { has: (feature: EnterpriseFeature) => boolean }): NavItem[] {
  return input.isCompany ? items.filter((n) => n.lock !== undefined && !input.has(n.lock)) : [];
}