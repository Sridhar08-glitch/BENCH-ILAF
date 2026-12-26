"use client";

import { CreateCompanyCard } from "@/components/app/CreateCompanyCard";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandDots, DotsLoader } from "@/components/app/BrandDots";
import { Bars, COLORS, LineChart, delta } from "@/components/app/charts";
import { Empty, ErrorBox, QrPreview, SkeletonBlocks } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { TeamPrompt } from "@/components/app/TeamPrompt";
import { RoleTourCard } from "@/components/guide/RoleTour";
import { Icon } from "@/components/Icon";
import { ActivityStrip } from "@/components/home/ActivityStrip";
import { EmployeeHome } from "@/components/home/EmployeeHome";
import { FirstCard } from "@/components/home/FirstCard";
import { CompanySetup, EnterpriseTeaser, HomeStore, PersonalUpsell, PlanChecklist, TrialUpgrade } from "@/components/home/PlanCards";
import { KpiCard } from "@/components/home/KpiCard";
import { SuggestedConnections } from "@/components/network/SuggestedConnections";
import { NeedsYou } from "@/components/home/NeedsYou";
import { SetupCard } from "@/components/home/SetupCard";
import { TrendingNow } from "@/components/home/TrendingNow";
import { Welcome } from "@/components/home/Welcome";
import { waitingTotal } from "@/components/home/inbox";
import { contactChips, initialsOf } from "@/components/home/kpi";
import { useQuery } from "@tanstack/react-query";
import { designsApi } from "@/lib/designs/api";
import { useFlags } from "@/lib/flags";
import { hasNoPaidFeatures } from "@/lib/planFeatures";
import { announce } from "@/lib/guide/api";
import { useAnalytics, useCards, useChangeRequests, useLeads, usePlans } from "@/lib/hooks";
import { platformName } from "@/lib/card/catalogue";
import { shortAddress } from "@/lib/card-address";
import { useI18n } from "@/lib/i18n/client";
import { homeSections, planKind, type PlanKind } from "@/lib/plan";
import s from "@/components/home/home.module.css";

/**
 * Home, in four versions of the same design: an employee gets their own card; a personal owner the personal dashboard with the
 * "Grow with a Company plan" card; a Company plan owner the team dashboard with the Enterprise teaser; an Enterprise owner all of it.
 * The sections each one shows are listed in lib/plan.ts (homeSections) so they can be tested.
 */
export default function OverviewPage() {
  const { isManager, isCompany, has } = useWs();
  const kind = planKind({ isManager, isCompany, has });
  return kind === "employee" ? <EmployeeHome /> : <ManagerHome kind={kind} />;
}

function ManagerHome({ kind }: { kind: Exclude<PlanKind, "employee"> }) {
  const { user, current, isManager, isCompany, can } = useWs();
  const sections = homeSections(kind, user.account_type);
  const { t, number, date } = useI18n();
  const [days, setDays] = useState(30);
  const analytics = useAnalytics(current.id, days);
  const cards = useCards(current.id);
  const leads = useLeads(current.id, { limit: 8 });
  const plans = usePlans();
  const flags = useFlags(current.id);
  const a = analytics.data;
  const sub = current.subscription;
  const plan = plans.data?.find((p) => p.code === sub.plan_code);
  const first = user.full_name.split(" ")[0];
  const manager = isManager && isCompany;
  // People you may know: for business accounts only (the card hides itself while Network is off or has nobody to suggest).
  const suggestions = (user.account_type === "company" || user.account_type === "enterprise" || user.account_type === "home_business") && can("network") && can("suggestions");
  // A free trial has no paid features: its panels are not shown, one calm card points to the plans instead.
  const trial = hasNoPaidFeatures(current.subscription.feature_keys);
  // The very first contact is worth a nudge; the guide shows it once.
  const leadCount = leads.data?.count;
  useEffect(() => {
    if (leadCount === 1) announce("first_lead");
  }, [leadCount]);

  // How many things wait for a company manager (the same queries the sidebar badge uses, so they are already loaded).
  const changes = useChangeRequests(current.id, "pending", manager);
  const design = useQuery({ queryKey: ["design-requests-summary", current.id], queryFn: () => designsApi.summary(current.id), enabled: manager && flags.custom_designs, refetchInterval: 60000 }).data;
  const waiting = manager ? (changes.data ? waitingTotal(changes.data.pending_count, changes.data.results.length, design) : null) : null;

  const kpis = a
    ? [
        { t: t("dash.kpiViews"), n: a.totals.views, p: a.prev_totals.views, icon: "eye", series: a.series.map((x) => x.views), color: COLORS.orange },
        { t: t("dash.kpiSaves"), n: a.totals.saves, p: a.prev_totals.saves, icon: "adduser", series: a.series.map((x) => x.saves), color: COLORS.blue },
        { t: t("dash.kpiTaps"), n: a.totals.link_clicks, p: a.prev_totals.link_clicks, icon: "tap", series: [] as number[], color: COLORS.green },
        { t: t("dash.kpiScans"), n: a.totals.scans, p: a.prev_totals.scans, icon: "scan", series: [] as number[], color: COLORS.orange },
      ]
    : [];
  const cardsTotal = plan ? (plan.per_seat ? sub.seats_total : plan.max_cards) : 0;
  const heroSub = a ? t("dash.heroViews", { views: a.totals.views, period: t("analytics.rangeDays", { days }) }) : t("dash.heroDefault");

  // No published card yet: one guided block takes the place of the stats and panels (the company set-up and the tour stay below it).
  if (cards.data && !cards.data.some((c) => c.status === "published")) {
    return (
      <div className={`view ${s.page}`}>
        <FirstCard cards={cards.data} />
        {manager && <RoleTourCard />}
        {manager && <div className={s.hero}><SetupCard /></div>}
      </div>
    );
  }

  return (
    <div className={`view ${s.page}`}>
      <Welcome firstName={first} fullName={user.full_name} sub={heroSub} waiting={waiting} cards={cards.data ?? []} isCompany={manager} team={can("team")} brand={can("brand")} />
      <RoleTourCard />
      <ActivityStrip chips={contactChips(leads.data?.results ?? [])} />

      {sections.teamPrompt && <TeamPrompt />}

      <div className={s.hero}>
        <SetupCard />
        <NeedsYou />
      </div>

      {suggestions && <SuggestedConnections />}
      <TrendingNow />

      <CreateCompanyCard />
      {trial && <TrialUpgrade accountType={user.account_type} />}
      {sections.homeStore && can("store") && <HomeStore />}
      {!trial && sections.companySetup && <CompanySetup enterprise={user.account_type === "enterprise"} />}
      {!trial && sections.personalUpsell && <PersonalUpsell />}
      {(kind === "company" || kind === "enterprise") && <PlanChecklist kind={kind} />}
      {!trial && sections.enterpriseTeaser && <EnterpriseTeaser />}

      {analytics.isLoading ? (
        <DotsLoader label={t("dash.homeLoading")} />
      ) : analytics.error ? (
        <ErrorBox error={analytics.error} onRetry={() => void analytics.refetch()} />
      ) : (
        <div className={s.kpis}>
          {kpis.map((k) => {
            const d = delta(k.n, k.p, { t, number });
            return <KpiCard key={k.t} label={k.t} value={k.n} change={d.text} up={d.up} series={k.series} color={k.color} icon={<Icon name={k.icon} size="s" />} />;
          })}
        </div>
      )}

      <div className="g2">
        <div className="panel card">
          <div className="head">
            <h2><BrandDots size="s" />{t("dash.kpiViews")}</h2>
            <div className="seg" role="group" aria-label={t("analytics.timeRange")}>
              {[7, 30, 90].map((d) => (
                <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{t("analytics.rangeDays", { days: d })}</button>
              ))}
            </div>
          </div>
          {a && a.series.length > 0 ? (
            <LineChart
              label={t("dash.viewsPerDay")}
              dates={a.series.map((x) => x.date)}
              series={[
                { key: "views", label: t("dash.seriesViews"), color: COLORS.orange, values: a.series.map((x) => x.views) },
                { key: "saves", label: t("dash.seriesSaves"), color: COLORS.blue, values: a.series.map((x) => x.saves) },
                { key: "leads", label: t("dash.seriesContacts"), color: COLORS.green, values: a.series.map((x) => x.leads) },
              ]}
            />
          ) : (
            <Empty title={t("dash.noViews")}>{t("dash.noViewsText")}</Empty>
          )}
        </div>

        <div className="panel card">
          <div className="head"><h2><BrandDots size="s" />{t("dash.yourCards")}</h2></div>
          {cards.isLoading ? (
            <SkeletonBlocks rows={2} />
          ) : cards.error ? (
            <ErrorBox error={cards.error} onRetry={() => void cards.refetch()} />
          ) : cards.data && cards.data.length > 0 ? (
            <div className="list">
              {cards.data.slice(0, 5).map((c) => (
                <div className="li" key={c.id}>
                  <span className="mq"><QrPreview text={c.public_url} label={t("dash.uiQrFor", { text: c.name })} /></span>
                  <div className="t">
                    <b dir="auto">{c.name || t("cards.untitled")}{c.is_company && <span className="pill dark" style={{ marginInlineStart: 8 }}>{t("cards.companyCardPill")}</span>}</b>
                    <small><span className="ltr">{shortAddress(c)}</span> &middot; {t("dash.viewsCount", { n: c.stats.views })}</small>
                  </div>
                  <Link className="btn ghost sm" href={`/app/share?card=${c.id}`}>QR</Link>
                </div>
              ))}
            </div>
          ) : (
            <Empty title={t("dash.noCards")} action={<Link className="btn sm" href="/app/cards">{t("dash.createFirst")}</Link>} />
          )}
        </div>
      </div>

      <div className="g3">
        <div className="panel card">
          <div className="head"><h2><BrandDots size="s" />{t("dash.mostTapped")}</h2></div>
          <Bars
            rows={(a?.top_buttons ?? []).slice(0, 5).map((b) => ({ label: platformName(b.kind, t), value: b.count }))}
            empty={t("dash.noTaps")}
          />
        </div>
        <div className="panel card">
          <div className="head">
            <h2><BrandDots size="s" />{t("dash.newContacts")}</h2>
            <Link className="btn ghost sm" href="/app/contacts">{t("common.all")}</Link>
          </div>
          {leads.isLoading ? (
            <SkeletonBlocks rows={2} />
          ) : leads.data && leads.data.results.length > 0 ? (
            <div className="list">
              {leads.data.results.slice(0, 5).map((l) => (
                <div className="li" key={l.id}>
                  <span className="ini">{initialsOf(l.name)}</span>
                  <div className="t"><b dir="auto">{l.name}</b><small dir="auto">{l.company || l.email || l.phone}</small></div>
                </div>
              ))}
            </div>
          ) : (
            <Empty title={t("dash.noContacts")}>{t("dash.noContactsText")}</Empty>
          )}
        </div>
        <div className="panel card">
          <div className="head">
            <h2><BrandDots size="s" />{t("dash.plan")}</h2>
            <span className={`pill ${sub.live ? "accent" : "warn"}`}>{plan?.name ?? (sub.status === "none" ? t("dash.noPlan") : sub.plan_code ?? t("dash.planNone"))}</span>
          </div>
          {plan && (
            <div className="usage">
              <div className="l"><span>{t("dash.cardsUsed")}</span><b>{t("dash.usedOf", { used: number(current.card_count), total: number(cardsTotal) })}</b></div>
              <div className="t"><i style={{ width: `${Math.min(100, (current.card_count / Math.max(1, cardsTotal)) * 100)}%` }} /></div>
            </div>
          )}
          {sub.ends_at && (
            <div className="usage">
              <div className="l"><span>{sub.status === "expired" ? t("dash.endedOn") : t("dash.renewsOn")}</span><b>{date(sub.ends_at, { day: "numeric", month: "short", year: "numeric" })}</b></div>
            </div>
          )}
          <Link className="btn ghost" href="/app/billing">{t("dash.managePlan")}</Link>
        </div>
      </div>
    </div>
  );
}
