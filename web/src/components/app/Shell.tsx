"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { designsApi } from "@/lib/designs/api";
import { Icon } from "@/components/Icon";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { PoweredByIlaf } from "@/components/brand/PoweredByIlaf";
import { AnimatedLogo } from "@/components/brand/AnimatedLogo";
import { Avatar, ToastProvider, useToast } from "./ui";
import { ClosedBanner, ClosedPage, SuspendedPage } from "./ClosedCompany";
import { Announcements } from "./Announcements";
import { TwoFactorGate, TwoFactorNotice } from "./TwoFactor";
import { useFlags } from "@/lib/flags";
import { badgeCount } from "@/lib/network/events";
import { useCounters, useNetworkEvents } from "@/lib/network/hooks";
import { useThrottleWait } from "@/lib/throttle-hook";
import { useWs } from "./WorkspaceContext";
import { api } from "@/lib/api";
import { keys, useChangeRequests } from "@/lib/hooks";
import { APP_NAME } from "@/lib/config";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { GuideRoot } from "@/components/guide/GuideRoot";
import { navGuide } from "@/lib/guide/roletour";
import { PwaRoot } from "@/components/app/PwaRoot";
import { clearOfflineData } from "@/lib/pwa/store";
import { HelpMenu } from "@/components/guide/HelpMenu";
import { LeadBell } from "./LeadBell";
import { ChatLauncher } from "@/components/support/ChatLauncher";
import { isHomeBusiness, planKind } from "@/lib/plan";
import { CountrySelect } from "./CountrySelect";
import { useSignOutGuard } from "./SignOutGuard";
import { useStaffShortcut } from "./useStaffShortcut";
import { NEW_COMPANY_EVENT } from "@/lib/guide/api";
import { CommandPalette } from "./CommandPalette";
import { ThemeToggle } from "./ThemeToggle";
import { PlanFeatureLock } from "./PlanFeatureLock";
import { planFeatureForPath } from "@/lib/planFeatures";
import { barSplit, isManagerOnlyBlocked, isNavActive, navItems, navSections, type NavItem } from "./nav";
import { destinations as paletteDestinations } from "./palette";
import { normalizeTheme, readStoredTheme, saveTheme, type ThemePref } from "@/lib/theme";

/** The shortcut shown in the search button: the Command key on Apple devices, Control elsewhere. */
const kbdLabel = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";

/** Which navigation group headings the person folded away on this device. */
const FOLDED_KEY = "bench_nav_folded";


/** `theme` is the choice saved in the cookie, read on the server so the first paint already has the right colours. */
export function Shell({ children, theme = "system" }: { children: React.ReactNode; theme?: ThemePref }) {
  return (
    <ToastProvider>
      <ShellInner theme={theme}>{children}</ShellInner>
    </ToastProvider>
  );
}

function ShellInner({ children, theme: savedTheme }: { children: React.ReactNode; theme: ThemePref }) {
  const { user, workspaces, current, setCurrent, isManager, isCompany, role, closed, closingDue, suspended, has, can } = useWs();
  // Menu entries that belong to the Enterprise plan show a lock on a company that does not have it; the page explains.
  // A screen the plan's feature list leaves out (store, team ...) has no menu entry at all (nav.ts), so it needs no lock here.
  const locked = (n: Pick<NavItem, "lock">) => isCompany && n.lock !== undefined && !has(n.lock);
  const features = current.subscription.feature_keys;
  const { t, locale } = useI18n();
  const pathname = usePathname();
  // A screen the plan does not include (Plan.feature_keys) shows the explanation instead of itself.
  const lockedFeature = ((key) => (key !== null && !can(key) ? key : null))(planFeatureForPath(pathname));
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [more, setMore] = useState(false);
  const [creating, setCreating] = useState<{ name: string } | null>(null);
  const { guard, dialog: signOutDialog } = useSignOutGuard();
  const flags = useFlags(current.id);
  // Network (Discover, Connect, Chat) stays hidden until the product team switches it on; while on, one live loop keeps its badge fresh.
  useNetworkEvents(flags.network);
  const netBadge = badgeCount(useCounters());
  // The Orders and Bookings pages show once the person has a shop or a booking page (and may have one), or already has orders or bookings.
  const commerce = useQuery({ queryKey: ["commerce-access", current.id], queryFn: () => api.commerceAccess(current.id), staleTime: 60000 }).data;
  // A feature the product team switched off for this company has no menu entry.
  const homeBusiness = isHomeBusiness(planKind({ isManager, isCompany, has }), user.account_type);
  const customers = isManager && can("store") && commerce?.orders === true;
  // A manager with a restaurant or cafe card (restaurant mode on its shop) gets the kitchen board.
  const restaurant = isManager && can("store") && commerce?.restaurant === true;
  const items = navItems({ isManager, isCompany, homeBusiness, customers, restaurant, permissions: current.permissions, features, directory: flags.directory, orders: homeBusiness ? true : commerce?.orders, bookings: commerce?.bookings, network: flags.network, marketplace: flags.marketplace });
  const sections = navSections(items);
  const { bar: barItems, more: moreItems } = barSplit(items, { isManager, isCompany, homeBusiness });
  const waiting = useChangeRequests(current.id, "pending", isManager && isCompany).data?.pending_count ?? 0;
  const designUnread = useQuery({ queryKey: ["design-requests-summary", current.id], queryFn: () => designsApi.summary(current.id), enabled: isManager && isCompany, refetchInterval: 60000 }).data;
  const designBadge = (designUnread?.unread ?? 0) + (designUnread?.in_review ?? 0);
  // Brand center holds the field-change approvals and the custom-design requests, so its badge counts both.
  const brandBadge = waiting + designBadge;
  const brandBadgeTitle = [waiting > 0 ? t("shell.changesWaiting", { n: waiting }) : "", designBadge > 0 ? t("designs.badge", { n: designBadge }) : ""].filter(Boolean).join(" · ");
  const moreRef = useRef<HTMLDivElement>(null);
  // Only a person with a staff role gets the shortcut; for everyone else this stays empty and nothing shows.
  const staff = useStaffShortcut();

  // ---- colour theme: the saved choice (cookie, read on the server), the device setting for "system", and html[data-bd] for the CSS
  const [theme, setTheme] = useState<ThemePref>(savedTheme);
  useEffect(() => {
    if (savedTheme !== "system") return;
    const stored = readStoredTheme();
    if (stored && stored !== "system") setTheme(stored);
  }, [savedTheme]);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.bd = theme === "dark" || (theme === "system" && mq.matches) ? "dark" : "light";
    };
    apply();
    if (theme !== "system") return;
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  const changeTheme = (next: ThemePref) => {
    const v = normalizeTheme(next);
    setTheme(v);
    saveTheme(v);
  };

  // ---- the "jump to" search
  const [palette, setPalette] = useState(false);
  const jumpTo = useMemo(
    () => paletteDestinations({ isManager, isCompany, homeBusiness, customers, restaurant, directory: flags.directory, customDesigns: flags.custom_designs, orders: commerce?.orders, bookings: commerce?.bookings, network: flags.network, marketplace: flags.marketplace, features }),
    [features, isManager, isCompany, homeBusiness, customers, restaurant, flags.directory, flags.custom_designs, commerce?.orders, commerce?.bookings, flags.network, flags.marketplace],
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((o) => !o);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  // ---- folded navigation groups (kept on this device; the group of the page you are on always stays open)
  const [folded, setFolded] = useState<string[]>([]);
  useEffect(() => {
    try {
      const v = JSON.parse(window.localStorage.getItem(FOLDED_KEY) ?? "[]");
      if (Array.isArray(v)) setFolded(v.filter((x): x is string => typeof x === "string"));
    } catch {
      // unreadable storage: everything stays open
    }
  }, []);
  const toggleGroup = (id: string) =>
    setFolded((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      try {
        window.localStorage.setItem(FOLDED_KEY, JSON.stringify(next));
      } catch {
        // storage blocked: the fold lasts until the page is closed
      }
      return next;
    });

  useEffect(() => setMore(false), [pathname]);

  // The getting-started checklist can ask for the "new company" form.
  useEffect(() => {
    const open = (e: Event) => setCreating({ name: (e as CustomEvent<{ name?: string } | undefined>).detail?.name ?? "" });
    window.addEventListener(NEW_COMPANY_EVENT, open);
    return () => window.removeEventListener(NEW_COMPANY_EVENT, open);
  }, []);

  // An employee has no business on manager-only screens; send them to their card.
  useEffect(() => {
    if (!isManager && (pathname === "/app" || isManagerOnlyBlocked(pathname, current.permissions))) router.replace("/app/cards");
  }, [isManager, pathname, router, current.permissions]);

  // Someone with no shop has no Orders menu entry; typing its address shows a page that says why (CommerceGate), not a silent redirect.

  // The account's language wins over this device's cookie when it was changed elsewhere (another device, or Settings on this one).
  // It is only followed when the account's language itself changed, so a cookie this device just set is never undone by a stale account.
  const lastSavedLang = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const saved = user.language;
    const changed = lastSavedLang.current !== saved;
    lastSavedLang.current = saved;
    if (changed && saved && saved !== locale) {
      document.cookie = `bench_lang=${saved}; path=/; max-age=31536000; samesite=lax`;
      router.refresh();
    }
  }, [user.language, locale, router]);

  // With unsent event notes on this device the person is asked first: signing out deletes them.
  const signOut = () => guard(doSignOut);
  async function doSignOut() {
    try {
      await api.logout();
    } finally {
      // The QR codes and screens this device kept for offline use belong to the account that just left.
      await clearOfflineData();
      qc.clear();
      window.location.assign("/login");
    }
  }

  const sub = current.subscription;
  // The preview tab is a card page on its own, without the sidebar.
  if (pathname.startsWith("/app/preview/")) return <>{children}</>;
  const badgeOf = (n: NavItem) => (n.badge === "brand" && brandBadge > 0 ? brandBadge : n.badge === "network" && netBadge > 0 ? netBadge : 0);
  const badgeText = (n: NavItem) => (n.badge === "network" ? t("network.badgeLabel", { n: badgeOf(n) }) : t("shell.brandWaiting", { n: badgeOf(n) }));

  return (
    <div className="app" data-theme={theme}>
      <aside className="side" aria-label={t("shell.sidebar")}>
        <AnimatedLogo href="/app" tone="adaptive" height={40} className="logo" label={t("common.homeOf", { app: APP_NAME })} />
        <div>
          <div className="grp">{current.kind === "company" ? current.name : t("shell.workspace")}</div>
          <nav className="nav" aria-label={t("shell.mainNav")}>
            {sections.map((s) => {
              const here = s.items.some((n) => isNavActive(pathname, n));
              const shut = !!s.id && folded.includes(s.id) && !here;
              return (
                <div className="navgroup" key={s.id ?? "plain"}>
                  {s.id && s.label && (
                    <button type="button" className="grp grpbtn" aria-expanded={!shut} aria-label={t("shell.groupCollapse", { group: t(s.label) })} onClick={() => toggleGroup(s.id as string)}>
                      <span>{t(s.label)}</span>
                      <Icon name="chev" size="s" className="grpchev" />
                    </button>
                  )}
                  {!shut &&
                    s.items.map((n) => (
                      <Link key={n.href} href={n.href} data-guide={navGuide(n.href)} aria-current={isNavActive(pathname, n) ? "page" : undefined}>
                        <Icon name={n.icon} />
                        {t(n.label)}
                        {locked(n) && <span className="count" title={t("billing.entLockedNav")} aria-label={t("billing.entLockedNav")}><Icon name="lock" size="s" />{t("dash.lockEyebrow")}</span>}
                        {badgeOf(n) > 0 && <span className="count" title={n.badge === "network" ? badgeText(n) : brandBadgeTitle} aria-label={badgeText(n)}>{badgeOf(n)}</span>}
                      </Link>
                    ))}
                </div>
              );
            })}
          </nav>
        </div>
        {isManager && !sub.live && (
          <div className="upsell">
            <b><Icon name="crown" />{sub.status === "expired" ? t("shell.upsellEnded") : t("shell.upsellPick")}</b>
            <p>{sub.status === "expired" ? t("shell.upsellEndedText") : t("shell.upsellPickText")}</p>
            <Link className="btn sm block" href="/app/billing">{t("shell.seePlans")}</Link>
          </div>
        )}
        {staff && (
          <nav className="nav" aria-label={t("shell.staffLink")}>
            <Link href={staff.href} data-testid="staff-link">
              <Icon name="shield" />
              {t("shell.staffLink")}
              <small style={{ marginInlineStart: "auto", color: "var(--muted)", fontWeight: 500 }}>{t(staff.roleKey)}</small>
            </Link>
          </nav>
        )}
        <div className="who">
          <Avatar name={user.full_name} url={user.photo_url} />
          <div>
            <b dir="auto">{user.full_name}</b>
            <small>{role === "employee" ? t("shell.roleEmployee") : role === "admin" ? t("shell.roleAdmin") : t("shell.roleOwner")}</small>
          </div>
          <button type="button" className="x" aria-label={t("shell.signOut")} title={t("shell.signOut")} onClick={signOut} style={{ marginInlineStart: "auto" }}>
            <Icon name="logout" size="s" className="flip-rtl" />
          </button>
        </div>
        <LanguageSwitcher signedIn className="langpick side-lang" />
        <ThemeToggle theme={theme} onChange={changeTheme} variant="segmented" />
        <div className="sidefoot"><PoweredByIlaf text={t("common.poweredBy")} adaptive /></div>
      </aside>

      <main className="main">
        <header className="topbar">
          <AnimatedLogo href="/app" tone="adaptive" height={28} className="logo compact" label={t("common.homeOf", { app: APP_NAME })} />
          <div className="pick">
            <Icon name="card" />
            <select
              aria-label={t("shell.workspacePick")}
              value={current.id}
              onChange={(e) => {
                if (e.target.value === "__new") setCreating({ name: "" });
                else setCurrent(e.target.value);
              }}
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.kind === "personal" ? t("shell.personal") : w.name}
                </option>
              ))}
              <option value="__new">{t("shell.newCompanyOption")}</option>
            </select>
          </div>
          <button type="button" className="srchbtn" aria-label={t("shell.palOpen")} aria-haspopup="dialog" onClick={() => setPalette(true)}>
            <Icon name="search" />
            <span className="srchtxt">{t("shell.palOpen")}</span>
            <kbd className="ltr">{kbdLabel}</kbd>
          </button>
          <ThemeToggle theme={theme} onChange={changeTheme} />
          <LanguageSwitcher signedIn className="langpick top-lang" />
          <LeadBell />
          <HelpMenu />
          {isManager && !sub.live && <Link className="pill warn" href="/app/billing">{sub.status === "expired" ? t("shell.pillEnded") : t("shell.pillNone")}</Link>}
        </header>

        <SubscriptionBanner />
        <ThrottleNote />
        <Announcements />
        <TwoFactorNotice />
        {suspended ? <SuspendedPage /> : closed ? <ClosedPage /> : (
          <>
            {closingDue && <ClosedBanner due={closingDue} />}
            <TwoFactorGate>{lockedFeature ? <PlanFeatureLock feature={lockedFeature} /> : children}</TwoFactorGate>
          </>
        )}
      </main>

      <nav className="bar" aria-label={t("shell.mainNav")}>
        {barItems.map((n) => (
          <Link key={n.href} href={n.href} data-guide={navGuide(n.href)} aria-current={isNavActive(pathname, n) ? "page" : undefined}>
            <Icon name={n.icon} />
            {t(n.bar)}
            {badgeOf(n) > 0 && <span className="dot" aria-label={badgeText(n)} />}
          </Link>
        ))}
        {moreItems.length > 0 && (
          <button type="button" aria-expanded={more} aria-label={t("shell.more")} onClick={() => setMore((m) => !m)}>
            <Icon name="menu" />
            {t("shell.more")}
          </button>
        )}
        {moreItems.length === 0 && (
          <button type="button" aria-label={t("shell.signOut")} onClick={signOut}>
            <Icon name="logout" className="flip-rtl" />
            {t("shell.out")}
          </button>
        )}
      </nav>
      {more && (
        <div className="morepanel" ref={moreRef}>
          {moreItems.map((n) => (
            <Link key={n.href} href={n.href} data-guide={navGuide(n.href)}><Icon name={n.icon} />{t(n.label)}{locked(n) && <span className="count" title={t("billing.entLockedNav")} aria-label={t("billing.entLockedNav")}><Icon name="lock" size="s" />{t("dash.lockEyebrow")}</span>}{badgeOf(n) > 0 && <span className="count" aria-label={badgeText(n)}>{badgeOf(n)}</span>}</Link>
          ))}
          {staff && <Link href={staff.href} data-testid="staff-link-more"><Icon name="shield" />{t("shell.staffLink")} · {t(staff.roleKey)}</Link>}
          <button type="button" onClick={signOut}><Icon name="logout" className="flip-rtl" />{t("shell.signOut")}</button>
          <div className="morefoot"><LanguageSwitcher signedIn className="langpick more-lang" /><ThemeToggle theme={theme} onChange={changeTheme} variant="segmented" /></div>
        </div>
      )}

      <CommandPalette open={palette} onClose={() => setPalette(false)} destinations={jumpTo} isLocked={(d) => isCompany && d.lock !== undefined && !has(d.lock)} onGo={(href) => router.push(href)} />

      <GuideRoot />
      {flags.support_chat && <ChatLauncher workspaceId={current.id} profile={{ kind: planKind({ isManager, isCompany, has }), name: user.full_name, email: user.email, canCompanyReport: isManager && isCompany }} />}
      {signOutDialog}
      <PwaRoot />

      {creating && (
        <NewCompany
          initialName={creating.name}
          onClose={() => setCreating(null)}
          onCreated={async (id) => {
            await qc.invalidateQueries({ queryKey: keys.workspaces });
            setCurrent(id);
            setCreating(null);
            toast(t("shell.companyCreated", { app: APP_NAME }));
            router.push("/app/billing");
          }}
        />
      )}
    </div>
  );
}

/** While the API asks us to slow down, say so and for how long (changes are held back by the client until then). */
function ThrottleNote() {
  const { t } = useI18n();
  const n = useThrottleWait();
  if (n <= 0) return null;
  return (
    <div className="notice warn" role="status" aria-live="polite">
      <Icon name="clock" />
      <div className="grow">{t("shell.throttleNote", { n })}</div>
    </div>
  );
}

/** Tells owners when the plan is missing or ended, and that cards stay online during the grace period. */
function SubscriptionBanner() {
  const { current, isManager } = useWs();
  const { t, date } = useI18n();
  const sub = current.subscription;
  if (!isManager) return null;
  const fmt = (d: string | null) => (d ? date(d) : "");
  if (sub.plan_code === "free") {
    // The 7 free days: counting down while they last, and the offline notice once they are over.
    const over = sub.status === "expired" || !sub.live;
    return (
      <div className={`notice ${over ? "bad" : "warn"}`} role="status">
        <Icon name={over ? "alert" : "crown"} />
        <div className="grow">
          <b>{over ? t("shell.bannerTrialOverTitle") : t("shell.bannerTrialTitle")}</b>
          {over ? t("shell.bannerTrialOverText") : t("shell.bannerTrialText", { date: fmt(sub.ends_at) })}
          <div style={{ marginBlockStart: 8 }}><Link className="btn sm" href="/app/billing">{t("shell.seePlans")}</Link></div>
        </div>
      </div>
    );
  }
  if (sub.status === "expired") {
    return (
      <div className={`notice ${sub.live ? "warn" : "bad"}`} role="status">
        <Icon name="alert" />
        <div className="grow">
          <b>{sub.live ? t("shell.bannerEndedTitle") : t("shell.bannerOfflineTitle")}</b>
          {sub.live
            ? t("shell.bannerEndedText", { date: fmt(sub.grace_ends_at) })
            : t("shell.bannerOfflineText")}
          <div style={{ marginBlockStart: 8 }}><Link className="btn sm" href="/app/billing">{t("shell.renewPlan")}</Link></div>
        </div>
      </div>
    );
  }
  if (sub.status === "none") {
    return (
      <div className="notice" role="status">
        <Icon name="crown" />
        <div className="grow">
          <b>{t("shell.bannerNoneTitle")}</b>
          {current.kind === "company" ? t("shell.bannerNoneCompanyText") : t("shell.bannerNoneText")}
          <div style={{ marginBlockStart: 8 }}><Link className="btn sm" href="/app/billing">{t("shell.seePlans")}</Link></div>
        </div>
      </div>
    );
  }
  return null;
}

function NewCompany({ initialName = "", onClose, onCreated }: { initialName?: string; onClose: () => void; onCreated: (id: string) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const [country, setCountry] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return setErr(t("shell.enterCompanyName"));
    setBusy(true);
    try {
      const w = await api.createWorkspace(name.trim(), country || undefined);
      onCreated(w.id);
    } catch (e2) {
      setErr(apiErrorText(e2, t, "shell.createFailed"));
      setBusy(false);
    }
  }
  return (
    <div className="sheet fixed" style={{ justifyContent: "center", alignItems: "center", padding: 16 }} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="panel card" style={{ width: "100%", maxWidth: 420 }} onSubmit={submit} role="dialog" aria-modal="true" aria-label={t("shell.newCompanyTitle")}>
        <h2>{t("shell.newCompanyTitle")}</h2>
        <p className="sub" style={{ marginBlockStart: 0 }}>{t("shell.newCompanyText")}</p>
        <label>
          {t("shell.companyName")}
          <input ref={input} value={name} onChange={(e) => setName(e.target.value)} dir="auto" />
        </label>
        <CountrySelect value={country} onChange={setCountry} />
        {err && <span className="err" role="alert">{err}</span>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="btn" disabled={busy}>{busy ? t("shell.creating") : t("shell.create")}</button>
        </div>
      </form>
    </div>
  );
}
