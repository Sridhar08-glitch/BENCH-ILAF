"use client";

// "More settings" > Discover: list this card in Network's Discover, with the few details people see there.
// The listing itself (load, lock reasons, save) lives in useDiscoverListing, shared with the offer shown right after publishing.
import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { useMemo, useState } from "react";
import { SkeletonBlocks } from "@/components/app/ui";
import { ToggleRow } from "@/components/app/Switch";
import { Icon } from "@/components/Icon";
import { countryOptions } from "@/lib/countries";
import { useI18n } from "@/lib/i18n/client";
import { HEADLINE_MAX, TAGS_MAX, TAG_LEN, cleanTags } from "@/lib/network/filters";
import { INDUSTRIES, type LockReason } from "@/lib/network/types";
import { INDUSTRY_KEYS } from "@/components/network/shared";
import { useDiscoverListing } from "@/components/network/useDiscoverListing";
import type { Card } from "@/lib/types";
import s from "@/components/network/network.module.css";

export function DiscoverPanel({ card }: { card: Card }) {
  const { t, locale } = useI18n();
  const { on, query: q, draft, set, save, busy, lock, isDraft, isManager, isCompany } = useDiscoverListing(card);
  const [tag, setTag] = useState("");
  const countries = useMemo(() => countryOptions(locale), [locale]);
  if (!on) return null;
  const addTag = () => {
    const next = cleanTags([...draft.tags, ...tag.split(",")]);
    set({ tags: next });
    setTag("");
  };

  const lockText: Record<LockReason, string> = {
    not_published: t("network.lockNotPublished"),
    suspended: t("network.lockSuspended"),
    company_disabled: t("network.lockCompany"),
    banned: t("network.lockBanned"),
  };

  return (
    <div className={s.panel} aria-label={t("network.panelTitle")} role="group">
      <div className="sechead"><Icon name="users" size="s" />{t("network.panelTitle")}</div>
      <p className="hint">{t("network.panelSub")}</p>

      {lock && (
        <div className={s.lockbox} role="status">
          <Icon name="lock" size="s" />
          <span>
            {lockText[lock]}{" "}
            {lock === "company_disabled" && (isManager && isCompany
              ? <Link href="/app/settings/company">{t("network.lockCompanyAdmin")}</Link>
              : <b>{t("network.lockCompanyEmployee")}</b>)}
          </span>
        </div>
      )}

      {!lock && isDraft && (
        <p className="hint" role="status"><Icon name="clock" size="s" /> {t("network.draftNote")}</p>
      )}

      {q.isLoading ? <SkeletonBlocks rows={2} /> : (
        <>
          <ToggleRow
            first title={t("network.listToggle")} hint={t("network.listHint")} checked={draft.listed} disabled={!!lock || busy}
            onChange={(v) => { const next = { ...draft, listed: v }; set({ listed: v }); void save(next).then((ok) => { if (!ok) set({ listed: !v }); }); }}
          />
          <div className={s.public}>
            <b>{t("network.publicHead")}</b>
            {t("network.publicText")}{" "}
            {t("network.dir.optInNote", { app: APP_NAME })}{" "}
            <Link href="/app/settings/privacy">{t("network.privacyLink")}</Link>
          </div>
          <fieldset disabled={!!lock} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 12 }}>
            <label className={s.field}>
              {t("network.industryLabel")}
              <select value={draft.industry} onChange={(e) => set({ industry: e.target.value })}>
                <option value="">{t("network.chooseIndustry")}</option>
                {INDUSTRIES.map((i) => <option key={i} value={i}>{t(INDUSTRY_KEYS[i])}</option>)}
              </select>
            </label>
            <div className={s.twocol}>
              <label className={s.field}>
                {t("network.cityLabel")}
                <input type="text" dir="auto" maxLength={80} value={draft.city} onChange={(e) => set({ city: e.target.value })} />
              </label>
              <label className={s.field}>
                {t("network.countryLabel")}
                <select value={draft.country} onChange={(e) => set({ country: e.target.value })}>
                  <option value="">{t("network.countryAll")}</option>
                  {countries.map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
                </select>
              </label>
            </div>
            <label className={s.field}>
              {t("network.headlineLabel")}
              <input type="text" dir="auto" maxLength={HEADLINE_MAX} value={draft.headline} placeholder={t("network.headlinePlaceholder")} onChange={(e) => set({ headline: e.target.value })} />
              <span className={s.counter}>{t("network.headlineCount", { n: [...draft.headline].length, max: HEADLINE_MAX })}</span>
            </label>
            <div className={s.field}>
              <label htmlFor="net-tag">{t("network.tagsLabel")}</label>
              {draft.tags.length > 0 && (
                <div className={s.taglist}>
                  {draft.tags.map((x) => (
                    <span key={x} className={s.tagx} dir="auto">{x}
                      <button type="button" aria-label={t("network.tagRemove", { tag: x })} onClick={() => set({ tags: draft.tags.filter((y) => y !== x) })}><Icon name="x2" size="s" /></button>
                    </span>
                  ))}
                </div>
              )}
              {draft.tags.length < TAGS_MAX && (
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    id="net-tag" type="text" dir="auto" maxLength={TAG_LEN} value={tag} placeholder={t("network.tagPlaceholder")} aria-describedby="net-tag-hint" style={{ flex: 1 }}
                    onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(); } }}
                  />
                  <button type="button" className={`${s.btn} ${s.ghost} ${s.sm}`} disabled={!tag.trim()} onClick={addTag}>{t("network.tagAdd")}</button>
                </div>
              )}
              <span id="net-tag-hint" className="hint">{t("network.tagsHint", { max: TAGS_MAX })}</span>
            </div>
            <div className={s.actions} style={{ justifyContent: "flex-start" }}>
              <button type="button" className={s.btn} disabled={busy || !!lock} onClick={() => void save(draft)}>{t("network.saveListing")}</button>
            </div>
          </fieldset>
        </>
      )}
    </div>
  );
}
