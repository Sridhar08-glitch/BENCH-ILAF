"use client";

// The shop's own rules for one card: delivery fee, least order, pickup only, a note for the checkout and a "closed" switch.
// The server applies them to every order; the checkout shows them to the buyer first.
import Link from "next/link";
import { useEffect, useState } from "react";
import { MAX_INSTAGRAM_POSTS, addPost, movePost, removePost } from "@/lib/commerce/instagram";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { commerceApi, commerceKeys, type StoreSettings } from "@/lib/api-commerce";
import { SellingNotForIndividual, isNotForIndividual } from "./SellingNotForIndividual";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

const AMOUNT = /^\d{1,7}([.,]\d{1,2})?$/;

interface Draft {
  delivery_fee: string;
  min_order: string;
  pickup_only: boolean;
  checkout_note: string;
  closed: boolean;
  closed_message: string;
  instagram_posts: string[];
  venue_mode: "shop" | "restaurant";
  dine_in_enabled: boolean;
  pickup_enabled: boolean;
  delivery_enabled: boolean;
  table_ordering: boolean;
  call_waiter_enabled: boolean;
  /** Minutes as typed; empty means none. */
  prep_time_minutes: string;
  service_note: string;
  enforce_hours: boolean;
}

/** "0.00" shows as an empty box, so a free shop has nothing to read. */
function show(v: string): string {
  return Number(v) > 0 ? v : "";
}

function toDraft(s: StoreSettings): Draft {
  return {
    ...s, delivery_fee: show(s.delivery_fee), min_order: show(s.min_order),
    venue_mode: s.venue_mode ?? "shop", dine_in_enabled: s.dine_in_enabled ?? false, pickup_enabled: s.pickup_enabled ?? true, delivery_enabled: s.delivery_enabled ?? true,
    table_ordering: s.table_ordering ?? true, call_waiter_enabled: s.call_waiter_enabled ?? false, enforce_hours: s.enforce_hours ?? false,
    prep_time_minutes: s.prep_time_minutes ? String(s.prep_time_minutes) : "", service_note: s.service_note ?? "",
  };
}

const PREP = /^\d{1,3}$/;

export function StoreSettingsPanel({ cardId }: { cardId: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: commerceKeys.storeSettings(cardId), queryFn: () => commerceApi.storeSettings(cardId) });
  const [d, setD] = useState<Draft | null>(null);
  const [link, setLink] = useState("");
  const [linkErr, setLinkErr] = useState("");
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (q.data) setD(toDraft(q.data));
  }, [q.data]);
  const save = useMutation({
    mutationFn: (v: Draft) =>
      commerceApi.saveStoreSettings(cardId, {
        ...v,
        delivery_fee: v.delivery_fee.trim().replace(",", ".") || "0",
        min_order: v.min_order.trim().replace(",", ".") || "0",
        prep_time_minutes: Number(v.prep_time_minutes.trim() || "0"),
      }),
    onSuccess: (next) => {
      qc.setQueryData(commerceKeys.storeSettings(cardId), next);
      setD(toDraft(next));
      toast(t("commerce.storeSaved"));
    },
    onError: (e) => (isNotForIndividual(e) ? setBlocked(true) : toast(apiErrorText(e, t, "commerce.storeSaveFailed"))),
  });

  if (blocked) return <SellingNotForIndividual />;
  if (q.isLoading || (!d && !q.error)) return <SkeletonBlocks rows={2} />;
  if (q.error || !d) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const feeBad = d.delivery_fee.trim() !== "" && !AMOUNT.test(d.delivery_fee.trim());
  const minBad = d.min_order.trim() !== "" && !AMOUNT.test(d.min_order.trim());
  const restaurant = d.venue_mode === "restaurant";
  const prepBad = d.prep_time_minutes.trim() !== "" && (!PREP.test(d.prep_time_minutes.trim()) || Number(d.prep_time_minutes) > 240);
  const noType = restaurant && !d.dine_in_enabled && !d.pickup_enabled && !d.delivery_enabled;
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const addLink = () => {
    if (!link.trim()) return;
    const r = addPost(d.instagram_posts, link);
    if (!r.ok) {
      setLinkErr(t(r.reason === "invalid" ? "commerce.igBad" : r.reason === "duplicate" ? "commerce.igDuplicate" : "commerce.igFull"));
      return;
    }
    setLinkErr("");
    setLink("");
    set({ instagram_posts: r.posts });
  };
  return (
    <form
      className="panel card"
      style={{ marginBlockStart: 16 }}
      data-store-settings
      onSubmit={(e) => {
        e.preventDefault();
        if (!feeBad && !minBad && !prepBad && !noType) save.mutate(d);
      }}
    >
      <h2 style={{ marginBlockStart: 0 }}>{t("commerce.storeTitle")}</h2>
      <p className="hint">{t("commerce.storeSub")}</p>
      <div className="two">
        <label>
          <span>{t("commerce.storeFee")}</span>
          <input className="ltr" inputMode="decimal" value={d.delivery_fee} disabled={d.pickup_only && !restaurant} aria-invalid={feeBad} onChange={(e) => set({ delivery_fee: e.target.value })} />
          {feeBad && <span className="err" role="alert">{t("commerce.storeBadAmount")}</span>}
        </label>
        <label>
          <span>{t("commerce.storeMin")}</span>
          <input className="ltr" inputMode="decimal" value={d.min_order} aria-invalid={minBad} onChange={(e) => set({ min_order: e.target.value })} />
          {minBad && <span className="err" role="alert">{t("commerce.storeBadAmount")}</span>}
        </label>
      </div>
      {!restaurant && (
        <label className="chkrow">
          <input type="checkbox" className="chk" checked={d.pickup_only} onChange={(e) => set({ pickup_only: e.target.checked })} />
          <span>{t("commerce.storePickup")}</span>
        </label>
      )}
      <label>
        <span>{t("commerce.storeNote")}</span>
        <textarea dir="auto" rows={2} maxLength={200} value={d.checkout_note} onChange={(e) => set({ checkout_note: e.target.value })} />
        <span className="hint">{t("commerce.storeNoteHint")}</span>
      </label>
      <label className="chkrow">
        <input type="checkbox" className="chk" checked={d.closed} onChange={(e) => set({ closed: e.target.checked })} />
        <span>{t("commerce.storeClosed")}</span>
      </label>
      {d.closed && (
        <label>
          <span>{t("commerce.storeClosedMsg")}</span>
          <input dir="auto" maxLength={200} value={d.closed_message} onChange={(e) => set({ closed_message: e.target.value })} />
        </label>
      )}
      <fieldset data-venue-settings style={{ border: 0, padding: 0, margin: "12px 0 0" }}>
        <legend style={{ fontWeight: 600, padding: 0 }}>{t("commerce.vnTitle")}</legend>
        <p className="hint">{t("commerce.vnSub")}</p>
        <label className="chkrow">
          <input type="checkbox" className="chk" checked={restaurant} onChange={(e) => set({ venue_mode: e.target.checked ? "restaurant" : "shop" })} />
          <span>{t("commerce.vnOn")}</span>
        </label>
        {restaurant && (
          <>
            <label className="chkrow">
              <input type="checkbox" className="chk" checked={d.dine_in_enabled} onChange={(e) => set({ dine_in_enabled: e.target.checked })} />
              <span>{t("commerce.vnDineIn")}</span>
            </label>
            <label className="chkrow">
              <input type="checkbox" className="chk" checked={d.pickup_enabled} onChange={(e) => set({ pickup_enabled: e.target.checked })} />
              <span>{t("commerce.vnPickup")}</span>
            </label>
            <label className="chkrow">
              <input type="checkbox" className="chk" checked={d.delivery_enabled} onChange={(e) => set({ delivery_enabled: e.target.checked })} />
              <span>{t("commerce.vnDelivery")}</span>
            </label>
            {noType && <span className="err" role="alert">{t("commerce.vnNeedOne")}</span>}
            {d.dine_in_enabled && (
              <label className="chkrow">
                <input type="checkbox" className="chk" checked={d.table_ordering} onChange={(e) => set({ table_ordering: e.target.checked })} />
                <span>{t("commerce.vnTableOrdering")}</span>
              </label>
            )}
            <label className="chkrow">
              <input type="checkbox" className="chk" checked={d.call_waiter_enabled} onChange={(e) => set({ call_waiter_enabled: e.target.checked })} />
              <span>{t("commerce.vnCallWaiter")}</span>
            </label>
            <div className="two">
              <label>
                <span>{t("commerce.vnPrep")}</span>
                <input className="ltr" inputMode="numeric" value={d.prep_time_minutes} aria-invalid={prepBad} onChange={(e) => set({ prep_time_minutes: e.target.value })} />
                {prepBad ? <span className="err" role="alert">{t("commerce.vnPrepBad")}</span> : <span className="hint">{t("commerce.vnPrepHint")}</span>}
              </label>
              <label>
                <span>{t("commerce.vnNote")}</span>
                <input dir="auto" maxLength={200} value={d.service_note} onChange={(e) => set({ service_note: e.target.value })} />
                <span className="hint">{t("commerce.vnNoteHint")}</span>
              </label>
            </div>
            <label className="chkrow">
              <input type="checkbox" className="chk" checked={d.enforce_hours} onChange={(e) => set({ enforce_hours: e.target.checked })} />
              <span>{t("commerce.vnEnforce")}</span>
            </label>
            <span className="hint">{t("commerce.vnEnforceHint")}</span>
            {q.data?.venue_mode === "restaurant" && (
              <div className="row" style={{ gap: 8, flexWrap: "wrap", marginBlockStart: 8 }}>
                <Link className="btn ghost sm" href="/app/products/tables" data-tables-link>{t("commerce.vnTablesLink")}</Link>
                <Link className="btn ghost sm" href="/app/kitchen" data-kitchen-link>{t("commerce.vnKitchenLink")}</Link>
              </div>
            )}
          </>
        )}
      </fieldset>
      <fieldset data-instagram-posts style={{ border: 0, padding: 0, margin: "12px 0 0" }}>
        <legend style={{ fontWeight: 600, padding: 0 }}>{t("commerce.igTitle")}</legend>
        <p className="hint">{t("commerce.igSub")}</p>
        {d.instagram_posts.length > 0 && (
          <ol style={{ listStyle: "none", margin: "0 0 8px", padding: 0, display: "grid", gap: 6 }}>
            {d.instagram_posts.map((p, i) => (
              <li key={p} className="row" style={{ gap: 6 }}>
                <span className="ltr" style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", fontSize: 13 }}>{p.replace("https://www.instagram.com/", "")}</span>
                <button type="button" className="btn ghost" disabled={i === 0} aria-label={t("commerce.igUp", { n: String(i + 1) })} onClick={() => set({ instagram_posts: movePost(d.instagram_posts, i, -1) })}>↑</button>
                <button type="button" className="btn ghost" disabled={i === d.instagram_posts.length - 1} aria-label={t("commerce.igDown", { n: String(i + 1) })} onClick={() => set({ instagram_posts: movePost(d.instagram_posts, i, 1) })}>↓</button>
                <button type="button" className="btn ghost" aria-label={t("commerce.igRemove", { n: String(i + 1) })} onClick={() => set({ instagram_posts: removePost(d.instagram_posts, i) })}>×</button>
              </li>
            ))}
          </ol>
        )}
        <div className="row" style={{ gap: 6 }}>
          <input
            className="ltr"
            style={{ flex: 1, minWidth: 0 }}
            inputMode="url"
            placeholder="https://www.instagram.com/p/…"
            aria-label={t("commerce.igLabel")}
            aria-invalid={linkErr !== ""}
            value={link}
            disabled={d.instagram_posts.length >= MAX_INSTAGRAM_POSTS}
            onChange={(e) => { setLink(e.target.value); setLinkErr(""); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLink(); } }}
          />
          <button type="button" className="btn ghost" disabled={d.instagram_posts.length >= MAX_INSTAGRAM_POSTS} onClick={addLink}>{t("commerce.igAdd")}</button>
        </div>
        {linkErr && <span className="err" role="alert">{linkErr}</span>}
      </fieldset>
      <div className="row">
        <button type="submit" className="btn" disabled={save.isPending || feeBad || minBad || prepBad || noType}>{t("commerce.storeSave")}</button>
      </div>
    </form>
  );
}
