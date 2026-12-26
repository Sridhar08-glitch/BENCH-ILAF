"use client";

// The one screen after a publish: the card is live. Its QR code, the link with Copy, the ways to share it (WhatsApp, e-mail, the
// device's own share sheet when there is one), "Download QR", and the offer to show the card in Discover (while the Network switch is on
// and the plan allows it). "Not now" on Discover is remembered per card on this device, like the Discover popup before it.
import QRCode from "qrcode";
import { useState } from "react";
import { ToggleRow } from "@/components/app/Switch";
import { QrPreview, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { INDUSTRY_KEYS } from "@/components/network/shared";
import { useDiscoverListing } from "@/components/network/useDiscoverListing";
import { Dialog } from "@/components/ui/Dialog";
import { APP_NAME } from "@/lib/config";
import { useI18n } from "@/lib/i18n/client";
import { INDUSTRIES } from "@/lib/network/types";
import { copyText } from "@/lib/tools/clipboard";
import type { Card } from "@/lib/types";
import { discoverPromptDismissed, rememberDismissed } from "./DiscoverPrompt";
import n from "@/components/network/network.module.css";
import s from "./published.module.css";

async function downloadQr(url: string, name: string) {
  const png = await QRCode.toDataURL(url, { width: 1024, margin: 2, errorCorrectionLevel: "Q", color: { dark: "#070707", light: "#ffffff" } });
  const a = document.createElement("a");
  a.href = png;
  a.download = `${(name || "card").replace(/[^\w؀-ۿ-]+/g, "-")}-qr.png`;
  a.click();
}

export function PublishedDialog({ card, networkOn, onClose }: { card: Card; networkOn: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const url = card.public_url;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const share = () => navigator.share({ title: card.name, url }).catch(() => undefined);
  const copy = async () => toast(t((await copyText(url)) ? "tools.qrLinkCopied" : "tools.qrCopyFailed"));
  return (
    <Dialog title={t("editor.cardLive")} description={t("editor.liveText")} icon="check" onClose={onClose} footer={<button type="button" className="btn" onClick={onClose}>{t("common.done")}</button>}>
      <div className={s.live}>
        <div className={s.qr}><QrPreview text={url} label={t("dash.uiQrFor", { text: card.name })} /></div>
        <div className={s.side}>
          <label className={s.linkLabel}>
            {t("editor.liveLink")}
            <div className="copybox">
              <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="btn ghost sm" onClick={() => void copy()}><Icon name="copy" size="s" />{t("common.copy")}</button>
            </div>
          </label>
          <div className={s.ways}>
            <a className="btn ghost sm" href={`https://wa.me/?text=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer"><Icon name="chat" size="s" />{t("tools.qrWhatsApp")}</a>
            <a className="btn ghost sm" href={`mailto:?subject=${encodeURIComponent(card.name)}&body=${encodeURIComponent(`${url}?s=email`)}`}><Icon name="mail" size="s" />{t("common.email")}</a>
            {canShare && <button type="button" className="btn ghost sm" onClick={() => void share()}><Icon name="share" size="s" />{t("editor.liveShare")}</button>}
            <button type="button" className="btn ghost sm" onClick={() => void downloadQr(url, card.name)}><Icon name="download" size="s" />{t("editor.liveDownloadQr")}</button>
            <a className="btn ghost sm" href={url} target="_blank" rel="noopener noreferrer"><Icon name="eye" size="s" />{t("tools.qrOpenCard")}</a>
          </div>
        </div>
      </div>
      {networkOn && !discoverPromptDismissed(card.id) && <DiscoverSection card={card} />}
    </Dialog>
  );
}

/** The Discover part: the switch, the industry it needs and the city; saved with one button. Nothing when the plan or the company says no. */
function DiscoverSection({ card }: { card: Card }) {
  const { t } = useI18n();
  const { can } = useWs();
  const d = useDiscoverListing(card);
  const [done, setDone] = useState(false);
  const [hidden, setHidden] = useState(false);
  // Only a plan with Discover gets the offer (the listing itself answers slowly for the rest).
  if (hidden || !can("network") || d.query.isLoading || !d.on || d.lock || !d.companyAllows) return null;
  if (done || d.query.data?.listed) {
    return <p className={`hint ${s.listed}`}><Icon name="check" size="s" /> {t("network.promptDone")}</p>;
  }
  const notNow = () => {
    rememberDismissed(card.id);
    setHidden(true);
  };
  const yes = async () => {
    if (await d.save({ ...d.draft, listed: true })) setDone(true);
  };
  return (
    <section className={s.discover} aria-labelledby="live-discover-title">
      <h3 id="live-discover-title"><Icon name="users" size="s" />{t("editor.liveDiscoverTitle")}</h3>
      <p className="hint">{t("network.promptText", { app: APP_NAME })}</p>
      <ToggleRow first title={t("network.listToggle")} hint={t("network.listHint")} checked={d.draft.listed} disabled={d.busy} onChange={(v) => d.set({ listed: v })} />
      <div className={s.fields}>
        <label className={n.field}>
          {t("network.industryLabel")}
          <select value={d.draft.industry} onChange={(e) => d.set({ industry: e.target.value })}>
            <option value="">{t("network.chooseIndustry")}</option>
            {INDUSTRIES.map((i) => <option key={i} value={i}>{t(INDUSTRY_KEYS[i])}</option>)}
          </select>
        </label>
        <label className={n.field}>
          {t("network.cityLabel")}
          <input type="text" dir="auto" maxLength={80} value={d.draft.city} onChange={(e) => d.set({ city: e.target.value })} />
        </label>
      </div>
      {d.isDraft && <p className="hint">{t("network.draftNote")}</p>}
      <div className={s.actions}>
        <button type="button" className="btn ghost sm" onClick={notNow}>{t("network.promptNo")}</button>
        <button type="button" className="btn sm" disabled={d.busy} onClick={() => void yes()}>{t("network.promptYes")}</button>
      </div>
    </section>
  );
}
