"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import styles from "./PublicCard.module.css";
import { CardBehaviour, type TabGroup } from "@/components/card/CardBehaviour";
import { SaveSheet } from "@/components/card/SaveSheet";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";
import { parseVcard, type ContactPreview } from "@/lib/card/vcard";
import { fetchVcardText, sendEvent } from "@/lib/public-api";
import type { EventSource, PublicFeatures } from "@/lib/types";
import { DesktopSide, DesktopTop, lightText } from "./DesktopChrome";
import { CommerceLayer } from "./CommerceLayer";
import type { CardHours } from "./MenuPage";
import { ExchangeDialog, MeetingDialog } from "./ExchangeDialogs";
import { VerifiedBadge } from "@/components/card/VerifiedBadge";
import { PackFrame, type PackFrameState } from "@/components/packs/PackFrame";
import { buildBench, type BenchSource } from "@/lib/packs/bridge";
import type { CardPackInfo } from "@/lib/types";
import { API_PUBLIC_URL } from "@/lib/config";
import type { Locale } from "@/lib/i18n/config";

/** A company design to draw in place of the normal card (the page decided it is safe to). */
export interface PackDraw {
  info: CardPackInfo;
  source: BenchSource;
  locale: Locale;
  /** The default words of each button kind used, in the card's language. */
  kindLabels: Record<string, string>;
  saveLabel: string;
  frameTitle: string;
}

interface Props {
  code: string;
  /** Set when the card shows a company design: the design fills the card area, and what is around the card stays. */
  pack?: PackDraw;
  source: EventSource | null;
  /** The few card fields the buttons around the card need (share, Save contact). */
  contact: { name: string; title: string; company: string; publicUrl: string; vcardUrl: string; photoUrl: string | null };
  pageVars: Record<string, string>;
  kinds: string[];
  /** The seller's WhatsApp link (their WhatsApp button), used to send an order as a message. */
  whatsapp?: string | null;
  tabs?: Partial<Record<TabGroup, string>>;
  /** Which "Add to Wallet" buttons work for this card (from the card data). */
  wallet?: { apple: boolean; google: boolean };
  /** The exchange-contact settings and whether the built-in meeting form is on this card. */
  features?: PublicFeatures;
  /** The company's proven e-mail domain: shows the "Verified company" badge under the card. */
  verifiedDomain?: string | null;
  /** A personal card whose owner proved their e-mail address: shows the "Verified person" badge. */
  ownerVerified?: boolean;
  play: boolean;
  /** The card markup, drawn on the server. */
  children: ReactNode;
  /** The rich sections under the card (video, products, hours...), drawn on the server. */
  sections?: ReactNode;
  /** The card's opening hours (restaurant menu: open now, pickup times). */
  hours?: CardHours | null;
  /** The end of the page (QR code, "Powered by"), drawn after the extras and the share buttons when the card has extras. */
  after?: ReactNode;
}

export function PublicCard({ code, pack, source, contact, wallet, pageVars, kinds, whatsapp, tabs, features, verifiedDomain, ownerVerified, play, children, sections, after, hours }: Props) {
  const { t } = useI18n();
  const [sheet, setSheet] = useState<ContactPreview | null>(null);
  const [leadOpen, setLeadOpen] = useState(false);
  const [meetOpen, setMeetOpen] = useState(false);
  const exchange = features?.exchange;
  const exchangeOn = !features || features.exchange.enabled;
  const [toast, setToast] = useState("");
  const viewed = useRef(false);
  // A company design runs in a frame. If it cannot be shown, the normal card (the children) is drawn instead.
  const [packState, setPackState] = useState<PackFrameState>("loading");
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const bench = useMemo(
    () => pack ? buildBench(pack.source, pack.locale, {
      origin, vcardUrl: contact.vcardUrl, saveLabel: pack.saveLabel, labelOf: (k) => pack.kindLabels[k] ?? k, logoUrl: pack.info.logo_url, colors: pack.info.colors,
    }) : null,
    [pack, origin, contact.vcardUrl],
  );
  const framed = !!pack && !!bench && packState !== "failed";

  // One view is reported per page load, before anything else, without waiting for the answer.
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    sendEvent(code, "view", source);
  }, [code, source]);

  const say = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2200);
  }, []);

  const openSave = useCallback(async () => {
    // Show the sheet at once with the name, then fill in the real fields from the contact file.
    setSheet({ name: contact.name, subtitle: [contact.title, contact.company].filter(Boolean).join(" - "), hasPhoto: true, rows: [], note: "" });
    const text = await fetchVcardText(contact.vcardUrl);
    if (text) setSheet(parseVcard(text));
  }, [contact]);

  const share = useCallback(async () => {
    const url = contact.publicUrl;
    const data = { title: contact.name, text: `${contact.name}${contact.title ? `, ${contact.title}` : ""}`, url };
    try {
      if (navigator.share) {
        await navigator.share(data);
        return;
      }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      say(t("card.linkCopied"));
    } catch {
      say(t("card.copyThisLink", { url }));
    }
  }, [contact, say, t]);

  const base = `${API_PUBLIC_URL}/public/cards/${encodeURIComponent(code)}/wallet`;
  const walletLinks = wallet && (wallet.apple || wallet.google)
    ? { apple: wallet.apple ? `${base}/apple.pkpass` : undefined, google: wallet.google ? `${base}/google` : undefined }
    : undefined;

  const toolsEl = (
    <div className={styles.tools}>
      <button type="button" className={styles.tool} onClick={share}>
        <Icon name="share" size="s" /> {t("card.share")}
      </button>
      {exchangeOn && (
        <button type="button" className={styles.tool} onClick={() => setLeadOpen(true)}>
          <Icon name="adduser" size="s" /> {t("card.shareDetails")}
        </button>
      )}
    </div>
  );

  // On a wide window the normal card gets a top bar and a side panel around it. A company design keeps the whole window.
  const desk = !pack;
  return (
    <div className={`${styles.wrap}${desk ? ` ${styles.desk}` : ""}`} style={{ ...pageVars, "--tools-h": "64px" } as React.CSSProperties}>
      {desk && <DesktopTop light={lightText(pageVars["--pgfg"])} />}
      <div className={desk ? styles.deskBody : undefined}>
      {desk && (
        <DesktopSide
          name={contact.name} title={contact.title} company={contact.company} photoUrl={contact.photoUrl} publicUrl={contact.publicUrl} vcardUrl={contact.vcardUrl}
          exchangeOn={exchangeOn && !!exchange} onSave={openSave} onShare={share} onExchange={() => setLeadOpen(true)}
        />
      )}
      <div className={styles.col}>
        {framed && pack && bench ? (
          <div className={styles.packFrame}>
            <PackFrame
              url={pack.info.url} data={bench.data} actions={bench.actions} title={pack.frameTitle} colors={pack.info.colors} logoUrl={pack.info.logo_url} name={pack.info.name}
              onState={setPackState} onLinkClick={(kind) => sendEvent(code, "link_click", source, kind)} onSave={openSave} onMeeting={() => setMeetOpen(true)}
            />
          </div>
        ) : (
          <CardBehaviour kinds={kinds} tabs={tabs} pageTabs play={play} onSave={openSave} onMeeting={() => setMeetOpen(true)} onItemClick={(kind) => sendEvent(code, "link_click", source, kind)}>
            {children}
          </CardBehaviour>
        )}
        {after ? <>{sections}{toolsEl}{after}</> : <>{toolsEl}{sections}</>}
        {verifiedDomain && <VerifiedBadge domain={verifiedDomain} label={t("cardx.verified")} tip={t("cardx.verifiedTip", { domain: verifiedDomain })} />}
        {!verifiedDomain && ownerVerified && <VerifiedBadge label={t("cardx.verifiedPerson")} tip={t("cardx.verifiedPersonTip")} />}
        <div className={styles.legal}>
          <a href="/privacy" target="_blank" rel="noopener noreferrer">{t("common.privacy")}</a>
        </div>
      </div>
      </div>

      {sheet && (
        <SaveSheet
          position="fixed"
          contact={sheet}
          wallet={walletLinks}
          photoUrl={contact.photoUrl}
          downloadHref={contact.vcardUrl}
          onAdd={() => sendEvent(code, "save", source)}
          onClose={() => setSheet(null)}
        />
      )}
      {leadOpen && exchange && (
        <ExchangeDialog code={code} source={source} name={contact.name} features={exchange} vcardUrl={contact.vcardUrl} onClose={() => setLeadOpen(false)} />
      )}
      <CommerceLayer code={code} source={source} name={contact.name} whatsapp={whatsapp} hours={hours} />
      {meetOpen && exchange && <MeetingDialog code={code} source={source} name={contact.name} features={exchange} onClose={() => setMeetOpen(false)} />}
      {toast && (
        <div className={styles.toast} role="status">
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
