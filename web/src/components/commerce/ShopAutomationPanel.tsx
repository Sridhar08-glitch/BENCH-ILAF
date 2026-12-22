"use client";

// Loyalty points and the shop's automatic mails for one card: points for spending, the saved-basket reminder and the thank-you
// after delivery. The server keeps the ledger and sends the mail; this only sets the rules and shows them in one sentence.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { commerceApi, commerceKeys, type DiscountCode, type ShopAutomation } from "@/lib/api-commerce";
import { loyaltyPreview } from "@/lib/commerce/shop";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

const AMOUNT = /^\d{1,7}([.,]\d{1,2})?$/;

export function ShopAutomationPanel({ cardId }: { cardId: string }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: commerceKeys.shopAutomation(cardId), queryFn: () => commerceApi.shopAutomation(cardId) });
  const codes = useQuery({ queryKey: commerceKeys.discountCodes(cardId), queryFn: () => commerceApi.discountCodes(cardId) });
  const [d, setD] = useState<ShopAutomation | null>(null);
  useEffect(() => {
    if (q.data) setD(q.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: (v: ShopAutomation) => commerceApi.saveShopAutomation(cardId, { ...v, points_per_unit: v.points_per_unit.replace(",", "."), reward_value: v.reward_value.replace(",", ".") }),
    onSuccess: (next) => {
      qc.setQueryData(commerceKeys.shopAutomation(cardId), next);
      setD(next);
      toast(t("commerce.autoSaved"));
    },
    onError: (e) => toast(apiErrorText(e, t, "commerce.autoSaveFailed")),
  });

  if (q.isLoading || (!d && !q.error)) return <SkeletonBlocks rows={2} />;
  if (q.error || !d) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const set = (patch: Partial<ShopAutomation>) => setD({ ...d, ...patch });
  const ppuBad = !AMOUNT.test(d.points_per_unit.trim()) || Number(d.points_per_unit.replace(",", ".")) <= 0;
  const valueBad = !AMOUNT.test(d.reward_value.trim()) || Number(d.reward_value.replace(",", ".")) <= 0;
  const pointsBad = !Number.isInteger(d.reward_points) || d.reward_points < 1;
  const bad = d.loyalty_enabled && (ppuBad || valueBad || pointsBad);
  const pv = loyaltyPreview(d.points_per_unit);
  const usable = (codes.data ?? []).filter((c: DiscountCode) => c.on);
  return (
    <form
      className="panel card"
      style={{ marginBlockStart: 16 }}
      data-shop-automation
      onSubmit={(e) => {
        e.preventDefault();
        if (!bad) save.mutate(d);
      }}
    >
      <h2 style={{ marginBlockStart: 0 }}>{t("commerce.loyTitle")}</h2>
      <p className="hint">{t("commerce.loySub")}</p>
      <label className="chkrow">
        <input type="checkbox" className="chk" checked={d.loyalty_enabled} onChange={(e) => set({ loyalty_enabled: e.target.checked })} />
        <span>{t("commerce.loyOn")}</span>
      </label>
      {d.loyalty_enabled && (
        <>
          <div className="two">
            <label>
              <span>{t("commerce.loyPerUnit")}</span>
              <input className="ltr" inputMode="decimal" value={d.points_per_unit} aria-invalid={ppuBad} onChange={(e) => set({ points_per_unit: e.target.value })} />
            </label>
            <label>
              <span>{t("commerce.loyRewardPoints")}</span>
              <input className="ltr" inputMode="numeric" value={String(d.reward_points)} aria-invalid={pointsBad} onChange={(e) => set({ reward_points: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
            </label>
          </div>
          <label>
            <span>{t("commerce.loyRewardValue")}</span>
            <input className="ltr" inputMode="decimal" value={d.reward_value} aria-invalid={valueBad} onChange={(e) => set({ reward_value: e.target.value })} />
          </label>
          {!bad && (
            <p className="hint" data-loyalty-preview>{t("commerce.loyPreview", { spend: number(pv.spend), points: number(pv.points), need: number(d.reward_points), off: number(Number(d.reward_value.replace(",", "."))) })}</p>
          )}
          <p className="hint">{t("commerce.loyRules")}</p>
        </>
      )}

      <h3>{t("commerce.autoMailTitle")}</h3>
      <label className="chkrow">
        <input type="checkbox" className="chk" checked={d.basket_reminders_enabled} onChange={(e) => set({ basket_reminders_enabled: e.target.checked })} />
        <span>{t("commerce.autoBasket")}</span>
      </label>
      <p className="hint">{t("commerce.autoBasketHint")}</p>
      <label className="chkrow">
        <input type="checkbox" className="chk" checked={d.followup_enabled} onChange={(e) => set({ followup_enabled: e.target.checked })} />
        <span>{t("commerce.autoFollowup")}</span>
      </label>
      {d.followup_enabled && (
        <>
          <label>
            <span>{t("commerce.autoFollowupText")}</span>
            <textarea dir="auto" rows={2} maxLength={300} value={d.followup_text} onChange={(e) => set({ followup_text: e.target.value })} />
          </label>
          <label>
            <span>{t("commerce.autoFollowupCode")}</span>
            <select value={d.followup_discount_code} onChange={(e) => set({ followup_discount_code: e.target.value })}>
              <option value="">{t("commerce.autoNoCode")}</option>
              {usable.map((c) => <option key={c.id} value={c.code}>{c.code}</option>)}
            </select>
          </label>
        </>
      )}
      <p className="hint">{t("commerce.autoUnsub")}</p>
      <div className="row">
        <button type="submit" className="btn" disabled={save.isPending || bad}>{t("commerce.storeSave")}</button>
      </div>
    </form>
  );
}
