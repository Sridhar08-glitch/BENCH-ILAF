"use client";

// The staff area's frame: the same sidebar, top bar and phone bar as the customer workspace, with the two-step gate in front of every screen.
// Nothing in the customer app links here; a person without a staff role sees a plain "not found".
import { BenchLoading } from "@/components/brand/BenchLoading";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { Providers } from "@/components/app/Providers";
import { QrPreview, ToastProvider } from "@/components/app/ui";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { PoweredByIlaf } from "@/components/brand/PoweredByIlaf";
import { AnimatedLogo } from "@/components/brand/AnimatedLogo";
import { ThemeToggle } from "@/components/app/ThemeToggle";
import { BrandDots } from "@/components/app/BrandDots";
import { normalizeTheme, readStoredTheme, saveTheme, type ThemePref } from "@/lib/theme";
import "./console.css";
import { ApiError } from "@/lib/api";
import { errorText, staffApi, staffToken, type StaffMe } from "@/lib/designs/api";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import { SupportBanner } from "@/components/staff-admin/SupportView";
import { navFor } from "@/lib/staff-admin/roles";
import { countFor } from "@/lib/staff-admin/frame";
import { CountBadge, NavBadge, StaffBell, useStaffAlerts, useStaffCounts } from "./StaffAlerts";
import { StaffSearch } from "./StaffSearch";
import { navGuide } from "@/lib/guide/roletour";
import { RoleTourHost, TourMenuButton } from "@/components/guide/RoleTour";

const NAV: { href: string; label: MessageKey; icon: string }[] = [
  { href: "/staff/design-requests", label: tk("staff.navRequests"), icon: "palette" },
  { href: "/staff/support", label: tk("staff.navSupport"), icon: "chat" },
  { href: "/staff/support/settings", label: tk("staff.navSupportSettings"), icon: "settings" },
  { href: "/staff/security", label: tk("staff.navSecurity"), icon: "lock" },
];

export function StaffShell({ children, theme = "system" }: { children: React.ReactNode; theme?: ThemePref }) {
  return (
    <Providers>
      <ToastProvider>
        <Frame theme={theme}>{children}</Frame>
      </ToastProvider>
    </Providers>
  );
}

function Frame({ children, theme: savedTheme }: { children: React.ReactNode; theme: ThemePref }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const qc = useQueryClient();
  const [more, setMore] = useState(false);
  // ---- colour theme, as in the customer app: the saved choice (cookie), the device setting for "system", html[data-bd] for the CSS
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
  const me = useQuery({ queryKey: ["staff-me"], queryFn: staffApi.me, retry: false });
  useEffect(() => setMore(false), [pathname]);
  // Waits for the second step: before it the server refuses the alerts.
  const alerts = useStaffAlerts(!!me.data?.verified);
  const counts = useStaffCounts(!!me.data?.verified);
  const support = (href: string) => (href === "/staff/support" ? alerts?.total : undefined);
  const open = (href: string) => countFor(href, counts);
  if (me.isLoading) return <BenchLoading variant="screen" label={t("staff.loading")} instant />;
  // not signed in is handled by the middleware; any other refusal means "this is not for you"
  if (me.error || !me.data) {
    const notStaff = me.error instanceof ApiError && me.error.status === 404;
    return <div style={{ padding: "20vh 20px", textAlign: "center" }}><h1>{notStaff ? "404" : t("staff.cannotLoad")}</h1><p className="sub">{notStaff ? t("staff.notFound") : errorText(me.error, t)}</p></div>;
  }
  const staff = me.data;
  const under = (h: string) => pathname === h || pathname.startsWith(`${h}/`);
  const active = (h: string) => (h === "/staff/design-requests" ? under(h) || under("/staff/requests") || under("/staff/faces") : h === "/staff/support" ? under(h) && !under("/staff/support/settings") : under(h));
  const adminNav = navFor(staff.staff_role);
  const items: MenuItem[] = [
    ...adminNav.map((n, i) => ({
      href: n.href,
      label: n.label,
      icon: n.icon,
      on: n.href === "/staff" ? pathname === "/staff" : under(n.href),
      group: (i === 0 || adminNav[i - 1].group !== n.group) && n.group !== "Overview" ? n.group : undefined,
    })),
    ...NAV.map((n, i) => ({ href: n.href, label: t(n.label), icon: n.icon, on: active(n.href), group: i === 0 ? t("staff.menu") : undefined })),
  ];
  const barItems = items.slice(0, 4);
  const moreItems = items.slice(4);
  const endSession = async () => {
    try { await staffApi.logout(); } catch { /* already ended */ }
    staffToken.clear();
    void qc.invalidateQueries({ queryKey: ["staff-me"] });
  };
  const role = t(ROLE_KEYS[staff.staff_role]);
  return (
    <div className="app staffapp" data-theme={theme}>
      <aside className="side" aria-label={t("staff.sidebar")}>
        <AnimatedLogo href="/staff" tone="adaptive" height={40} className="logo" label={t("staff.area")} />
        <nav className="nav" aria-label={t("staff.backToApp")}>
          <Link href="/app" data-testid="back-to-app">
            <Icon name="home" />
            {t("staff.backToApp")}
          </Link>
        </nav>
        <div>
          <div className="grp" title={t("staff.strip")}><BrandDots size="s" />{t("staff.area")}</div>
          <nav className="nav" aria-label={t("staff.menu")}>
            {items.map((n) => (
              <Fragment key={n.href}>
                {n.group && <div className="grp" style={{ marginBlockStart: 14, marginBlockEnd: 4 }}>{n.group}</div>}
                <Link href={n.href} data-guide={navGuide(n.href)} aria-current={n.on ? "page" : undefined}>
                  <Icon name={n.icon} />
                  {n.label}
                  <NavBadge total={support(n.href)} place="side" />
                  <CountBadge total={open(n.href)} place="side" testId="staff-count-badge" />
                </Link>
              </Fragment>
            ))}
          </nav>
        </div>
        <div className="who" style={{ marginBlockStart: "auto" }}>
          <div>
            <b dir="auto">{staff.email}</b>
            <small>{role}</small>
          </div>
          {staff.verified && (
            <button type="button" className="x" aria-label={t("staff.endSession")} title={t("staff.endSession")} onClick={() => void endSession()} style={{ marginInlineStart: "auto" }}>
              <Icon name="logout" size="s" className="flip-rtl" />
            </button>
          )}
        </div>
        <ThemeToggle theme={theme} onChange={changeTheme} variant="segmented" />
        <LanguageSwitcher className="langpick side-lang" />
        <div className="sidefoot"><PoweredByIlaf text={t("common.poweredBy")} adaptive /></div>
      </aside>

      <main className="main staffpages">
        <header className="topbar">
          <AnimatedLogo href="/staff" tone="adaptive" height={28} className="logo compact" label={t("staff.area")} />
          <div className="pick">
            <span className="pill dark" title={t("staff.strip")}>{t("staff.area")}</span>
            {staff.verified && <StaffSearch />}
          </div>
          {staff.verified && <TourMenuButton id="staff" />}
          {staff.verified && <StaffBell data={alerts} />}
          <ThemeToggle theme={theme} onChange={changeTheme} />
          <LanguageSwitcher className="langpick top-lang" />
        </header>
        <SupportBanner />
        {staff.verified ? children : <Gate me={staff} onDone={() => void qc.invalidateQueries({ queryKey: ["staff-me"] })} />}
      </main>

      {staff.verified && <RoleTourHost id="staff" userKey={staff.email} />}
      <nav className="bar" aria-label={t("staff.menu")}>
        {barItems.map((n) => (
          <Link key={n.href} href={n.href} data-guide={navGuide(n.href)} aria-current={n.on ? "page" : undefined}>
            <Icon name={n.icon} />
            {n.label}
            <NavBadge total={support(n.href)} place="bar" />
            <CountBadge total={open(n.href)} place="bar" testId="staff-count-badge-bar" />
          </Link>
        ))}
        <button type="button" aria-expanded={more} aria-label={t("staff.more")} onClick={() => setMore((m) => !m)}>
          <Icon name="menu" />
          {t("staff.more")}
          {moreItems.some((n) => n.href === "/staff/support") && <NavBadge total={alerts?.total} place="bar" />}
          {moreItems.some((n) => open(n.href)) && <CountBadge total={moreItems.reduce((sum, n) => sum + (open(n.href) ?? 0), 0)} place="bar" testId="staff-count-badge-more" />}
        </button>
      </nav>
      {more && (
        <div className="morepanel">
          {moreItems.map((n) => (
            <Link key={n.href} href={n.href} data-guide={navGuide(n.href)}><Icon name={n.icon} />{n.label}<NavBadge total={support(n.href)} place="side" /><CountBadge total={open(n.href)} place="side" testId="staff-count-badge-more-item" /></Link>
          ))}
          <Link href="/app" data-testid="back-to-app-more"><Icon name="home" />{t("staff.backToApp")}</Link>
          {staff.verified && <button type="button" onClick={() => void endSession()}><Icon name="logout" className="flip-rtl" />{t("staff.endSession")}</button>}
        </div>
      )}
    </div>
  );
}

interface MenuItem { href: string; label: string; icon: string; on: boolean; group?: string }

export const ROLE_KEYS: Record<StaffMe["staff_role"], MessageKey> = { read_only: tk("staff.roleReadOnly"), support: tk("staff.roleSupport"), admin: tk("staff.roleAdmin") };

/** The second step: enrol the authenticator app once, then enter a code (or a recovery code) for each 12 hour session. */
function Gate({ me, onDone }: { me: StaffMe; onDone: () => void }) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [err, setErr] = useState("");
  const [setup, setSetup] = useState<{ secret: string; otpauth_uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true); setErr("");
    try { await fn(); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  }
  if (codes) {
    return (
      <section className="panel" style={{ padding: 20, maxWidth: 520, display: "grid", gap: 10 }}>
        <h2>{t("staff.recoveryTitle")}</h2>
        <p className="sub">{t("staff.recoveryText")}</p>
        <pre className="mono" style={{ columns: 2, margin: 0 }}>{codes.join("\n")}</pre>
        <div><button className="btn" onClick={onDone}>{t("staff.recoverySaved")}</button></div>
      </section>
    );
  }
  if (!me.totp_enrolled) {
    return (
      <section className="panel" style={{ padding: 20, maxWidth: 520, display: "grid", gap: 12 }}>
        <h2>{t("staff.enrolTitle")}</h2>
        <p className="sub">{t("staff.enrolText")}</p>
        {!setup ? (
          <div><button className="btn" disabled={busy} onClick={() => void run(async () => setSetup(await staffApi.enrol()))}>{t("staff.enrolStart")}</button></div>
        ) : (
          <>
            <QrPreview text={setup.otpauth_uri} label={t("staff.qrLabel")} />
            <div className="hint">{t("staff.enrolSecret")}: <code>{setup.secret}</code></div>
            <form className="row" onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await staffApi.confirm(code); staffToken.set(r.token); setCodes(r.recovery_codes); }); }}>
              <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" aria-label={t("staff.codeLabel")} />
              <button className="btn" disabled={busy}>{t("staff.enrolConfirm")}</button>
            </form>
          </>
        )}
        {err && <div className="err" role="alert">{err}</div>}
      </section>
    );
  }
  return (
    <section className="panel" style={{ padding: 20, maxWidth: 420, display: "grid", gap: 12 }}>
      <h2>{t("staff.verifyTitle")}</h2>
      <p className="sub">{recovery ? t("staff.verifyRecoveryText") : t("staff.verifyText")}</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await staffApi.verify(recovery ? { recovery_code: code } : { code }); staffToken.set(r.token); onDone(); }); }}>
        <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" placeholder={recovery ? "xxxxx-xxxxx" : "123456"} aria-label={t("staff.codeLabel")} autoFocus />
        <button className="btn" disabled={busy}>{t("staff.verifyButton")}</button>
      </form>
      <button type="button" className="linkbtn" onClick={() => { setRecovery(!recovery); setCode(""); setErr(""); }}>{recovery ? t("staff.useApp") : t("staff.useRecovery")}</button>
      {err && <div className="err" role="alert">{err}</div>}
    </section>
  );
}
