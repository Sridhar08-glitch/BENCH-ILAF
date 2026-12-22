"use client";

// "More settings" > Discover: list this card in Network's Discover, with the few details people see there.
import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { SkeletonBlocks, useToast } from "@/components/app/ui";
import { ToggleRow } from "@/components/app/Switch";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { ApiError } from "@/lib/api";
import { countryOptions } from "@/lib/countries";
import { useFlags } from "@/lib/flags";
import { useWorkspaceDetail } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { netApi } from "@/lib/network/api";
import { HEADLINE_MAX, TAGS_MAX, TAG_LEN, cleanTags } from "@/lib/network/filters";
import { useListing } from "@/lib/network/hooks";
import { INDUSTRIES, type Listing, type LockReason } from "@/lib/network/types";
import { INDUSTRY_KEYS } from "@/components/network/shared";
import type { Card } from "@/lib/types";
import s from "@/components/network/network.module.css";

const EMPTY: Listing = { listed: false, industry: "", city: "", country: "", headline: "", tags: [] };
const REASONS: LockReason[] = ["not_published", "suspended", "company_disabled", "banned"];

/** The reason the server gives with a 403 network_not_allowed, when it is one we know. */
function lockOf(e: unknown): LockReason | null {
  if (!(e instanceof ApiError) || e.code !== "network_not_allowed") return null;
  const r = e.data?.reason;
  return typeof r === "string" && (REASONS as string[]).includes(r) ? (r as LockReason) : null;
}

export function DiscoverPanel({ card }: { card: Card }) {
  const { t, locale } = useI18n();
  const { isManager, isCompany } = useWs();
  const on = useFlags(card.workspace_id).network;
  const toast = useToast();
  const qc = useQueryClient();
  const detail = useWorkspaceDetail(isCompany ? card.workspace_id : "");
  // What we know before asking the server: an unpublished or suspended card, a company that keeps Discover off.
  const known: LockReason | null =
    card.status === "suspended" ? "suspended" : card.status !== "published" ? "not_published" : isCompany && detail.data && detail.data.network_discover === false ? "company_disabled" : null;
  const q = useListing(card.id, on);
  const [draft, setDraft] = useState<Listing>(EMPTY);
  const [tag, setTag] = useState("");
  const [busy, setBusy] = useState(false);
  const [serverLock, setServerLock] = useState<LockReason | null>(null);
  const countries = useMemo(() => countryOptions(locale), [locale]);
  useEffect(() => { if (q.data) setDraft({ ...EMPTY, ...q.data, tags: q.data.tags ?? [] }); }, [q.data]);
  if (!on) return null;
  const lock = known ?? serverLock ?? lockOf(q.error);
  const set = (patch: Partial<Listing>) => setDraft((d) => ({ ...d, ...patch }));
  const addTag = () => {
    const next = cleanTags([...draft.tags, ...tag.split(",")]);
    set({ tags: next });
    setTag("");
  };
  const save = async (next: Listing) => {
    if (next.listed && !next.industry) { toast(t("network.industryNeeded")); return false; }
    setBusy(true);
    try {
      const saved = await netApi.saveListing(card.id, { ...next, headline: next.headline.trim(), city: next.city.trim(), tags: cleanTags(next.tags) });
      qc.setQueryData(["network", "listing", card.id], saved);
      setDraft({ ...EMPTY, ...saved });
      toast(t("network.listingSaved"));
      return true;
    } catch (e) {
      const why = lockOf(e);
      if (why) setServerLock(why);
      toast(apiErrorText(e, t));
      return false;
    } finally {
      setBusy(false);
    }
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
