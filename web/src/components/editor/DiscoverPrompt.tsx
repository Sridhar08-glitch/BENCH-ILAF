"use client";

// Right after a card is published: one small popup that offers to list it in Discover, with only the fields that matter
// (the switch, the industry it needs, the city). "Not now" is remembered per card on this device, so nobody is asked on every publish.
// The full form (headline, tags, country) stays in More settings > Discover.
import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { Icon } from "@/components/Icon";
import { ToggleRow } from "@/components/app/Switch";
import { INDUSTRY_KEYS } from "@/components/network/shared";
import { useDiscoverListing } from "@/components/network/useDiscoverListing";
import { APP_NAME } from "@/lib/config";
import { useI18n } from "@/lib/i18n/client";
import { INDUSTRIES } from "@/lib/network/types";
import type { Card } from "@/lib/types";
import s from "@/components/network/network.module.css";

const KEY = (cardId: string) => `discover-prompt-off:${cardId}`;

/** True when the person pressed "Not now" for this card before (on this device). */
export function discoverPromptDismissed(cardId: string): boolean {
  try {
    return localStorage.getItem(KEY(cardId)) === "1";
  } catch {
    return false;
  }
}
export function rememberDismissed(cardId: string) {
  try {
    localStorage.setItem(KEY(cardId), "1");
  } catch {
    /* private window: asked again next time */
  }
}

/**
 * `reason` is why the popup opened: after a publish it closes by itself when there is nothing to offer (already listed, locked,
 * feature off); opened from the Discover button it stays so the person can change the listing.
 */
export function DiscoverPrompt({ card, reason, onClose }: { card: Card; reason: "publish" | "button"; onClose: () => void }) {
  const { t } = useI18n();
  const d = useDiscoverListing(card);
  const [done, setDone] = useState(false);
  const loaded = !d.query.isLoading;
  // Once the person has just switched it on here, the popup stays to say so (the listing is now on, which would otherwise close it).
  const nothingToOffer = !done && (!d.on || !!d.lock || !d.companyAllows || (loaded && d.draft.listed && reason === "publish"));
  useEffect(() => {
    if (loaded && nothingToOffer) onClose();
  }, [loaded, nothingToOffer, onClose]);
  if (!loaded || nothingToOffer) return null;

  const notNow = () => {
    rememberDismissed(card.id);
    onClose();
  };
  const yes = async () => {
    const ok = await d.save({ ...d.draft, listed: true });
    if (ok) setDone(true);
  };

  return (
    <Dialog
      title={done ? t("network.promptDone") : t("network.promptTitle")}
      description={done ? undefined : t("network.promptText", { app: APP_NAME })}
      icon="users"
      onClose={done ? onClose : notNow}
      footer={done ? (
        <button type="button" className="btn" onClick={onClose}>{t("common.close")}</button>
      ) : (
        <>
          <button type="button" className="btn ghost" onClick={notNow}>{t("network.promptNo")}</button>
          <button type="button" className="btn" disabled={d.busy} onClick={() => void yes()}>{t("network.promptYes")}</button>
        </>
      )}
    >
      {done ? (
        <p className="hint"><Icon name="check" size="s" /> {t("network.listHint")}</p>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          <ToggleRow first title={t("network.listToggle")} hint={t("network.listHint")} checked={d.draft.listed} disabled={d.busy} onChange={(v) => d.set({ listed: v })} />
          <label className={s.field}>
            {t("network.industryLabel")}
            <select value={d.draft.industry} onChange={(e) => d.set({ industry: e.target.value })} data-autofocus>
              <option value="">{t("network.chooseIndustry")}</option>
              {INDUSTRIES.map((i) => <option key={i} value={i}>{t(INDUSTRY_KEYS[i])}</option>)}
            </select>
          </label>
          <label className={s.field}>
            {t("network.cityLabel")}
            <input type="text" dir="auto" maxLength={80} value={d.draft.city} onChange={(e) => d.set({ city: e.target.value })} />
          </label>
          {d.isDraft && <p className="hint">{t("network.draftNote")}</p>}
        </div>
      )}
    </Dialog>
  );
}
