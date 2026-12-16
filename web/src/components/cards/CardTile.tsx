"use client";

import Link from "next/link";
import type { PointerEvent } from "react";
import { Icon } from "@/components/Icon";
import { QrPreview } from "@/components/app/ui";
import { Check } from "@/components/ops/shared";
import { shortAddress } from "@/lib/card-address";
import { cardListName } from "@/lib/card-order";
import { isPaid } from "@/lib/extras/logic";
import type { Purchase } from "@/lib/extras/api";
import { useAlive } from "@/lib/alive";
import { useI18n } from "@/lib/i18n/client";
import { tk } from "@/lib/i18n";
import type { Card } from "@/lib/types";
import { coverTone, initialsOf } from "./logic";
import s from "./cards.module.css";

const CARD_STATUS = {
  published: { t: tk("cards.statusPublished"), c: "ok" },
  suspended: { t: tk("cards.statusSuspended"), c: "bad" },
  draft: { t: tk("cards.statusDraft"), c: "" },
} as const;

/** One card of the gallery: cover and photo, name, status, numbers and every action the old tile had. */
export function CardTile({ card, layout, order, extras, manager, selectable, checked, onCheck, busy, onCopy, onPublish, onDuplicate, onDelete }: {
  card: Card;
  layout: "grid" | "list";
  /** Set for a person with several cards: move up or down, and make this the default card. */
  order: { first: boolean; last: boolean; up: () => void; down: () => void; makeDefault: () => void } | null;
  /** Per-card purchase of a personal workspace: its renewal and the buttons of the pay screen and Manage extras. Null where extras are not sold. */
  extras: { purchase: Purchase | undefined; pay: () => void; manage: () => void } | null;
  manager: boolean;
  selectable: boolean;
  checked: boolean;
  onCheck: () => void;
  busy: boolean;
  onCopy: () => void;
  onPublish: (publish: boolean) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { t, date } = useI18n();
  const alive = useAlive<HTMLElement>();
  const paidCard = !!extras && isPaid(extras.purchase);
  const status = CARD_STATUS[card.status === "published" ? "published" : card.status === "suspended" ? "suspended" : "draft"];
  const name = card.name || t("cards.thisCard");
  const title = card.label ? cardListName(card, t("cards.untitled")) : card.name || t("cards.untitled");
  const cover = card.cover_url ?? null;
  const spot = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
  };
  return (
    <article ref={alive} className={`${s.tile} ${layout === "list" ? s.rowtile : ""}`} onPointerMove={spot}>
      <div className={`${s.cover} ${cover ? "" : s[`c${coverTone(card.id)}` as "c0"]}`} style={cover ? { backgroundImage: `url(${cover})` } : undefined} aria-hidden="true" />
      {selectable && <span className={s.check}><Check checked={checked} onChange={onCheck} label={t("cards.selectName", { name })} /></span>}
      <span className={s.avatar} style={card.photo_url ? { backgroundImage: `url(${card.photo_url})` } : undefined} aria-hidden="true">{card.photo_url ? null : initialsOf(card.name)}</span>
      <span className={s.qr}><QrPreview text={card.public_url} label={t("dash.uiQrFor", { text: card.name })} /></span>
      <div className={s.body}>
        <div>
          <h3 dir="auto">{title}</h3>
          <div className={s.meta} dir="auto">{card.title || card.company || ""}</div>
          <div className={`${s.meta} mono ltr`}>{shortAddress(card)}</div>
        </div>
        <div className={s.chips}>
          <span className={`pill ${status.c}`}>{t(status.t)}</span>
          {card.is_company ? <span className="pill dark">{t("cards.companyCardPill")}</span> : card.owner && <span className="pill" dir="auto">{card.owner.full_name}</span>}
          {order && card.is_default && <span className="pill dark">{t("cardx.default")}</span>}
          {extras && (paidCard && extras.purchase?.paid_until
            ? <span className="pill ok" data-card-renewal>{t("extras.tileRenews", { date: date(extras.purchase.paid_until, { day: "numeric", month: "short", year: "numeric" }) })}</span>
            : <span className="pill" data-card-unpaid>{t("extras.tileNotPaid")}</span>)}
        </div>
        <div className={s.numbers}>
          <span><span className="alive-icon" style={{ ["--i" as string]: coverTone(card.id) }}><Icon name="eye" size="s" /></span>{t("cards.nViews", { n: card.stats.views })}</span>
          <span><span className="alive-icon" style={{ ["--i" as string]: coverTone(card.id) + 3 }}><Icon name="adduser" size="s" /></span>{t("cards.nSaves", { n: card.stats.saves })}</span>
          {card.stats.leads !== null && <span><Icon name="users" size="s" />{t("cards.nContacts", { n: card.stats.leads })}</span>}
        </div>
        <div className={s.actions} data-guide="cards-actions">
          <Link className="btn sm" href={`/app/cards/${card.id}`}>{t("cards.edit")}</Link>
          <Link className="btn ghost sm" href={`/app/share?card=${card.id}`}>QR</Link>
          {extras && manager && (paidCard
            ? <button type="button" className="btn ghost sm" data-manage-extras onClick={extras.manage}>{t("extras.manageExtras")}</button>
            : <button type="button" className="btn ghost sm" data-pay-card onClick={extras.pay}>{t("extras.tilePay")}</button>)}
          {card.status === "published" && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => onPublish(false)}>{t("cards.unpublish")}</button>}
          {card.status === "draft" && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => onPublish(true)}>{t("cards.publish")}</button>}
          <button type="button" className="btn ghost sm" onClick={onCopy} aria-label={t("cards.copyLinkFor", { name })} title={card.status === "draft" ? t("card.draftNote") : undefined}><Icon name="copy" size="s" />{t("cards.copyLink")}</button>
          {manager && <button type="button" className="btn ghost sm" disabled={busy} onClick={onDuplicate}>{t("cards.duplicate")}</button>}
          {order && !card.is_default && <button type="button" className="btn ghost sm" onClick={order.makeDefault}>{t("cardx.makeDefault")}</button>}
          {order && !order.first && <button type="button" className="btn ghost sm" aria-label={t("cardx.moveUp", { name })} onClick={order.up}><Icon name="chev" size="s" style={{ transform: "rotate(-90deg)" }} /></button>}
          {order && !order.last && <button type="button" className="btn ghost sm" aria-label={t("cardx.moveDown", { name })} onClick={order.down}><Icon name="chev" size="s" style={{ transform: "rotate(90deg)" }} /></button>}
          {manager && <button type="button" className="btn danger sm" onClick={onDelete}>{t("common.delete")}</button>}
        </div>
      </div>
    </article>
  );
}
