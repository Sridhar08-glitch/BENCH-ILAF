"use client";

import Link from "next/link";
import { Icon } from "@/components/Icon";
import { WalletButton } from "@/components/app/WalletButton";
import { TourButton } from "@/components/guide/TourButton";
import { shortAddress } from "@/lib/card-address";
import { useI18n } from "@/lib/i18n/client";
import type { Card } from "@/lib/types";
import s from "./cards.module.css";

/** The top of the card editor: the name, where it lives, its status, the save state and the main actions. */
export function EditorHeader({ card, name, cardStatus, save, live, busy, onPublish, onDiscover }: {
  card: Card;
  name: string;
  cardStatus: Card["status"];
  save: "saved" | "saving" | "error";
  live: boolean;
  busy: boolean;
  onPublish: () => void;
  /** Opens the Discover offer (only passed when the Network feature is on). */
  onDiscover?: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
    <div className={s.edhead}>
      <div className={s.edtitle}>
        <h1 dir="auto">{name || t("editor.untitled")}</h1>
        <p className="sub">
          <Link href="/app/cards" style={{ fontWeight: 700 }}>{t("editor.allCards")}</Link> &middot; <span className="ltr">{shortAddress(card)}</span>
        </p>
      </div>
      <div className={s.edtools}>
        <span className={`pill ${live ? "ok" : cardStatus === "suspended" ? "bad" : ""}`}>{live ? t("editor.statusPublished") : cardStatus === "suspended" ? t("editor.statusSuspended") : t("editor.statusDraft")}</span>
        <span className={`pill ${save === "error" ? "bad" : save === "saving" ? "warn" : "ok"} saved ${s.saved}`} role="status" aria-live="polite">
          <Icon name={save === "saving" ? "clock" : save === "error" ? "alert" : "check"} size="s" />
          {save === "saving" ? t("editor.saving") : save === "error" ? t("editor.notSaved") : t("editor.allSaved")}
        </span>
        <TourButton />
        <Link className="btn ghost" href={`/app/share?card=${card.id}`} data-guide="editor-qr"><Icon name="qr" size="s" />{t("editor.qrShare")}</Link>
        <WalletButton cardId={card.id} published={live} />
        {live && onDiscover && <button type="button" className="btn ghost" data-guide="editor-discover" onClick={onDiscover}><Icon name="users" size="s" />{t("network.discoverTitle")}</button>}
        <button type="button" className={live ? "btn ghost" : "btn"} data-guide="editor-publish" disabled={busy || cardStatus === "suspended"} onClick={onPublish}>
          <Icon name="check" size="s" />{live ? t("editor.unpublish") : t("editor.publish")}
        </button>
      </div>
    </div>
    {cardStatus === "draft" && (
      <div className="notice warn" role="status" data-draft-note>
        <Icon name="alert" />
        <div className="grow">{t("card.draftNote")}</div>
        <button type="button" className="btn sm" disabled={busy} onClick={onPublish}>{t("cards.publish")}</button>
      </div>
    )}
    </>
  );
}
