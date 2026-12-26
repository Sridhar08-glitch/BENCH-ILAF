"use client";

// The kitchen board of a restaurant or cafe card: today's orders in four columns (received, preparing, ready, served), the open table
// requests along the top, a chime for each new order, and a print view of a ticket for an 80 mm printer. It asks the server every 8 seconds
// while the page is in view; opening it also tells the shop a kitchen screen is watching (dine-in orders then stop e-mailing the owner).
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { ErrorBox, PageHead, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { StoreTabs } from "@/components/commerce/StoreTabs";
import { EmptyState } from "@/components/guide/EmptyState";
import { api } from "@/lib/api";
import { commerceApi, commerceKeys, type KitchenData, type Order, type OrderStatus, type TableRequestRow } from "@/lib/api-commerce";
import { playChime, readMuted, saveMuted } from "@/lib/commerce/chime";
import { lineOptions } from "@/lib/commerce/orders";
import { KITCHEN_COLUMNS, RESTAURANT_STATUS, advanceStatus, cancelNote, kitchenColumns, minutesSince, newTickets, orderPlace, ticketLabel, type KitchenColumn } from "@/lib/commerce/venue";
import { tk, type MessageKey } from "@/lib/i18n";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import s from "./kitchen.module.css";

const POLL_MS = 8000;
const ADVANCE_LABEL: Partial<Record<OrderStatus, MessageKey>> = {
  new: tk("commerce.ktStart"), confirmed: tk("commerce.ktMarkReady"), ready: tk("commerce.ktMarkServed"),
};

export default function KitchenPage() {
  const { current } = useWs();
  const { t } = useI18n();
  const access = useQuery({ queryKey: ["commerce-access", current.id], queryFn: () => api.commerceAccess(current.id), staleTime: 60000 });
  const cards = access.data?.restaurant_cards ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const card = cards.find((c) => c.id === picked) ?? cards[0] ?? null;
  return (
    <div className="view">
      <PageHead title={t("commerce.ktTitle")} sub={t("commerce.ktSub")} />
      <StoreTabs />
      {access.isLoading ? (
        <SkeletonBlocks rows={3} />
      ) : access.error ? (
        <ErrorBox error={access.error} onRetry={() => void access.refetch()} />
      ) : !card ? (
        <EmptyState title={t("commerce.ktNone")} action={<Link className="btn" href="/app/products">{t("commerce.tbOpenSettings")}</Link>}>{t("commerce.ktNoneText")}</EmptyState>
      ) : (
        <>
          {cards.length > 1 && (
            <label style={{ display: "block", maxInlineSize: 360, marginBlockEnd: 16 }}>
              {t("commerce.productsPickCard")}
              <select value={card.id} onChange={(e) => setPicked(e.target.value)}>
                {cards.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
          )}
          <Board key={card.id} cardId={card.id} cardName={card.name} />
        </>
      )}
    </div>
  );
}

function Board({ cardId, cardName }: { cardId: string; cardName: string }) {
  const { t, number } = useI18n();
  const { current } = useWs();
  const toast = useToast();
  const qc = useQueryClient();
  const key = commerceKeys.kitchen(cardId);
  const q = useQuery({ queryKey: key, queryFn: () => commerceApi.kitchen(cardId), refetchInterval: POLL_MS, refetchIntervalInBackground: false });
  const [muted, setMuted] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [printing, setPrinting] = useState<Order | null>(null);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => setMuted(readMuted()), []);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // The chime: the first answer only learns which tickets exist; later ones ring for each new ticket.
  const orders = q.data?.orders;
  useEffect(() => {
    if (!orders) return;
    if (seen.current === null) {
      seen.current = new Set(orders.map((o) => o.id));
      return;
    }
    const fresh = newTickets(seen.current, orders);
    orders.forEach((o) => seen.current?.add(o.id));
    if (fresh.length > 0 && !muted) playChime();
  }, [orders, muted]);

  // Printing a ticket: draw it, open the print dialog, then take it away again.
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener("afterprint", done);
    const id = window.setTimeout(() => window.print(), 50);
    return () => {
      window.removeEventListener("afterprint", done);
      window.clearTimeout(id);
    };
  }, [printing]);

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    saveMuted(next);
    if (!next) playChime(); // a tap is what lets the browser play sound later
  }

  const patchLocal = (id: string, patch: Partial<Order>) =>
    qc.setQueryData<KitchenData>(key, (d) => (d ? { ...d, orders: d.orders.map((o) => (o.id === id ? { ...o, ...patch } : o)) } : d));
  const move = useMutation({
    mutationFn: (v: { order: Order; status: OrderStatus; note?: string }) => commerceApi.updateOrder(current.id, v.order.id, { status: v.status, ...(v.note !== undefined ? { note: v.note } : {}) }),
    onSuccess: (o) => { patchLocal(o.id, { status: o.status, note: o.note }); void qc.invalidateQueries({ queryKey: ["orders", current.id] }); },
    onError: (e) => toast(apiErrorText(e, t, "commerce.orderUpdateFailed")),
  });
  const finish = useMutation({
    mutationFn: (r: TableRequestRow) => commerceApi.finishRequest(cardId, r.id),
    onSuccess: (r) => qc.setQueryData<KitchenData>(key, (d) => (d ? { ...d, requests: d.requests.filter((x) => x.id !== r.id) } : d)),
    onError: (e) => toast(apiErrorText(e, t, "commerce.orderUpdateFailed")),
  });

  const cols = useMemo(() => kitchenColumns(orders ?? []), [orders]);
  const cancelled = (orders ?? []).filter((o) => o.status === "cancelled").length;

  if (q.isLoading) return <SkeletonBlocks rows={4} />;
  if (q.error && !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const requests = q.data?.requests ?? [];
  return (
    <>
      <div className={`row ${s.bar}`}>
        <span className="hint" aria-live="polite">{t("commerce.ktLive", { n: number(POLL_MS / 1000) })}</span>
        <button type="button" className="btn ghost sm" aria-pressed={muted} onClick={toggleMute} data-mute>
          <Icon name="bell" size="s" />{muted ? t("commerce.ktSoundOff") : t("commerce.ktSoundOn")}
        </button>
      </div>

      {requests.length > 0 && (
        <ul className={s.requests} aria-label={t("commerce.ktRequests")} data-requests>
          {requests.map((r) => (
            <li key={r.id} className={s.request} data-kind={r.kind}>
              <Icon name={r.kind === "bill" ? "doc" : "bell"} size="s" />
              <b dir="auto">{r.table_name}</b>
              <span>{r.kind === "bill" ? t("commerce.ktBill") : t("commerce.ktWaiter")}</span>
              <span className="hint">{t("commerce.ktMinutes", { n: number(minutesSince(r.created_at, now)) })}</span>
              <button type="button" className="btn sm" disabled={finish.isPending} onClick={() => finish.mutate(r)}>{t("commerce.ktDone")}</button>
            </li>
          ))}
        </ul>
      )}

      {(orders ?? []).length === 0 ? (
        <EmptyState title={t("commerce.ktEmpty")}>{t("commerce.ktEmptyText")}</EmptyState>
      ) : (
        <div className={s.board}>
          {KITCHEN_COLUMNS.map((col) => (
            <section key={col} className={s.col} data-col={col} aria-label={t(RESTAURANT_STATUS[col])}>
              <h2>{t(RESTAURANT_STATUS[col])}<span className={s.count}>{number(cols[col].length)}</span></h2>
              <div className={s.tickets}>
                {cols[col].map((o) => (
                  <Ticket key={o.id} order={o} now={now} busy={move.isPending} col={col}
                    onAdvance={(status) => move.mutate({ order: o, status })}
                    onCancel={(reason) => move.mutate({ order: o, status: "cancelled", note: cancelNote(o.note, reason, t("commerce.ktCancelledLabel")) })}
                    onPrint={() => setPrinting(o)} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {cancelled > 0 && <p className="hint" style={{ marginBlockStart: 12 }}>{t("commerce.ktCancelledCount", { n: number(cancelled) })}</p>}
      {printing && <TicketPrint order={printing} shop={cardName} />}
    </>
  );
}

function Ticket({ order: o, now, busy, col, onAdvance, onCancel, onPrint }: { order: Order; now: number; busy: boolean; col: KitchenColumn; onAdvance: (s: OrderStatus) => void; onCancel: (reason: string) => void; onPrint: () => void }) {
  const { t, number } = useI18n();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const next = advanceStatus(o.status);
  const place = orderPlace(o);
  const minutes = minutesSince(o.created_at, now);
  return (
    <article className={s.ticket} data-late={col !== "delivered" && minutes >= 20 ? "true" : undefined} data-ticket={o.number}>
      <header>
        <b className={s.num}>{ticketLabel(o.ticket_number) || o.number}</b>
        <span className={s.place} data-kind={place.kind}>
          {place.kind === "dine_in" ? t("commerce.vnAtTable", { table: place.table }) : place.kind === "pickup" ? t("commerce.vnPickupAt", { time: o.pickup_time || t("commerce.vnAsap") }) : t("commerce.vnTypeDelivery")}
        </span>
        <span className="hint">{t("commerce.ktMinutes", { n: number(minutes) })}</span>
      </header>
      <ul className={s.lines}>
        {o.items.map((i, n) => (
          <li key={`${i.product_id}-${n}`}>
            <b>{number(i.qty)}×</b> <span dir="auto">{i.title}</span>
            {lineOptions(i) && <small dir="auto"> · {lineOptions(i)}</small>}
          </li>
        ))}
      </ul>
      {o.note && <p className={s.note} dir="auto" data-ticket-note>{o.note}</p>}
      {o.customer_name && <p className="hint" dir="auto">{o.customer_name}</p>}
      {cancelling ? (
        <form className={s.cancel} onSubmit={(e) => { e.preventDefault(); if (reason.trim()) onCancel(reason); }}>
          <label>
            <span>{t("commerce.ktReason")}</span>
            <input dir="auto" maxLength={60} value={reason} autoFocus onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="row" style={{ gap: 6 }}>
            <button type="submit" className="btn sm" disabled={busy || !reason.trim()}>{t("commerce.ktCancelOrder")}</button>
            <button type="button" className="btn ghost sm" onClick={() => setCancelling(false)}>{t("common.back")}</button>
          </div>
        </form>
      ) : (
        <footer className={s.actions}>
          {next && <button type="button" className="btn sm" disabled={busy} onClick={() => onAdvance(next)}>{t(ADVANCE_LABEL[o.status] ?? "commerce.ktStart")}</button>}
          <button type="button" className="btn ghost sm" onClick={onPrint} aria-label={t("commerce.ktPrint", { n: ticketLabel(o.ticket_number) || o.number })}><Icon name="doc" size="s" /></button>
          {next && <button type="button" className="btn ghost sm" onClick={() => setCancelling(true)}>{t("commerce.ktCancel")}</button>}
        </footer>
      )}
    </article>
  );
}

/** The ticket on paper, for a thermal printer 80 mm wide: big number, place, lines, note. Only this is printed. */
function TicketPrint({ order: o, shop }: { order: Order; shop: string }) {
  const { t, dateTime, number } = useI18n();
  const place = orderPlace(o);
  return (
    <div className={s.paper} data-print-area>
      <b className={s.paperShop} dir="auto">{shop}</b>
      <b className={s.paperNum}>{ticketLabel(o.ticket_number) || o.number}</b>
      <span className={s.paperPlace}>
        {place.kind === "dine_in" ? t("commerce.vnAtTable", { table: place.table }) : place.kind === "pickup" ? t("commerce.vnPickupAt", { time: o.pickup_time || t("commerce.vnAsap") }) : t("commerce.vnTypeDelivery")}
      </span>
      <span>{dateTime(o.created_at)}</span>
      <hr />
      <ul>
        {o.items.map((i, n) => (
          <li key={`${i.product_id}-${n}`}>
            <b>{number(i.qty)}×</b> <span dir="auto">{i.title}</span>
            {lineOptions(i) && <div dir="auto">{lineOptions(i)}</div>}
          </li>
        ))}
      </ul>
      {o.note && <><hr /><p dir="auto">{o.note}</p></>}
      {o.order_type === "delivery" && o.address && <><hr /><p dir="auto">{o.address}</p></>}
    </div>
  );
}
