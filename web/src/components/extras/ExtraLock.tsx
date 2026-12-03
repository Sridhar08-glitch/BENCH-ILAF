"use client";

// What the editor shows for extras: a locked section with the extra it needs and a buy button, the counters ("3 of 5 products")
// with a button to buy the pack when the limit is reached, and the note of a free trial (extras are locked).
import Link from "next/link";
import { Icon } from "@/components/Icon";
import type { Catalogue, Entitlements, LimitUnit } from "@/lib/extras/api";
import { atLimit, counterOf, extraFor, extraName, isTrial, SECTION_EXTRA } from "@/lib/extras/logic";
import { useI18n } from "@/lib/i18n/client";
import { countedUnit } from "./text";
import x from "./extras.module.css";

/** The note of a card that has no extras yet (free trial, unpaid card). */
export function TrialNote({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  return (
    <div className="notice warn" role="status" data-extras-note="trial">
      <Icon name="lock" />
      <div className="grow">
        <b>{t("extras.trialTitle")}</b>
        {t("extras.trialText")}
        <div style={{ marginBlockStart: 8 }}><button type="button" className="btn sm" onClick={onOpen}>{t("extras.trialButton")}</button></div>
      </div>
    </div>
  );
}

/** The add button of a section the card cannot use yet: names the extra, shows its price and opens the buy screen. */
export function LockedAdd({ kind, cat, ent, onBuy }: { kind: string; cat: Catalogue | null | undefined; ent: Entitlements | null | undefined; onBuy: (extra: string | null) => void }) {
  const { t, locale, money } = useI18n();
  const code = SECTION_EXTRA[kind];
  const extra = code ? extraFor(code, cat) : null;
  const trial = isTrial(ent);
  return (
    <button type="button" className={x.lock} data-locked-section={kind} onClick={() => onBuy(trial ? null : code)}>
      <Icon name="lock" size="s" />
      <span className={x.what}>
        <b>{extra ? t("extras.lockNeeds", { name: extraName(extra, locale) }) : t("extras.lockNeedsGeneric")}</b>
        <small>{trial ? t("extras.lockTrial") : extra ? t("extras.lockBuy", { price: money(extra.price_minor, extra.currency) }) : t("extras.lockBuyGeneric")}</small>
      </span>
    </button>
  );
}

/** "3 of 5 products", with the button to buy more when the card is full. */
export function LimitCounter({ unit, ent, cat, onBuy }: { unit: LimitUnit; ent: Entitlements | null | undefined; cat?: Catalogue | null; onBuy: (extra: string | null) => void }) {
  const { t, locale, money, number } = useI18n();
  const row = counterOf(ent, unit);
  if (!row || row.limit === null) return null;
  const full = atLimit(row);
  const pack = row.pack ?? null;
  const packExtra = pack ? (cat?.extras.find((e) => e.code === pack.code) ?? pack) : null;
  const pct = Math.min(100, Math.round((row.used / Math.max(1, row.limit)) * 100));
  return (
    <div className={x.counter} data-full={full} data-limit-counter={unit}>
      <b>{t("extras.counter", { used: number(row.used), limit: number(row.limit), unit: countedUnit(t, row.limit, unit) })}</b>
      <span className={x.bar} aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
      {full && packExtra && (
        <>
          <span>{t("extras.counterFullPack", { pack: extraName(packExtra, locale) })}</span>
          <button type="button" className="btn sm" onClick={() => onBuy(packExtra.code)}>{t("extras.counterBuy", { price: money(packExtra.price_minor, packExtra.currency) })}</button>
        </>
      )}
      {full && !packExtra && <span>{t("extras.counterFullNoPack")}</span>}
    </div>
  );
}

/** The banner of a company without a live plan: cards and the brand wait for one; Billing stays open. */
export function PlanBanner() {
  const { t } = useI18n();
  return (
    <div className="notice warn" role="status" data-plan-banner>
      <Icon name="crown" />
      <div className={`grow ${x.banner}`}>
        <div><b>{t("extras.bannerTitle")}</b>{t("extras.bannerText")}</div>
        <Link className="btn sm" href="/app/billing">{t("extras.bannerButton")}</Link>
      </div>
    </div>
  );
}
