"use client";

// The shop's listing in the public marketplace: an opt-in switch, category, tagline and place, what is still missing before the shop can be
// listed, a preview of the listing and the link to the marketplace. Shown only while the product team has the marketplace switched on.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { call } from "@/lib/designs/api";
import { useFlags } from "@/lib/flags";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { MARKET_CATEGORIES, categoryName } from "@/lib/marketplace";

interface Listing {
  enabled: boolean;
  category: string;
  tagline: string;
  city: string;
  country: string;
  hidden_by_staff: boolean;
  checklist: { published_card: boolean; three_products: boolean; shop_open: boolean; plan_store: boolean; products: number };
  ready: boolean;
  listed: boolean;
  preview: { name: string; slug: string; cover_url: string | null; photo_url: string | null };
}
type Draft = Pick<Listing, "enabled" | "category" | "tagline" | "city" | "country">;

const path = (ws: string, card: string) => `workspaces/${ws}/cards/${card}/marketplace`;
const key = (card: string) => ["marketplace-listing", card] as const;
const COUNTRY = /^[A-Za-z]{2}$/;

export function MarketplacePanel({ cardId, wsId }: { cardId: string; wsId: string }) {
  const flags = useFlags(wsId);
  if (!flags.marketplace) return null;
  return <Panel cardId={cardId} wsId={wsId} />;
}

function Panel({ cardId, wsId }: { cardId: string; wsId: string }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: key(cardId), queryFn: () => call<Listing>(path(wsId, cardId)) });
  const [d, setD] = useState<Draft | null>(null);
  useEffect(() => {
    if (q.data) setD({ enabled: q.data.enabled, category: q.data.category, tagline: q.data.tagline, city: q.data.city, country: q.data.country });
  }, [q.data]);
  const save = useMutation({
    mutationFn: (v: Draft) => call<Listing>(path(wsId, cardId), { method: "PUT", body: { ...v, country: v.country.trim().toUpperCase() } }),
    onSuccess: (next) => {
      qc.setQueryData(key(cardId), next);
      toast(t("network.market.panel.saved"));
    },
    onError: (e) => toast(apiErrorText(e, t, "network.market.panel.saveFailed")),
  });

  if (q.isLoading || (!d && !q.error)) return <SkeletonBlocks rows={2} />;
  if (q.error || !d || !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const L = q.data;
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const countryBad = d.country.trim() !== "" && !COUNTRY.test(d.country.trim());
  const missingCategory = d.enabled && !d.category;
  const checks: [boolean, string][] = [
    [L.checklist.published_card, t("network.market.panel.checkPublished")],
    [L.checklist.three_products, t("network.market.panel.checkProducts", { n: number(L.checklist.products) })],
    [L.checklist.shop_open, t("network.market.panel.checkOpen")],
    [L.checklist.plan_store, t("network.market.panel.checkPlan")],
  ];
  return (
    <form
      className="panel card"
      style={{ marginBlockStart: 16 }}
      data-marketplace-panel
      onSubmit={(e) => {
        e.preventDefault();
        if (!countryBad && !missingCategory) save.mutate(d);
      }}
    >
      <h2 style={{ marginBlockStart: 0 }}>{t("network.market.panel.title")}</h2>
      <p className="hint">{t("network.market.panel.sub")}</p>
      {L.hidden_by_staff && <p className="hint" role="alert">{t("network.market.panel.hidden")}</p>}
      <label className="row" style={{ gap: 10, alignItems: "center", minBlockSize: 44 }}>
        <input type="checkbox" checked={d.enabled} disabled={L.hidden_by_staff} onChange={(e) => set({ enabled: e.target.checked })} />
        <span>{t("network.market.panel.enable")}</span>
      </label>
      <div className="two">
        <label>
          <span>{t("network.market.panel.category")}</span>
          <select value={d.category} onChange={(e) => set({ category: e.target.value })} aria-invalid={missingCategory}>
            <option value="">{t("network.market.panel.pickCategory")}</option>
            {MARKET_CATEGORIES.map((c) => <option key={c} value={c}>{categoryName(t, c)}</option>)}
          </select>
        </label>
        <label>
          <span>{t("network.market.panel.tagline")}</span>
          <input dir="auto" maxLength={80} value={d.tagline} onChange={(e) => set({ tagline: e.target.value })} />
          <small className="hint">{t("network.market.panel.taglineHelp")}</small>
        </label>
      </div>
      <div className="two">
        <label>
          <span>{t("network.market.panel.city")}</span>
          <input dir="auto" maxLength={60} value={d.city} onChange={(e) => set({ city: e.target.value })} />
        </label>
        <label>
          <span>{t("network.market.panel.country")}</span>
          <input maxLength={2} value={d.country} onChange={(e) => set({ country: e.target.value })} aria-invalid={countryBad} autoCapitalize="characters" />
          <small className="hint">{t("network.market.panel.countryHelp")}</small>
        </label>
      </div>

      <h3 style={{ fontSize: 15 }}>{t("network.market.panel.checks")}</h3>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
        {checks.map(([ok, label]) => (
          <li key={label} className="row" style={{ gap: 8 }}>
            <span aria-hidden="true">{ok ? "✓" : "✗"}</span>
            <span>{label}</span>
            <span className="hint">{ok ? t("network.market.panel.done") : t("network.market.panel.todo")}</span>
          </li>
        ))}
      </ul>

      <h3 style={{ fontSize: 15 }}>{t("network.market.panel.preview")}</h3>
      <div style={{ border: "1px solid var(--line)", borderRadius: 16, overflow: "hidden", maxInlineSize: 320, background: "var(--surface-2)" }} aria-label={t("network.market.panel.preview")}>
        <div style={{ aspectRatio: "16 / 9", background: "var(--accent)", display: "grid", placeItems: "center", overflow: "hidden" }}>
          {L.preview.cover_url ? <img src={L.preview.cover_url} alt="" style={{ inlineSize: "100%", blockSize: "100%", objectFit: "cover" }} /> : null}
        </div>
        <div style={{ padding: 12, display: "grid", gap: 4 }}>
          <b dir="auto">{L.preview.name}</b>
          {d.tagline && <span className="hint" dir="auto">{d.tagline}</span>}
          <span className="hint" dir="auto">{[d.category ? categoryName(t, d.category) : "", [d.city, d.country.toUpperCase()].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</span>
        </div>
      </div>

      <p className="hint" role="status">{L.listed && d.enabled ? t("network.market.panel.listed") : t("network.market.panel.notListed")}</p>
      <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
        <button type="submit" className="btn" disabled={save.isPending || countryBad || missingCategory}>{t("network.market.panel.save")}</button>
        <Link href="/marketplace" target="_blank" rel="noopener">{t("network.market.panel.link")}</Link>
      </div>
    </form>
  );
}
