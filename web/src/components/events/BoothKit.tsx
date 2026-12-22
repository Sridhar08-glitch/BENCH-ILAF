"use client";

// Booth kit: the team's cards with a full-screen QR for each, and a printable sign (event name, company name, a big QR).
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { meetQr, type MeetCard } from "@/app/app/share/event/MeetMode";
import { Empty, ErrorBox, PageHead, SkeletonBlocks } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { defaultFirst } from "@/lib/card-order";
import { eventsApi } from "@/lib/events/api";
import { boothLink, type BoothTarget } from "@/lib/events/helpers";
import { useCards } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n/client";
import { DEFAULT_STYLE } from "@/lib/qr/style";
import { readStoredStyle } from "@/lib/qr/client";
import s from "./eventtools.module.css";

const plain = (linkText: string): MeetCard => ({ id: "", name: "", title: "", company: "", linkText, style: DEFAULT_STYLE });

export function BoothKit({ id }: { id: string }) {
  const { t } = useI18n();
  const { current } = useWs();
  const event = useQuery({ queryKey: ["events", current.id, id], queryFn: () => eventsApi.get(current.id, id) });
  const cards = useCards(current.id);
  const [full, setFull] = useState<MeetCard | null>(null);
  const [target, setTarget] = useState<BoothTarget>("card");
  const [cardId, setCardId] = useState("");
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const published = useMemo(() => defaultFirst(cards.data ?? []).filter((c) => c.status === "published"), [cards.data]);
  const link = origin ? boothLink({ target, cardId }, origin, id, published) : "";
  const signSrc = useMemo(() => (link ? meetQr(plain(link)) : null), [link]);

  if (event.isLoading || cards.isLoading) return <div className="view"><SkeletonBlocks rows={3} /></div>;
  if (event.error || !event.data) return <div className="view"><ErrorBox error={event.error} onRetry={() => void event.refetch()} /></div>;
  const ev = event.data;

  return (
    <div className={`view ${s.page}`}>
      <PageHead title={t("network.evbTitle", { title: ev.title })} sub={t("network.evbIntro")}>
        <Link className="btn ghost" href="/app/events">{t("network.evrBack")}</Link>
      </PageHead>
      {cards.error && <ErrorBox error={cards.error} onRetry={() => void cards.refetch()} />}

      <section className={`${s.panel} ${s.noPrint}`}>
        <h2>{t("network.evbCards")}</h2>
        {published.length === 0 ? <Empty title={t("network.evbNoCards")}>{null}</Empty> : (
          <ul className={s.cards}>
            {published.map((c) => (
              <li key={c.id} className={s.cardRow}>
                <div><b dir="auto">{c.name}</b><span dir="auto">{[c.title, c.company].filter(Boolean).join(" - ")}</span></div>
                <button type="button" className="btn" onClick={() => setFull({ id: c.id, name: c.name, title: c.title, company: c.company, linkText: `${c.public_url}?s=qr`, style: readStoredStyle(c.id) })}>
                  <Icon name="qr" size="s" />{t("network.evbShowQr")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={s.panel}>
        <div className={s.noPrint} style={{ display: "grid", gap: 12 }}>
          <h2>{t("network.evbSignHead")}</h2>
          <label className={s.field}>{t("network.evbTarget")}
            <select value={target} onChange={(e) => setTarget(e.target.value as BoothTarget)}>
              <option value="card" disabled={published.length === 0}>{t("network.evbTargetCard")}</option>
              <option value="event" disabled={!ev.public}>{t("network.evbTargetEvent")}</option>
            </select>
          </label>
          {target === "card" && published.length > 1 && (
            <label className={s.field}>{t("network.evbPickCard")}
              <select value={cardId || published[0].id} onChange={(e) => setCardId(e.target.value)}>
                {published.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          {!ev.public && <p className={s.hint}>{t("network.evbEventPrivate")}</p>}
          <div><button type="button" className="btn" onClick={() => window.print()}><Icon name="download" size="s" />{t("network.evbPrint")}</button></div>
        </div>
        <div className={`${s.sign} ${s.printable}`} data-print-area>
          <h2 dir="auto">{ev.title}</h2>
          <h3 dir="auto">{current.name}</h3>
          <div className={s.signQr}>{signSrc ? <img src={signSrc} alt={t("network.evbSignQrAlt")} /> : null}</div>
          <p>{t("network.evbSignLine")}</p>
        </div>
      </section>

      {full && <FullQr card={full} onClose={() => setFull(null)} />}
    </div>
  );
}

function FullQr({ card, onClose }: { card: MeetCard; onClose: () => void }) {
  const { t } = useI18n();
  const src = useMemo(() => meetQr(card), [card]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={s.full} role="dialog" aria-modal="true" aria-label={t("network.evbQrAlt", { name: card.name })}>
      <div className={s.topBar}>
        <button type="button" className={s.big} data-ghost="true" data-autofocus onClick={onClose}>{t("network.evbClose")}</button>
      </div>
      <div className={s.qrBox}>{src ? <img src={src} alt={t("network.evbQrAlt", { name: card.name })} draggable={false} /> : <span>{card.linkText}</span>}</div>
      <div>
        <h1 dir="auto">{card.name}</h1>
        {(card.title || card.company) && <p dir="auto">{[card.title, card.company].filter(Boolean).join(" - ")}</p>}
      </div>
    </div>
  );
}
