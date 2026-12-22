"use client";

// The two plan cards of Home: "Grow with a Company plan" for a personal owner, and the list of Enterprise features a Company plan
// does not have yet. They only explain and link: choosing a plan happens on the billing page, the quote form is there too.
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { BrandDots } from "@/components/app/BrandDots";
import { LOCKED_FEATURES } from "@/components/app/lockedFeatures";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { DemoCards } from "./DemoCards";
import { ENTERPRISE_FORM_HREF } from "@/lib/enterprise";
import { commerceApi, commerceKeys } from "@/lib/api-commerce";
import { commerceCards } from "@/lib/card-order";
import { storeStepsDone, type StoreStepId } from "@/lib/home-store";
import { fromPrice, recommendedPlan } from "@/lib/billing/offer";
import { planName } from "@/lib/billing/plans";
import { useAudit, useCards, usePlans, useWorkspaceDetail } from "@/lib/hooks";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { missingFeatures } from "@/lib/plan";
import type { AccountType } from "@/lib/types";
import { useGuideState } from "@/lib/guide/hooks";
import { nextStep, planSteps, stepsDone } from "./planSetup";
import s from "./home.module.css";

export function PersonalUpsell() {
  const { t } = useI18n();
  const benefits = [t("dash.planPersonal1"), t("dash.planPersonal2"), t("dash.planPersonal3")];
  return (
    <section className={`panel card ${s.plan}`} aria-labelledby="plan-up-title" data-testid="personal-upsell">
      <div className={s.planCopy}>
        <h2 id="plan-up-title"><BrandDots size="s" />{t("dash.planPersonalTitle")}</h2>
        <p>{t("dash.planPersonalText")}</p>
        <ul className={s.planList}>
          {benefits.map((b) => (
            <li key={b}><span className={s.planTick}><Icon name="check" size="s" /></span>{b}</li>
          ))}
        </ul>
        <Link className="btn" href="/app/billing">{t("dash.planPersonalCta")}</Link>
      </div>
      <DemoCards />
    </section>
  );
}

/** The one calm card of a free trial (no paid features): what the account type would unlock, and the way to the plans. */
export function TrialUpgrade({ accountType }: { accountType?: AccountType }) {
  const { t, money, locale } = useI18n();
  const plans = usePlans();
  const plan = recommendedPlan(plans.data, accountType);
  const from = plan ? fromPrice(plan) : null;
  const unit = from ? (from.interval === "month" ? (from.perSeat ? "billing.perSeatMonth" : "billing.perMonth") : from.perSeat ? "billing.perSeatYear" : "billing.perYear") : null;
  const text = accountType === "home_business" ? t("dash.trialHome") : accountType === "company" || accountType === "enterprise" ? t("dash.trialCompany") : t("dash.trialPersonal");
  return (
    <section className={`panel card ${s.plan}`} aria-labelledby="trial-up-title" data-testid="trial-upgrade">
      <div className={s.planCopy}>
        <h2 id="trial-up-title"><BrandDots size="s" />{t("dash.trialTitle")}</h2>
        <p>{text}</p>
        {plan && (
          <p data-testid="trial-plan"><b>{plan.by_quote || !from || !unit ? t("dash.trialPlanQuote", { name: planName(plan, locale) }) : t("dash.trialPlan", { name: planName(plan, locale), price: `${money(from.minor, plan.currency)} ${t(unit)}` })}</b></p>
        )}
        <div className={s.planActs}><Link className="btn" href="/app/billing">{t("dash.trialCta")}</Link></div>
      </div>
    </section>
  );
}

export function EnterpriseTeaser() {
  const { t, number } = useI18n();
  const { role, has } = useWs();
  const missing = missingFeatures(has);
  if (missing.length === 0) return null;
  return (
    <section className={`panel card ${s.plan} ${s.planDark}`} aria-labelledby="plan-ent-title" data-testid="enterprise-teaser">
      <div className={s.planCopy}>
        <h2 id="plan-ent-title"><BrandDots size="s" />{t("dash.planTeaserTitle")}</h2>
        <p>{t("dash.planTeaserText", { n: number(missing.length) })}</p>
        <ul className={s.featChips}>
          {missing.map((f) => (
            <li key={f}><Icon name={LOCKED_FEATURES[f].icon} size="s" />{t(LOCKED_FEATURES[f].name)}<Icon name="lock" size="s" /></li>
          ))}
        </ul>
        <div className={s.planActs}>
          {role === "owner" ? <Link className="btn" href={ENTERPRISE_FORM_HREF}>{t("dash.planTeaserCta")}</Link> : <small>{t("dash.planTeaserAdmin")}</small>}
          <Link className="btn ghost" href="/app/billing">{t("dash.lockSeePlans")}</Link>
        </div>
      </div>
    </section>
  );
}

/** Home business owners: a short setup checklist, and the three things they do every day. */
export function HomeStore() {
  const { t, number } = useI18n();
  const { current, isManager, user } = useWs();
  const cards = useCards(current.id);
  const card = commerceCards(cards.data ?? [], user.id, isManager).sort((x, y) => Number(!!y.is_default) - Number(!!x.is_default))[0] ?? null;
  const products = useQuery({ queryKey: commerceKeys.products(card?.id ?? ""), queryFn: () => commerceApi.products(card!.id), enabled: !!card });
  const store = useQuery({ queryKey: commerceKeys.storeSettings(card?.id ?? ""), queryFn: () => commerceApi.storeSettings(card!.id), enabled: !!card });
  const done = storeStepsDone({ productCount: products.data?.length ?? 0, items: card?.items, instagramPosts: store.data?.instagram_posts?.length ?? 0 });
  const editor = card ? `/app/cards/${card.id}?step=buttons` : "/app/cards";
  const steps: { id: StoreStepId; label: MessageKey; href: string }[] = [
    { id: "product", label: tk("dash.storeStepProduct"), href: "/app/products" },
    { id: "whatsapp", label: tk("dash.storeStepWhatsApp"), href: editor },
    { id: "instagram", label: tk("dash.storeStepInstagram"), href: editor },
    { id: "share", label: tk("dash.storeStepShare"), href: "/app/share" },
  ];
  const count = steps.filter((x) => done[x.id]).length;
  return (
    <section className={`panel card ${s.plan}`} aria-labelledby="home-store-title" data-testid="home-store" data-guide="home-store">
      <div className={s.planCopy}>
        <h2 id="home-store-title"><BrandDots size="s" />{t("dash.storeTitle")}</h2>
        <p>{t("dash.storeText")}</p>
        <ul className={s.planList} aria-label={t("dash.storeStepsAria")}>
          {steps.map((x) => (
            <li key={x.id} data-done={done[x.id]}>
              <span className={s.planTick} aria-hidden="true">{done[x.id] ? <Icon name="check" size="s" /> : null}</span>
              <Link href={x.href} style={done[x.id] ? { textDecoration: "line-through", opacity: 0.7 } : undefined}>{t(x.label)}</Link>
            </li>
          ))}
        </ul>
        <small>{t("dash.storeStepsDone", { done: number(count), total: number(steps.length) })}</small>
        <div className={s.planActs}>
          <Link className="btn" href="/app/products">{t("dash.storeProducts")}</Link>
          <Link className="btn ghost" href="/app/orders">{t("dash.storeOrders")}</Link>
          <Link className="btn ghost" href="/app/share">{t("dash.storeShare")}</Link>
        </div>
      </div>
    </section>
  );
}

/** Someone who signed up as a company or enterprise but still has a personal workspace: the next step is a plan or a quote. */
export function CompanySetup({ enterprise }: { enterprise: boolean }) {
  const { t } = useI18n();
  return (
    <section className={`panel card ${s.plan}`} aria-labelledby="company-setup-title" data-testid="company-setup" data-guide="company-setup">
      <div className={s.planCopy}>
        <h2 id="company-setup-title"><BrandDots size="s" />{t("dash.setupTitle")}</h2>
        <p>{t(enterprise ? "dash.setupTextEnterprise" : "dash.setupTextCompany")}</p>
        <div className={s.planActs}>
          {enterprise ? <Link className="btn" href={ENTERPRISE_FORM_HREF}>{t("dash.setupQuote")}</Link> : <Link className="btn" href="/app/billing">{t("dash.setupPlans")}</Link>}
          {!enterprise && <Link className="btn ghost" href={ENTERPRISE_FORM_HREF}>{t("dash.setupQuote")}</Link>}
        </div>
      </div>
    </section>
  );
}

/** The next steps of a Company (brand, invite, first lead) or an Enterprise owner (departments, directory, integrations, domain, activity log). */
export function PlanChecklist({ kind }: { kind: "company" | "enterprise" }) {
  const { t, number } = useI18n();
  const { current } = useWs();
  const { ctx } = useGuideState();
  const detail = useWorkspaceDetail(current.id);
  const audit = useAudit(kind === "enterprise" ? current.id : "", { page_size: 1 });
  const steps = planSteps(kind, {
    brandLogo: ctx.brand_logo_set,
    brandColours: ctx.brand_colours_set,
    teamSize: ctx.team_size,
    leads: ctx.leads_count,
    departments: ctx.departments_count,
    directoryEnabled: ctx.directory_enabled,
    webhooks: ctx.webhooks_count,
    customDomain: detail.data?.custom_domain ?? null,
    auditEvents: audit.data?.count ?? 0,
  }, current.subscription.feature_keys);
  const done = stepsDone(steps);
  const next = nextStep(steps);
  if (steps.length === 0) return null;
  return (
    <section className={`panel card ${s.plan}`} aria-labelledby="plan-check-title" data-testid={`plan-checklist-${kind}`} data-guide="plan-checklist">
      <div className={s.planCopy}>
        <h2 id="plan-check-title"><BrandDots size="s" />{t(kind === "enterprise" ? "dash.planCheckEnterpriseTitle" : "dash.planCheckCompanyTitle")}</h2>
        <p>{t(kind === "enterprise" ? "dash.planCheckEnterpriseText" : "dash.planCheckCompanyText")}</p>
        <ul className={s.todo} aria-label={t("dash.planCheckAria")}>
          {steps.map((x) => (
            <li key={x.id} data-done={x.done}>
              <span className={`${s.planTick} ${x.done ? "" : s.todoOpen}`} aria-hidden="true">{x.done ? <Icon name="check" size="s" /> : null}</span>
              <Link href={x.href}><b>{t(x.title)}</b><small>{t(x.text)}</small></Link>
            </li>
          ))}
        </ul>
        <span className={s.todoBar} aria-hidden="true"><i style={{ inlineSize: `${(done / steps.length) * 100}%` }} /></span>
        <small>{next ? t("dash.storeStepsDone", { done: number(done), total: number(steps.length) }) : t("dash.planCheckAllDone")}</small>
      </div>
    </section>
  );
}
